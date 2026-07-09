// Minimal n8n Code-node shim to functionally test the pipeline logic without n8n.
// Runs the ACTUAL jsCode from workflow/paper-search-workflow.json against mock
// OpenAlex / Semantic Scholar responses, then checks dedup, scoring, the
// anti-hallucination guarantee, and the fallback paths.
//
//   node scripts/simulate.js
//
const fs = require('fs');
const path = require('path');

const WF_PATH = path.join(__dirname, '..', 'workflow', 'paper-search-workflow.json');
const wf = JSON.parse(fs.readFileSync(WF_PATH, 'utf8'));
const codeOf = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;

const outputs = {};

function run(name, inputItems) {
  const first = () => (inputItems.length ? inputItems[0] : undefined);
  const all = () => inputItems;
  const $ = (nodeName) => ({
    first: () => outputs[nodeName][0],
    all: () => outputs[nodeName],
  });
  const $input = { first, all };
  const $json = inputItems.length ? inputItems[0].json : {};
  // eslint-disable-next-line no-new-func
  const fn = new Function('$input', '$', '$json', codeOf(name));
  outputs[name] = fn($input, $, $json) || [];
  return outputs[name];
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
}

// ---- Mock API responses --------------------------------------------------
const openAlexRaw = {
  results: [
    {
      id: 'https://openalex.org/W1',
      doi: 'https://doi.org/10.1/AbC',
      display_name: 'Retrieval Augmented Generation for Clinical QA',
      publication_year: 2023,
      cited_by_count: 120,
      authorships: [{ author: { display_name: 'A. One' } }],
      abstract_inverted_index: { clinical: [0], RAG: [1], hallucination: [2] },
      primary_location: { source: { display_name: 'ACL' } },
    },
    {
      id: 'https://openalex.org/W2',
      doi: null,
      display_name: 'Older Unrelated Paper',
      publication_year: 2005,
      cited_by_count: 5,
      authorships: [{ author: { display_name: 'B. Two' } }],
    },
  ],
};
const semanticRaw = {
  data: [
    {
      paperId: 'S1',
      externalIds: { DOI: '10.1/abc' }, // same DOI as W1 (case differs) -> dedup
      title: 'Retrieval Augmented Generation for Clinical QA',
      year: 2023,
      citationCount: 130,
      authors: [{ name: 'A. One' }],
      abstract: 'A clinical RAG system reducing hallucination.',
      venue: 'ACL',
      url: 'https://semanticscholar.org/S1',
    },
    {
      paperId: 'S2',
      externalIds: {},
      title: 'Brand New RAG Clinical Method',
      year: 2025,
      citationCount: 2,
      authors: [{ name: 'C. Three' }],
      abstract: 'RAG clinical hallucination reduction, latest.',
      url: 'https://semanticscholar.org/S2',
    },
  ],
};

// ---- Happy path ----------------------------------------------------------
outputs['Form Trigger'] = [
  { json: { 'Research Topic': 'RAG for clinical QA', Keywords: 'RAG, clinical, hallucination', Email: 'me@example.com', 'Max Results': '30' } },
];
run('Prepare Query', outputs['Form Trigger']);
assert(outputs['Prepare Query'][0].json.keywords.length === 3, 'keywords parsed');

outputs['OpenAlex Search'] = [{ json: openAlexRaw }];
outputs['Semantic Scholar Search'] = [{ json: semanticRaw }];
run('Normalize OpenAlex', outputs['OpenAlex Search']);
run('Normalize Semantic Scholar', outputs['Semantic Scholar Search']);
assert(outputs['Normalize OpenAlex'].length === 2, 'openalex normalized');
assert(outputs['Normalize Semantic Scholar'].length === 2, 'semantic normalized');

const merged = [...outputs['Normalize OpenAlex'], ...outputs['Normalize Semantic Scholar']];
run('Dedup & Score', merged);
const ds = outputs['Dedup & Score'][0].json;
assert(ds.totalFound === 4 && ds.dedupedCount === 3, 'dedup 4->3');
const dupPaper = ds.candidates.find((c) => c.doi === '10.1/abc');
assert(dupPaper && dupPaper.sources.length === 2, 'duplicate merged across both sources');

// LLM response includes a hallucinated id that MUST be dropped.
const llmText = JSON.stringify([
  { id: ds.candidates[0].id, relevance: 95, reason: 'directly on topic' },
  { id: ds.candidates[1].id, relevance: 80, reason: 'related' },
  { id: 'FAKE-INVENTED-ID', relevance: 99, reason: 'hallucinated paper' },
]);
outputs['LLM Relevance'] = [{ json: { content: [{ text: llmText }] } }];
run('Apply & Rank', outputs['LLM Relevance']);
const ar = outputs['Apply & Rank'][0].json;
assert(ar.llmUsed === true, 'llm used');
assert(!ar.papers.some((p) => String(p.reason).includes('hallucinated')), 'hallucination dropped');
assert(!ar.papers.some((p) => /FAKE/.test(p.title)), 'no fake paper leaked');

run('Explode for Sheets', outputs['Apply & Rank']);
assert(outputs['Explode for Sheets'].length === ar.count, 'sheet rows == count');
run('Build HTML Email', []);
const em = outputs['Build HTML Email'][0].json;
assert(em.to === 'me@example.com' && em.html.length > 100, 'email built');

// ---- Fallback: LLM down --------------------------------------------------
outputs['LLM Relevance'] = [{ json: { error: 'timeout' } }];
run('Apply & Rank', outputs['LLM Relevance']);
assert(outputs['Apply & Rank'][0].json.llmUsed === false, 'llm fallback');
assert(outputs['Apply & Rank'][0].json.papers[0].finalScore === outputs['Apply & Rank'][0].json.papers[0].baseScore, 'fallback uses base score');

// ---- Fallback: zero results ----------------------------------------------
run('Dedup & Score', []);
outputs['LLM Relevance'] = [{ json: {} }];
run('Apply & Rank', outputs['LLM Relevance']);
assert(run('Explode for Sheets', outputs['Apply & Rank']).length === 0, 'zero rows on empty');
run('Build HTML Email', []);
assert(outputs['Build HTML Email'][0].json.count === 0, 'empty-results email still sent');

console.log('ALL SIMULATIONS PASSED');
