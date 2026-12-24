# Step 3: analysis-pipeline

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — **이 step의 정본이다. 3절(상태 기계), 4절(핵심 여정), 6절(실패·엣지 케이스)을 전부 읽어라.**
- `/docs/ADR.md` — 특히 ADR-001(함수 시간 제한), ADR-014(업로드와 분석을 한 동작으로)
- `/docs/ARCHITECTURE.md` — "데이터 모델"의 `statements.status` / `error` 규칙
- `/docs/UI_GUIDE.md` — 진행 화면도 이 규격을 따른다. 허용 애니메이션은 fade-in과 진행 바뿐이다.
- `/src/app/api/statements/route.ts` — 적재와 상태 전이
- `/src/app/api/analyze/route.ts` — 분류
- `/src/app/(app)/upload/page.tsx` 및 업로드 Client Component
- `/src/services/csv/`, `/src/services/anthropic/` 전체
- `/src/types/db.ts`, `/supabase/migrations/` — `statements.status` 허용값

이 Phase의 앞선 step들에서 CSV 파싱, LLM 헤더 매핑, 적재, 카테고리 분류가 각각 동작한다. 하지만 **사용자 입장에서는 아직 끊겨 있다** — 업로드가 끝나면 거기서 멈추고, 분석은 따로 호출해야 한다.

이 step은 그 사이를 잇는다. 새 분석 로직을 만들지 않는다.

## 작업

### 1. 상태 전이를 한 곳으로 모은다

`src/lib/statement-status.ts`:

```ts
export const STATEMENT_STATUSES = [
  'parsing','mapping','mapped','categorizing','categorized','analyzing','ready',
  'parse_failed','mapping_failed','no_valid_rows','categorize_failed','insight_failed',
] as const;
export type StatementStatus = typeof STATEMENT_STATUSES[number];

export function isTerminal(status: StatementStatus): boolean
// 'ready'와 'parse_failed'만 true. 나머지는 사용자가 다음 행동을 취할 수 있는 중간 상태다.

export function isFailure(status: StatementStatus): boolean

export function nextAction(status: StatementStatus): 'wait' | 'retry_analyze' | 'fix_mapping' | 'reupload' | 'none'
// 각 상태에서 사용자가 할 수 있는 일. 화면은 이 값으로 분기한다.
// parse_failed → 'reupload'
// mapping_failed, no_valid_rows → 'fix_mapping'
// categorize_failed, insight_failed → 'retry_analyze'
// mapped → 'retry_analyze'  ← 'wait'가 아니다. 아래 설명을 보라.
// ready → 'none'
// parsing, mapping, categorizing, analyzing → 'wait'
```

**테스트를 먼저 작성하라** (`src/lib/statement-status.test.ts`). 모든 상태값에 대해 세 함수가 정의된 값을 반환하는지, 종료 상태가 정확히 둘인지 단언한다.

**`mapped`가 `'wait'`가 아닌 이유**: 업로드 응답이 `mapped`로 돌아온 직후 사용자가 탭을 닫으면, 분석 호출이 시작되지 않은 채 상태가 `mapped`로 남는다. 이때 `'wait'`로 두면 재방문한 사용자가 **아무것도 돌아가지 않는데 영원히 진행 바를 본다.** 적재는 끝났고 분석만 안 된 상태이므로 바로 분석을 시작할 수 있는 행동을 줘야 한다.

화면과 라우트가 상태 문자열을 직접 비교하지 않고 이 함수들을 쓰게 하라. 분기 조건이 여러 파일에 흩어지면 상태 하나를 추가할 때 전부 틀어진다.

### 1-1. 에러 카탈로그

`src/lib/errors.ts` — 사용자에게 보여줄 실패 사유를 한 곳에 모은다.

```ts
export type AppErrorCode =
  | 'FILE_NOT_CSV' | 'FILE_TOO_LARGE' | 'DECODE_FAILED' | 'NO_HEADER' | 'TOO_MANY_ROWS'
  | 'MAPPING_FAILED' | 'NO_VALID_ROWS' | 'CLASSIFY_FAILED' | 'INSIGHT_FAILED'
  | 'RATE_LIMITED' | 'TIMEOUT' | 'UNKNOWN';

export function userMessage(code: AppErrorCode, ctx?: Record<string, string | number>): string
// 한국어 한 문장. 무엇이 잘못됐고 무엇을 하면 되는지를 함께 담는다.
// 예: TOO_MANY_ROWS → '거래가 {count}건으로 너무 많습니다. 기간을 나눠 다시 올려주세요.'
```

`statements.error`에는 이 함수가 만든 문장을 저장한다. **원본 예외 메시지, 스택, SQL 오류, API 응답 본문을 그대로 넣지 마라** — 내부 구조가 사용자에게 노출되고, 가맹점명 같은 값이 섞여 들어간다.

서버 로그에는 코드와 `statementId`만 남긴다. **가맹점명·금액·파일 내용을 로그에 쓰지 마라.** 이유: Vercel 로그는 개인정보처리방침에 적힌 처리 위탁 범위 밖의 저장소이고, 한번 들어간 로그는 삭제 요청으로 지울 수 없다.

### 2. 진행 상태 조회

`src/app/api/statements/[id]/status/route.ts` — `GET`:

- 세션 확인. 없으면 401.
- `{ status, error, counts: { inserted, skipped, categorized }, mapping, headers }` 반환.
- RLS가 소유권을 보장한다. 없으면 404.

가볍게 유지하라. 이 라우트는 폴링 대상이다. **업로드 상한(`src/lib/rate-limit.ts`)을 이 라우트에 걸지 마라** — 폴링이 상한을 먹어치워 정상 사용이 막힌다.

### 3. 업로드 → 분석 자동 연결

업로드 Client Component를 수정한다. 사용자에게는 **한 동작**이다 (ADR-014):

1. 파일 선택 → `POST /api/statements`
2. 응답의 `status`가 실패 상태면 그에 맞는 화면으로 전환한다(아래 4번).
3. `mapped`면 **사용자 조작 없이 곧바로** `POST /api/analyze`를 호출한다.
4. 분석이 진행되는 동안 진행 화면을 보여준다.
5. 완료되면 `/dashboard?statement=<id>`로 이동한다.

**"분석하기" 버튼을 만들지 마라.** 업로드와 분석이 사용자에게 분리된 결정이 아니기 때문이다. 버튼을 두면 "업로드만 하고 떠난" 상태가 생기고, 그 상태를 처리하는 화면이 또 필요해진다.

### 3-1. 동시 실행 가드

`POST /api/analyze`는 멱등하지만 **비용은 멱등하지 않다.** 사용자가 재시도를 두 번 누르거나 탭이 둘이면 Sonnet 호출이 두 번 나간다.

- 라우트 진입 시 현재 `status`가 이미 `categorizing` 또는 `analyzing`이면 **새로 시작하지 말고** 현재 상태를 그대로 반환한다(200).
- 단계 시작 시 `status`를 진행 상태로 바꾸는 UPDATE에 **현재 상태 조건을 함께 걸어라** (`update ... where id = $1 and status = $2`). 영향 행이 0이면 다른 요청이 이미 가져간 것이므로 조용히 종료한다. 이게 DB 수준의 경합 방어다 — 애플리케이션 변수로 잠그면 서버리스에서 인스턴스마다 따로 논다.
- 멈춘 상태를 영원히 잠그지 않도록, 진행 상태로 들어간 지 **5분이 지난 건은 재시작을 허용한다**(`updated_at` 기준). 이 조건이 없으면 함수 타임아웃으로 멈춘 명세서가 영구히 재시도 불가가 된다.

`statements`에 `updated_at` 컬럼이 없으면 이 step에서 추가하고 상태 전이마다 갱신한다.

### 4. 진행 화면

`src/components/AnalysisProgress.tsx` — Client Component. `statementId`를 받아 상태를 표시한다.

단계 표시: **파싱 → 매핑 → 분류 → 인사이트**. 현재 상태가 어느 단계인지 보여준다. Free 사용자에게는 인사이트 단계를 표시하지 않는다 — 일어나지 않을 일을 보여주지 마라.

매핑 결과가 나오면 진행 중에도 한 줄로 노출한다(예: 금액 = 이용금액). **흐름을 멈추고 확인받지 마라** — 표시만 하고 분류는 계속 진행한다. 틀렸다고 판단한 사용자만 수정 경로로 들어간다.

`nextAction`에 따라 하단 행동을 바꾼다:

| nextAction | 화면 |
|---|---|
| `wait` | 진행 바 + 현재 단계 |
| `fix_mapping` | 수동 매핑 드롭다운 3개 (이미 구현된 UI 재사용) |
| `retry_analyze` | `error` 문장 + 다시 시도 버튼 |
| `reupload` | `error` 문장 + 다시 업로드 링크 |
| `none` | 대시보드로 이동 |

실패 문장은 `statements.error`에 저장된 한국어를 그대로 보여준다. 프론트에서 에러 문구를 새로 만들지 마라 — 같은 실패가 화면마다 다르게 표현된다.

### 4-1. 에러 경계

`src/app/(app)/error.tsx`, `src/app/global-error.tsx`, `src/app/not-found.tsx`를 만든다.

- 예상 못한 예외에서 Next.js 기본 에러 화면이 뜨면 사용자는 아무것도 할 수 없다.
- 에러 경계에는 **원인을 노출하지 말고** 다시 시도 버튼과 대시보드 링크만 둔다. `error.digest`만 표기한다.
- UI_GUIDE 규격을 따른다.

### 5. 이어보기 (새로고침 / 탭 닫음 / 재방문)

상태가 DB에 있으므로 진행 화면은 **어디서든 이어진다.**

- `/dashboard`에 들어왔을 때 최신 명세서가 종료 상태가 아니면 대시보드 대신 진행 화면을 보여준다. 이 분기는 `2-dashboard/step0`의 빈 상태 2번과 같은 것이므로, 해당 step이 이 컴포넌트를 가져다 쓴다.
- 폴링은 2초 간격, **최대 2분**. 그 뒤에는 폴링을 멈추고 "다시 확인" 버튼으로 전환한다. 무한 폴링을 돌리지 마라 — 탭을 열어둔 사용자가 서버를 계속 때린다.

### 6. 함수 시간 제한 대응

분석이 Vercel 함수 시간 제한을 넘기면 상태가 `categorizing`이나 `analyzing`에 멈춘 채 남는다. 이건 정상 동작으로 취급한다:

- 진행 화면이 2분 뒤 "다시 확인"으로 전환되고, 사용자는 재시도할 수 있다.
- `POST /api/analyze`는 **멱등**이므로 재시도가 안전하다(`1-analysis-engine/step2`에서 보장했다).
- 거래 건수가 과도하면 `status='categorize_failed'`, `error`에 건수와 함께 기간을 나눠 올리라는 안내를 기록한다.

백그라운드 작업 큐나 크론을 도입하지 마라. MVP 규모에서 필요 없는 인프라다.

### 7. 테스트

- `src/lib/statement-status.test.ts` — 위 명세대로 (TDD).
- 상태 조회 라우트 — 비로그인 401, 없는 id 404, 각 상태가 그대로 반환되는지.
- 업로드 Client Component 테스트 — 업로드 성공 응답이 `mapped`면 **사용자 조작 없이** `/api/analyze`가 호출되는지. `mapping_failed`면 호출되지 않고 수동 매핑 UI로 전환되는지.
- 동시 실행 가드 테스트 — `status`가 `analyzing`인 상태에서 `/api/analyze`를 호출하면 LLM 서비스가 호출되지 않고 현재 상태가 반환되는지. 5분이 지난 건은 재시작이 허용되는지.
- `src/lib/errors.test.ts` — 모든 `AppErrorCode`에 대해 `userMessage`가 빈 문자열이 아닌 한국어를 반환하는지.
- `AnalysisProgress` 테스트 — 각 `nextAction`별로 기대한 행동 요소가 렌더되는지, Free일 때 인사이트 단계가 표시되지 않는지, 2분 경과 후 폴링이 멈추는지(타이머 목).

폴링을 `document.visibilityState`로 일시정지시키지 마라. 2초 간격 · 2분 상한이면 최대 60요청이고, 그걸 더 줄이려고 가시성 상태와 타이머를 엮으면 재개 누락 버그만 생긴다.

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
# 1) /upload 에서 fixture 업로드 → 버튼을 더 누르지 않아도 분류까지 진행되고 대시보드로 도착
# 2) 진행 중 새로고침 → 진행 화면이 이어서 표시됨
# 3) 분류를 강제로 실패시킨 뒤(fake 서비스가 throw 하도록 임시 수정) → 거래 목록은 보이고 재시도 버튼이 나오는지
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 상태 분기가 `src/lib/statement-status.ts` 한 곳을 통하는가?
   - 업로드 후 사용자가 버튼을 누르지 않아도 분석이 진행되는가? (ADR-014)
   - 새로고침·재방문에도 진행 상태가 유지되는가?
   - 폴링에 상한이 있는가?
   - 실패 문구가 `statements.error`에서 오는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/1-analysis-engine/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- "분석하기" 버튼을 만들지 마라. 이유: ADR-014. 업로드와 분석은 사용자에게 한 동작이고, 분리하면 처리할 중간 상태가 하나 더 생긴다.
- 진행 상태를 클라이언트 state에만 두지 마라. 이유: 새로고침·탭 전환·세션 만료에서 전부 사라진다. 상태는 `statements.status`가 정본이다.
- 무한 폴링을 돌리지 마라. 이유: 탭을 열어둔 사용자가 서버를 계속 때린다. 2분 상한 후 수동 확인으로 전환한다.
- 백그라운드 작업 큐, 크론, 외부 워커를 도입하지 마라. 이유: MVP 규모에서 불필요한 인프라이고, 재시도 경로로 같은 문제가 해결된다.
- 프론트에서 에러 문구를 새로 만들지 마라. 이유: 같은 실패가 화면마다 다르게 표현된다. `statements.error`를 그대로 쓴다.
- 가맹점명·금액·파일 내용을 로그에 남기지 마라. 이유: Vercel 로그는 처리방침에 적힌 위탁 범위 밖이고, 삭제 요청으로 지울 수 없다.
- 애플리케이션 메모리의 플래그로 동시 실행을 막으려 하지 마라. 이유: 서버리스에서는 인스턴스마다 따로 논다. 조건부 UPDATE로 막는다.
- 분류·인사이트·탐지 로직을 새로 만들거나 고치지 마라. 이유: 이 step은 이미 있는 것들을 잇는 작업이다.
- 대시보드 화면을 만들지 마라. 이유: `2-dashboard/step0`의 작업이다. 이 step은 진행 화면까지만 책임진다.
- 기존 테스트를 깨뜨리지 마라.
