# PRD — n8n 논문 검색 자동화 워크플로

## 1. 배경 & 목적

연구자가 새 주제를 조사할 때 여러 학술 검색엔진을 오가며 중복을 정리하고 관련성을 판단하는 과정은
반복적이고 시간이 많이 든다. 본 프로젝트는 이 과정을 **n8n 워크플로 하나**로 자동화한다.
사용자는 연구 주제와 키워드만 입력하고, 정리·순위화된 상위 논문 목록을 이메일과 스프레드시트로 받는다.

## 2. 범위

### 포함
- n8n으로 import 가능한 단일 워크플로 JSON
- Form 기반 입력, 다중 소스 검색, 정규화, 중복제거, 점수화, LLM 관련성 평가, 저장, 발송
- 각 단계 실패에 대한 폴백 경로
- 운영 문서(README/SETUP/TEST_PLAN/SECURITY)

### 제외
- 논문 본문 다운로드/PDF 파싱
- 사용자 계정/인증 UI (n8n 자격증명 사용)
- 커스텀 프런트엔드 (n8n Form Trigger 사용)

## 3. 사용자 스토리

- **US-1**: 연구자로서 주제와 키워드를 폼에 입력해 검색을 시작하고 싶다.
- **US-2**: 여러 학술 DB(OpenAlex, Semantic Scholar)를 한 번에 검색하고 싶다.
- **US-3**: 같은 논문이 소스마다 중복되지 않길 원한다.
- **US-4**: 인용수·최신성·키워드 적합도로 정렬된 결과를 원한다.
- **US-5**: LLM이 관련성을 판단해 순위를 개선하되, **존재하지 않는 논문이 섞이지 않길** 원한다.
- **US-6**: 상위 30개를 스프레드시트에 축적하고 이메일로 요약받고 싶다.
- **US-7**: 일부 API가 실패해도 가능한 결과를 받고, 완전 실패 시 통지받고 싶다.

## 4. 기능 요구사항 (FR)

| ID | 요구사항 | 대응 노드 |
| --- | --- | --- |
| FR-1 | n8n import 가능한 워크플로 JSON 제공 | `workflow/paper-search-workflow.json` |
| FR-2 | Form Trigger로 연구주제·키워드(+선택 이메일·최대건수) 입력 | Form Trigger |
| FR-3 | OpenAlex 검색 | OpenAlex Search |
| FR-4 | Semantic Scholar 검색 | Semantic Scholar Search |
| FR-5 | 응답을 공통 스키마로 정규화 | Normalize OpenAlex / Normalize Semantic Scholar |
| FR-6 | DOI 우선, 없으면 정규화 제목으로 중복제거 | Dedup & Score |
| FR-7 | 인용수·최신성·키워드 일치도로 기본 점수 계산 | Dedup & Score |
| FR-8 | LLM으로 관련성 평가, **허위 논문 무생성** | LLM Relevance + Apply & Rank |
| FR-9 | 상위 30개(설정 가능)를 Google Sheets에 저장 | Explode → Save to Google Sheets |
| FR-10 | HTML 이메일로 결과 발송 | Build HTML Email → Send Result Email |
| FR-11 | 실패 시 폴백 경로 제공 | onError 설정, On Error 트리거 |

## 5. 비기능 요구사항 (NFR)

- **NFR-1 신뢰성**: 개별 소스/LLM 실패가 전체 실패로 이어지지 않는다(graceful degradation).
- **NFR-2 정확성**: 결과의 모든 논문 메타데이터는 검색 API 원본에서만 유래한다.
- **NFR-3 보안**: 자격증명은 n8n Credentials로만 관리하며 워크플로 JSON에 비밀을 저장하지 않는다.
- **NFR-4 비용/성능**: LLM에 보내는 후보를 상위 60개로 제한한다.
- **NFR-5 이식성**: 커뮤니티 노드 없이 코어 노드만 사용한다.
- **NFR-6 관측성**: 원시 건수/중복제거 후 건수/LLM 사용 여부를 결과 메일 하단에 표기한다.

## 6. 데이터 계약(공통 스키마)

`source, id, doi, title, abstract, year, citationCount, authors[], venue, url`
— 세부는 [README](../README.md#공통-논문-스키마) 참조.

## 7. 점수 모델

- baseScore = 0.45·인용(log 정규화) + 0.25·최신성(15년 선형) + 0.30·키워드 일치율, 0–100 정규화
- finalScore = LLM 사용 시 0.6·LLM + 0.4·base, 미사용 시 base

## 8. 성공 지표

- 폼 제출 → 이메일 수신까지 오류 없이 완료(정상 경로).
- 결과에 허위(검색되지 않은) 논문 0건.
- 단일 소스/LLM 장애 시에도 유효 결과 반환.

## 9. 리스크 & 대응

| 리스크 | 대응 |
| --- | --- |
| Semantic Scholar 레이트리밋(429) | 재시도 + OpenAlex 단독 폴백 |
| LLM 환각(없는 논문 생성) | 후보 id 화이트리스트로 응답 검증·폐기 |
| Google Sheets 권한 오류 | 저장 실패해도 메일 발송 지속 |
| 빈 결과 | "결과 없음" 안내 메일 |
