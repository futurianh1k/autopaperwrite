# TEST_PLAN — 테스트 계획

본 문서는 워크플로의 정상 경로와 폴백 경로를 검증하는 절차를 정의합니다.
`workflow/paper-search-workflow.json`의 Code 노드 로직은 리포지토리에 포함된 시뮬레이션으로
n8n 없이도 검증할 수 있습니다.

## 1. 정적 검증 (n8n 불필요)

| ID | 검증 | 방법 | 기대 결과 |
| --- | --- | --- | --- |
| S-1 | 워크플로 JSON 유효성 | `python3 -c "import json; json.load(open('workflow/paper-search-workflow.json'))"` | 오류 없음 |
| S-2 | 각 Code 노드 JS 문법 | `node --check` 로 각 `jsCode` 검사 | 8개 노드 모두 OK |
| S-3 | LLM 요청 바디 표현식 | `={{ ... }}` 내부를 평가해 JSON 파싱 | 유효한 JSON payload |
| S-4 | 파이프라인 기능 시뮬레이션 | 아래 §2 시뮬레이터 실행 | ALL SIMULATIONS PASSED |

### 시뮬레이터 실행

`scripts/simulate.js` 는 모의 OpenAlex/Semantic Scholar 응답으로 정규화→중복제거→점수→
LLM 병합→이메일 생성을 실제 노드 코드로 구동합니다.

```bash
node scripts/simulate.js
```

검증 포인트:
- 동일 DOI(대소문자 차이) 논문이 **1건으로 병합**되고 `sources`에 두 소스가 모두 표기.
- 원시 4건 → 중복제거 3건.
- LLM 응답에 섞인 `FAKE-INVENTED-ID`(허위 논문)가 **결과에서 폐기**됨.
- LLM 실패 시 `llmUsed=false`, 기본 점수로 랭킹.
- 검색 0건 시 시트 행 0, 이메일은 "결과 없음"으로 발송(count=0).

## 2. 기능 테스트 (n8n 환경)

### T-1 정상 경로 (Happy Path)
1. 워크플로 Active, Form Production URL 접속.
2. 주제 `retrieval augmented generation for clinical QA`, 키워드 `RAG, clinical, hallucination`, 이메일 입력.
3. **기대**: Sheet에 상위 N행 추가, 결과 메일 수신, 각 논문이 DOI/URL로 실재 확인 가능.

### T-2 중복 제거
1. 두 소스에 공통으로 존재할 만한 인기 논문 주제로 검색.
2. **기대**: 결과에 동일 제목/DOI 중복 없음, `sources` 열에 `OpenAlex, SemanticScholar` 표기.

### T-3 점수·정렬
1. T-1 결과의 `finalScore` 내림차순 정렬 확인.
2. **기대**: 인용 높고 최신이며 키워드가 많이 겹치는 논문이 상위.

### T-4 LLM 관련성 & 허위 논문 방지
1. LLM Relevance 정상 자격증명으로 실행.
2. **기대**: `llmRelevance` 열이 채워짐. **결과의 모든 제목/DOI가 검색 API로 재확인 가능**(허위 0건).

### T-5 상위 30개 제한
1. Max Results 미입력(기본 30) 또는 30 입력.
2. **기대**: 최대 30행 저장/발송. (하드 캡 50)

## 3. 폴백/장애 테스트

### F-1 Semantic Scholar 실패
1. Semantic Scholar Search URL을 잘못된 호스트로 임시 변경 후 실행.
2. **기대**: 재시도 후 실패해도 워크플로 계속, **OpenAlex 결과만으로** 메일 발송.

### F-2 OpenAlex 실패
1. OpenAlex Search URL을 잘못 변경 후 실행.
2. **기대**: Semantic Scholar 결과만으로 정상 완료.

### F-3 LLM 실패
1. LLM Relevance 자격증명을 제거하거나 잘못된 키로 설정.
2. **기대**: `llmUsed=false`, 기본 점수로 랭킹, 메일 하단에 "LLM ... unavailable" 표기.

### F-4 Google Sheets 실패
1. Sheet ID를 잘못 지정.
2. **기대**: 저장은 실패(onError continue)하나 **결과 메일은 정상 발송**.

### F-5 검색 0건
1. 무의미한 문자열(예: `zzzqqxxnonexistenttopic123`)로 검색.
2. **기대**: Sheet 미변경, "No papers matched" 안내 메일 수신.

### F-6 전역 실패 알림
1. 치명적 오류를 유발(예: 필수 자격증명 전부 제거로 실행 중단 상황 재현).
2. **기대**: On Error 트리거 발동, 관리자에게 실패 노드/오류 포함 메일 발송.

## 4. 회귀 체크리스트

- [ ] S-1 ~ S-4 정적 검증 통과
- [ ] T-1 정상 경로 이메일/시트 확인
- [ ] T-4 결과 내 허위 논문 0건
- [ ] F-1 ~ F-6 폴백 경로 동작
