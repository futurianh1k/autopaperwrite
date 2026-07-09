# autopaperwrite — n8n 논문 검색 자동화 워크플로

논문 쓰기 자동화 보조도구. 연구 주제와 키워드를 입력하면 **OpenAlex**와 **Semantic Scholar**를
검색해 중복을 제거하고, 인용수·최신성·키워드 일치도로 점수를 매긴 뒤, LLM으로 관련성을 평가하여
**상위 30개 논문**을 **Google Sheets**에 저장하고 **HTML 이메일**로 발송하는 n8n 워크플로입니다.

> ⚠️ **허위 논문 무생성 원칙**: LLM은 실제로 검색된 논문의 *점수만* 매깁니다. 논문 제목·DOI·메타데이터는
> 언제나 검색 API 응답에서만 나오며, LLM이 만들어낸(존재하지 않는) 논문은 파이프라인 단계에서 폐기됩니다.
> 자세한 내용은 [SECURITY.md](docs/SECURITY.md#허위-논문-방지-anti-hallucination) 참고.

## 구성 파일

| 파일 | 설명 |
| --- | --- |
| [`workflow/paper-search-workflow.json`](workflow/paper-search-workflow.json) | n8n에 **import 가능한 워크플로 JSON** |
| [`docs/PRD.md`](docs/PRD.md) | 제품 요구사항 정의서 |
| [`docs/SETUP.md`](docs/SETUP.md) | 설치·자격증명 설정 가이드 |
| [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) | 테스트 계획 및 검증 시나리오 |
| [`docs/SECURITY.md`](docs/SECURITY.md) | 보안·개인정보·허위논문 방지 |

## 파이프라인 개요

```
Form Trigger (주제 + 키워드)
      │
Prepare Query (키워드 파싱 / 쿼리 생성)
      ├──────────────┬───────────────────────────┐
OpenAlex Search   Semantic Scholar Search   (병렬, 실패해도 계속)
      │                     │
Normalize OpenAlex   Normalize Semantic Scholar   (공통 스키마)
      └──────┬──────────────┘
        Merge Sources
             │
      Dedup & Score (DOI/제목 중복제거 · 인용/최신/키워드 점수)
             │
      LLM Relevance (Anthropic Messages API · 실패 시 fallback)
             │
      Apply & Rank (LLM 점수 병합 · 허위 id 폐기 · 상위 N 선정)
        ├───────────────────┐
Explode → Google Sheets   Build HTML Email → Send Result Email

On Error ─→ Build Failure Email ─→ Send Failure Email   (전역 실패 fallback)
```

## 공통 논문 스키마

정규화 후 모든 논문은 다음 형태를 가집니다.

```jsonc
{
  "source": "OpenAlex | SemanticScholar",
  "id": "고유 식별자",
  "doi": "10.xxxx/yyyy (소문자, 접두사 제거)",
  "title": "논문 제목",
  "abstract": "초록 (OpenAlex는 inverted index를 복원)",
  "year": 2023,
  "citationCount": 120,
  "authors": ["저자1", "저자2"],
  "venue": "게재처",
  "url": "https://doi.org/..."
}
```

## 점수 계산

- **기본 점수(baseScore, 0–100)** = `0.45 × 인용(log 정규화)` + `0.25 × 최신성(15년 선형감쇠)` + `0.30 × 키워드 일치율`
- **최종 점수(finalScore)** = LLM 사용 시 `0.6 × LLM관련성 + 0.4 × 기본점수`, LLM 실패 시 `기본점수`

## 빠른 시작

1. n8n에서 **Workflows → Import from File**로 `workflow/paper-search-workflow.json`을 가져옵니다.
2. 캔버스의 **Setup Notes** 스티키 노트와 [SETUP.md](docs/SETUP.md)에 따라 `REPLACE_WITH_...` 자리표시자와
   자격증명(Anthropic API 키 / Google Sheets OAuth / SMTP)을 설정합니다.
3. 워크플로를 활성화하고 Form Trigger의 production URL을 열어 주제·키워드를 제출합니다.

## 폴백(실패 대응) 요약

| 실패 지점 | 동작 |
| --- | --- |
| OpenAlex 또는 Semantic Scholar 오류/429 | 재시도(지수 대기) 후 실패해도 **다른 소스만으로 계속** |
| LLM 호출 실패 | 관련성 점수 없이 **기본 점수로 랭킹** |
| 검색 결과 0건 | "결과 없음" 안내 메일 발송 |
| Google Sheets 저장 실패 | 메일은 **정상 발송** (저장과 독립) |
| 전역/치명적 오류 | **On Error** 트리거가 관리자에게 실패 메일 발송 |

## 라이선스

[LICENSE](LICENSE) 참조.
