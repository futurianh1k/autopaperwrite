# SETUP — 설치 및 설정 가이드

## 0. 사전 요구사항

- **n8n** 1.x (Cloud 또는 self-hosted). 코어 노드만 사용하므로 커뮤니티 노드 설치가 필요 없습니다.
- **Anthropic API 키** (LLM 관련성 평가용). 대체로 OpenAI 호환 엔드포인트로도 교체 가능(§5 참고).
- **Google 계정** + 대상 **Google Sheet** (상위 논문 저장용).
- **SMTP 계정** (결과/실패 이메일 발송용). Gmail 노드로 교체도 가능(§6 참고).

## 1. 워크플로 가져오기

1. n8n 좌측 상단 **Workflows → Import from File** 선택.
2. `workflow/paper-search-workflow.json` 업로드.
3. 캔버스에 18개 노드와 **Setup Notes** 스티키 노트가 보이면 성공.

## 2. 자리표시자(`REPLACE_WITH_...`) 치환

워크플로 JSON에는 다음 자리표시자가 있습니다. 각 노드를 열어 실제 값으로 바꾸세요.

| 자리표시자 | 위치 | 값 |
| --- | --- | --- |
| `REPLACE_WITH_YOUR_EMAIL@example.com` | OpenAlex Search → `mailto` 쿼리 | 본인 이메일 (OpenAlex polite pool) |
| `REPLACE_WITH_GOOGLE_SHEET_ID` | Save to Google Sheets → Document | 대상 시트 ID |
| `Papers` | Save to Google Sheets → Sheet | 저장할 탭 이름 (기본 `Papers`) |
| `REPLACE_WITH_FROM_ADDRESS@example.com` | Send Result/Failure Email → From | 발신 주소 |
| `REPLACE_WITH_DEFAULT_EMAIL@example.com` | **Build HTML Email** 코드 상단 `DEFAULT_EMAIL` | 폼에 이메일 미입력 시 기본 수신자 |
| `REPLACE_WITH_ADMIN_EMAIL@example.com` | **Build Failure Email** 코드 상단 `ADMIN_EMAIL` | 실패 알림 수신 관리자 |

> Google Sheet ID는 시트 URL `https://docs.google.com/spreadsheets/d/`**`<ID>`**`/edit` 에서 가져옵니다.

## 3. Anthropic (LLM Relevance) 자격증명

LLM Relevance 노드는 **HTTP Header Auth** 자격증명을 사용합니다.

1. **Credentials → New → Header Auth** 생성.
2. **Name**: `x-api-key`, **Value**: `sk-ant-...` (Anthropic API 키).
3. LLM Relevance 노드 → **Credential for Header Auth** 에서 방금 만든 자격증명 선택.

노드에는 `anthropic-version: 2023-06-01` 헤더가 이미 포함되어 있습니다.
모델 기본값은 `claude-haiku-4-5-20251001` (jsonBody 표현식에서 변경 가능).

## 4. Google Sheets 자격증명

1. **Credentials → New → Google Sheets OAuth2 API** 로 OAuth 연결.
   - self-hosted라면 Google Cloud Console에서 OAuth 클라이언트를 만들고 n8n 콜백 URL을 등록해야 합니다.
2. 대상 시트 첫 행에 헤더를 만들어두면 `autoMapInputData`가 컬럼에 맞춰 append 합니다. 권장 헤더:
   ```
   runAt | topic | rank | title | authors | year | venue | citationCount | doi | url | sources | keywordMatches | baseScore | llmRelevance | finalScore | reason
   ```
3. Save to Google Sheets 노드에서 문서/탭과 자격증명을 선택.

## 5. LLM을 OpenAI 호환으로 교체(선택)

LLM Relevance 노드에서:
- URL → OpenAI 호환 `.../chat/completions`
- Header Auth → `Authorization` / `Bearer <key>`
- jsonBody → `model`, `messages` 구조로 변경 (system+user 메시지 유지)
- Apply & Rank 코드는 `resp.choices[0].message.content` 도 이미 파싱하므로 수정 불필요.

## 6. 이메일 발송 자격증명

두 개의 **Send Email** 노드(Result / Failure)는 n8n **SMTP** 자격증명을 사용합니다.

1. **Credentials → New → SMTP** 로 호스트/포트/계정 입력.
2. 두 이메일 노드에서 동일 자격증명 선택, `fromEmail` 확인.
3. Gmail을 쓰려면 노드를 **Gmail** 노드로 교체하고 `to/subject/html` 필드를
   각각 `={{ $json.to }}`, `={{ $json.subject }}`, `={{ $json.html }}` 로 매핑하세요.

## 7. 실행

1. 워크플로 우상단 **Active** 토글을 켭니다.
2. **Form Trigger** 노드에서 **Production URL** 을 복사해 브라우저로 엽니다.
3. 연구 주제, 키워드(쉼표 구분), (선택) 이메일·최대 건수를 입력하고 제출합니다.
4. 몇 초 뒤 Google Sheet에 행이 추가되고 결과 메일이 도착합니다.

## 8. 문제 해결

| 증상 | 원인/해결 |
| --- | --- |
| 결과 메일이 안 옴 | SMTP 자격증명/`fromEmail` 확인. 폼에 이메일 미입력 시 `DEFAULT_EMAIL` 로 발송됨 |
| LLM 점수가 항상 `-` | LLM Relevance 자격증명/키 확인. 실패해도 기본 점수로 랭킹은 정상 |
| 시트에 저장 안 됨 | OAuth 범위/시트 공유 권한, 헤더 존재 여부 확인 (저장 실패해도 메일은 발송) |
| 429 Too Many Requests | Semantic Scholar 레이트리밋. 재시도 후 실패 시 OpenAlex 단독으로 진행 |
| 완전 실패 알림 메일 수신 | On Error 트리거 동작. 메일 본문의 실패 노드/오류 메시지로 원인 파악 |
