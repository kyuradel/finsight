# Step 2: categorize

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/ARCHITECTURE.md` — "데이터 흐름"의 [분석] 갈래
- `/docs/ADR.md` — 특히 ADR-004, ADR-006, ADR-011
- `/docs/UI_GUIDE.md` — **"카테고리 색상 (고정 슬롯)" 표가 카테고리 목록의 정본이다**
- `/src/services/anthropic/` 전체 (types, index, real, fake, models)
- `/src/services/csv/` 전체
- `/src/app/api/statements/route.ts`
- `/src/types/db.ts`, `/supabase/migrations/` 전체

이전 step에서 CSV 업로드 → LLM 헤더 매핑 → `transactions` 적재까지 동작한다. `category`는 아직 `null`이다. 이 step은 그 `category`를 채운다.

## 작업

### 1. 카테고리 상수

`src/types/category.ts`:

```ts
export const CATEGORIES = ['식비','카페·간식','교통','쇼핑','주거·통신','의료·건강','문화·여가','기타'] as const;
export type Category = typeof CATEGORIES[number];
```

이 8개가 전부다. `docs/UI_GUIDE.md`의 색상 슬롯과 1:1로 대응하므로 **추가하거나 이름을 바꾸지 마라.** 분류할 수 없는 가맹점은 `'기타'`로 보낸다.

### 2. 가맹점 중복제거 (순수 함수, TDD)

`src/lib/merchants.ts`:

```ts
export function uniqueMerchants(merchants: string[]): string[]
// 공백 정규화(연속 공백 1칸, 앞뒤 트림) 후 중복을 제거한다.
// 대소문자는 구분하지 않되, 반환값은 처음 등장한 원본 표기를 쓴다.
// 한글 가맹점명은 그대로 둔다. 숫자 접미사(지점번호)를 임의로 떼지 마라.
```

지점번호를 떼지 않는 이유: "스타벅스 1234점"과 "스타벅스강남점"을 합치려는 정규화는 서로 다른 가맹점을 오합치시킬 위험이 더 크다. 중복제거의 목적은 LLM 호출량 절감이지 가맹점 통합이 아니다.

### 3. 분류 서비스

`src/services/anthropic/types.ts`의 `AnthropicService`에 메서드를 추가한다:

```ts
classifyMerchants(merchants: string[]): Promise<Record<string, Category>>
// 입력: 고유 가맹점명 배열. 출력: 가맹점명 → 카테고리 맵.
// 입력의 모든 가맹점명이 결과에 반드시 존재해야 한다.
```

- `real.ts` — `claude-haiku-4-5-20251001`. 가맹점명을 **배치로 묶어** 보낸다(1배치 100개 상한). 도구 사용/JSON 강제로 받는다.
  - 호출은 `src/services/anthropic/retry.ts`의 `withRetry`로 감싼다.
  - `CATEGORIES`에 없는 값이 오면 그 항목만 `'기타'`로 치환한다. 전체를 throw 하지 마라 — 한 항목 때문에 전체 분석이 실패하면 안 된다.
  - **배치 하나가 통째로 실패하면 `'기타'`로 메우지 말고 그 배치만 재시도한다.** 재시도까지 실패한 경우에만 해당 배치의 가맹점을 `'기타'`로 둔다. 이유: 100개를 조용히 `'기타'`로 채우면 사용자에게는 "분류가 형편없다"로 보이고, 실패했다는 사실이 어디에도 남지 않는다. 재시도도 실패하면 `analyze` 응답에 부분 실패 건수를 포함해 화면이 알릴 수 있게 하라.
  - 응답에서 누락된 개별 가맹점명은 `'기타'`로 채운다.
  - **가맹점명은 신뢰할 수 없는 입력이다.** 프롬프트에서 분류 대상 목록을 구분된 블록에 넣고 지시가 아님을 명시하라. 출력은 `CATEGORIES` 검증을 통과해야 하므로 주입이 성공해도 범위를 벗어날 수 없다.
- `fake.ts` — 네트워크 없이 키워드 사전으로 분류한다. 사전에 없으면 `'기타'`. fixture 3종의 가맹점명이 모두 결과에 포함되어야 한다.

### 4. 분석 라우트

`src/app/api/analyze/route.ts` — `POST { statementId }`:

1. 세션 확인. 없으면 401.
2. 해당 `statementId`의 `transactions`를 조회한다. RLS가 소유권을 보장하므로 별도 소유자 검사를 중복으로 넣지 말고, 0건이면 404로 응답한다.
3. `uniqueMerchants`로 고유 가맹점명을 추출한다.
3-1. **`merchant_rules`를 먼저 조회해 이미 사용자가 정한 가맹점을 걸러낸다** (ADR-018). 걸러진 가맹점은 그 카테고리로 확정하고 LLM에 보내지 않는다. 규칙 테이블이 아직 없으면 이 step에서 마이그레이션으로 추가하라 — 쓰는 쪽은 `2-dashboard/step3`이고, 읽는 쪽이 여기다.
4. 남은 가맹점에 대해서만 `classifyMerchants` 호출. 남은 가맹점이 0개면 LLM을 호출하지 마라.
5. 결과를 각 거래에 조인해 `transactions.category`를 UPDATE 한다. **가맹점명당 1회 UPDATE**로 묶어라 (거래 건수만큼 UPDATE 하지 마라).
6. 응답: `{ categorized, uniqueMerchants, byCategory }` — `byCategory`는 카테고리별 `{ total: string, count: number }` 집계.

집계 금액은 문자열로 합산한다. `Number`로 더하지 마라 — `src/lib/format.ts`가 문자열을 받는 이유와 같다. 정수 문자열 덧셈 헬퍼가 필요하면 `src/lib/money.ts`에 만들고 테스트를 붙여라.

이 라우트는 이후 step에서 인사이트·이상거래 탐지가 추가된다. 지금은 분류만 한다. **응답 형태를 나중에 확장할 수 있게 두되, 지금 필요 없는 필드를 미리 만들지 마라.**

### 5. 재실행 안전성

같은 `statementId`로 두 번 호출해도 결과가 같아야 한다(멱등). 이미 `category`가 채워진 거래를 다시 분류해도 같은 값이 나오면 된다 — 중복 행을 만들거나 집계를 누적시키지 마라.

### 6. 테스트 (TDD — 구현보다 먼저)

- `src/lib/merchants.test.ts` — 공백 정규화, 대소문자 중복, 원본 표기 보존, 지점번호 보존.
- `src/lib/money.test.ts` (만들었다면) — 큰 금액 덧셈, 음수, 0.
- `src/services/anthropic/fake.test.ts` 보강 — fixture 가맹점명 전부가 결과에 존재하고 값이 `CATEGORIES` 안에 있다.
- `src/services/anthropic/real.test.ts` 보강 — SDK 목으로: 101개 입력이 2배치로 나뉘는지, 사전에 없는 카테고리 값이 `'기타'`로 치환되는지, 누락 항목이 `'기타'`로 채워지는지.
- 배치 재시도 테스트 — 첫 배치가 실패하면 그 배치만 재호출되고, 재시도까지 실패하면 응답에 부분 실패 건수가 담기는지.
- 라우트 테스트 — 비로그인 401, 없는 statement 404, 거래 1000건·고유 가맹점 50개일 때 `classifyMerchants`가 **50개 입력으로 1회** 호출되는지(ADR-006의 핵심), 같은 입력으로 두 번 호출 시 결과 동일.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
```

추가 수동 확인 (`ANTHROPIC_API_KEY` 없이):

```bash
ENABLE_DEV_LOGIN=true npm run dev
# /upload 에서 fixture 업로드 → 반환된 statementId로 POST /api/analyze
# → byCategory 집계가 나오고, 모든 거래의 category가 null이 아님
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 카테고리가 UI_GUIDE의 8개와 정확히 일치하는가?
   - LLM 호출이 거래 건수가 아니라 고유 가맹점 수에 비례하는가? (ADR-006)
   - 금액 합산에 `number`가 끼어들지 않았는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/1-analysis-engine/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 거래 1건마다 LLM을 호출하지 마라. 이유: ADR-006의 전체 근거가 무너지고, Vercel 함수 실행 시간 제한(ADR-001)에 걸린다.
- 카테고리를 8개보다 늘리지 마라. 이유: UI_GUIDE의 색상 슬롯이 8개이고, 9번째 색을 생성하는 것은 색각 이상 검증을 깨뜨린다.
- 자연어 인사이트나 이상 거래 탐지를 구현하지 마라. 이유: 각각 `2-dashboard/step1`, `2-dashboard/step2`의 작업이고 Pro 전용 게이팅이 함께 들어가야 한다.
- 요금제에 따른 접근 제한을 여기서 넣지 마라. 이유: 분류는 Free에도 제공된다 (PRD 요금제 표).
- 차트나 대시보드 UI를 만들지 마라. 이유: `2-dashboard/step0`의 작업이다.
- `category`를 `text` 자유 입력으로 두지 마라. 이유: 색상 슬롯 매핑이 문자열 일치에 의존한다.
- 기존 테스트를 깨뜨리지 마라.
