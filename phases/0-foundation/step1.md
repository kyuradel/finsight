# Step 1: db-schema

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/ARCHITECTURE.md` — 특히 "데이터 모델", "Mock 경계" 절
- `/docs/ADR.md` — 특히 ADR-002, ADR-007, ADR-011
- `/src/lib/format.ts`, `/src/lib/format.test.ts` — 이전 step에서 만든 금액 처리 방식
- `/package.json`, `/vitest.config.ts`, `/tsconfig.json`

이전 step에서 Next.js 15 + TS strict + Tailwind + Vitest가 세팅되었고, 테마 토큰과 금액 포매터가 들어있다. 그 코드를 읽고 일관성을 유지하라.

## 작업

### 1. Supabase 로컬 스택

```bash
npm i -D supabase
npx supabase init
npx supabase start
```

`npx supabase start`는 Docker Desktop이 실행 중이어야 한다. **Docker 데몬에 연결하지 못해 실패하면 즉시 중단하고 이 step을 `blocked`로 기록하라** (`blocked_reason`: "Docker Desktop이 실행되지 않아 로컬 Supabase 스택을 띄울 수 없음"). 외부 Supabase 계정을 만들거나 원격 프로젝트에 연결하는 식으로 우회하지 마라.

`npx supabase start`가 출력하는 로컬 URL / anon key / service_role key를 `.env.local`에 기록한다:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
```

`.env.local`이 `.gitignore`에 포함되어 있는지 확인하고, 없으면 추가한다. 같은 키 목록을 값 없이 담은 `.env.example`을 만들어 커밋한다.

### 2. 마이그레이션

`supabase/migrations/` 아래에 마이그레이션을 작성한다. `docs/ARCHITECTURE.md`의 "데이터 모델"이 정본이다.

테이블: `profiles`, `statements`, `transactions`, `analyses`.

반드시 지켜야 할 규칙:

- 금액 컬럼(`transactions.amount`)은 `numeric`. `float`/`double precision`를 쓰지 마라.
- `transactions.statement_id`, `analyses.statement_id`는 `references statements(id) on delete cascade`.
- `statements.user_id`, `transactions.user_id`, `analyses.user_id`는 `references auth.users(id) on delete cascade`.
- `profiles.plan`은 `text` + `check (plan in ('free','pro'))`, 기본값 `'free'`.
- `statements.status`는 `text` + `check` 제약으로 허용값을 묶는다. 허용값은 `docs/USER_FLOWS.md` 3절 상태 기계에 나열된 것 전부다: `parsing`, `mapping`, `mapped`, `categorizing`, `categorized`, `analyzing`, `ready`, `parse_failed`, `mapping_failed`, `no_valid_rows`, `categorize_failed`, `insight_failed`. 기본값은 `'parsing'`.
- `statements.error`는 `text` nullable. 사용자가 읽을 한국어 문장만 담는다. 스택 트레이스를 넣지 마라.
- `statements.period_start`, `period_end`는 nullable이다. 파싱이 실패한 시점에는 아직 값이 없다.
- `analyses.kind`는 `text` + `check (kind in ('insight','anomaly'))`.
- `statements.column_mapping`, `analyses.payload`는 `jsonb`.
- 조회 패턴에 맞는 인덱스: `statements(user_id, status)`, `transactions(statement_id)`, `transactions(user_id, txn_date)`, `statements(user_id, created_at desc)`, `analyses(statement_id, kind)`.

RLS:

- `profiles`, `statements`, `transactions`, `analyses` 전부 `enable row level security`.
- `statements`, `transactions`, `analyses`: select / insert / update / delete 정책을 `auth.uid() = user_id` 기준으로 건다.
- **INSERT와 UPDATE 정책에는 반드시 `with check`를 쓴다.** `using`만 쓴 INSERT 정책은 아무것도 제한하지 않아서, 다른 사람의 `user_id`를 담은 행을 삽입할 수 있다. UPDATE에는 `using`과 `with check`를 **둘 다** 건다 — `with check`가 없으면 자기 행의 `user_id`를 남의 것으로 바꿔 넘길 수 있다.
- **`profiles`에는 SELECT 정책만 건다.** `auth.uid() = id`로 자기 행만 읽는다. **INSERT / UPDATE / DELETE 정책을 만들지 마라.**
  - 이유: `profiles.plan`이 요금제 판정의 근거다. 사용자에게 UPDATE 권한을 주면 브라우저에서 anon 키로 `update profiles set plan = 'pro'`를 실행해 **결제 없이 Pro가 된다.** 이건 RLS가 막아줄 수 없는 종류의 구멍이다 — 정책이 허용하는 순간 정상 동작이 된다.
  - 행 생성은 아래 트리거(`security definer`)가, `plan` 변경은 Polar 웹훅(service role)만 한다. 사용자 세션이 `profiles`에 쓰는 경로는 존재하지 않는다.
- **정책 없이 RLS만 켜두지 마라.** 정책이 빠진 테이블은 조용히 빈 결과를 반환해서 버그를 찾기 어렵다. 단 `profiles`의 쓰기 정책 부재는 의도된 것이므로 마이그레이션에 주석으로 이유를 남겨라.

트리거:

- `auth.users`에 INSERT가 발생하면 `profiles` 행을 `plan = 'free'`로 생성하는 `security definer` 함수 + 트리거. 이미 존재하면 아무것도 하지 않는다(멱등).
- **모든 `security definer` 함수에 `set search_path = ''`를 지정하고, 테이블 이름을 전부 스키마로 한정하라**(`public.profiles`, `auth.users`). 이유: `search_path`가 고정되지 않은 `security definer` 함수는 호출자가 `search_path`를 바꿔 동명의 가짜 테이블을 끼워넣으면 정의자 권한으로 그걸 실행한다. Supabase 보안 린트가 `function_search_path_mutable`로 잡는 항목이다.

### 3. 타입

`src/types/db.ts`에 네 테이블의 Row 타입을 손으로 정의한다. `amount`는 `string`(numeric은 드라이버가 문자열로 준다), 날짜는 `string`.

`supabase gen types`로 생성하지 마라 — 생성 파일은 로컬 스택에 묶이고 diff가 커진다.

### 4. Supabase 클라이언트

`@supabase/supabase-js`, `@supabase/ssr` 설치 후:

- `src/lib/supabase/server.ts` — `createServerClient`로 쿠키 기반 클라이언트를 만드는 함수. Server Component / Route Handler에서 쓴다.
- `src/lib/supabase/client.ts` — `createBrowserClient`. 브라우저용.

**service role 키를 쓰는 클라이언트는 이 step에서 만들지 마라.** 이유: CLAUDE.md CRITICAL 규칙상 service role 경로는 Polar 웹훅 하나뿐이며, 그 step에서 만든다. 지금 만들어두면 다른 코드가 가져다 쓴다.

### 5. RLS 통합 테스트

`src/lib/supabase/rls.integration.test.ts`:

- service role 키로 `auth.admin.createUser`를 써서 사용자 A, B를 만든다.
- 각 사용자 세션 토큰으로 클라이언트를 만든다.
- A가 `statements` + `transactions`를 삽입한다.
- **A는 자기 행을 읽을 수 있고, B는 같은 행을 0건으로 읽는다**를 단언한다.
- B가 A의 `statement_id`로 INSERT를 시도하면 실패하는 것을 단언한다.
- B가 **자기 행에 A의 `user_id`를 담아** INSERT를 시도하면 실패하는 것을 단언한다(`with check` 검증).
- **A가 자기 세션으로 `update profiles set plan = 'pro'`를 시도하면 실패하는 것을 단언한다.** 이 테스트가 통과하지 않으면 결제 시스템 전체가 무의미하다. 권한 상승 회귀를 잡는 가장 중요한 테스트다.
- A가 B의 `profiles` 행을 읽으려 하면 0건인 것을 단언한다.
- 테스트 종료 시 생성한 사용자를 삭제한다.

이 테스트는 로컬 스택이 떠 있어야만 돌아가므로 **단위 테스트와 분리한다**:

- `vitest.config.ts`의 기본 `include`에서 `*.integration.test.ts`를 제외한다.
- `package.json`에 `"test:integration": "vitest run --mode integration <해당 패턴>"` 형태의 별도 스크립트를 추가한다. 정확한 플래그는 설치된 vitest 버전에 맞춰 정하되, `npm test`가 로컬 스택 없이 통과해야 한다는 조건은 반드시 만족해야 한다.

## Acceptance Criteria

```bash
npx supabase status          # 로컬 스택이 running
npm run lint
npm run build
npm test                     # 단위 테스트 — 로컬 스택 없이도 통과해야 함
npm run test:integration     # RLS 테스트 통과
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - ARCHITECTURE.md "데이터 모델"의 컬럼·제약이 마이그레이션과 일치하는가?
   - 네 테이블 모두 RLS가 켜져 있는가? `profiles`에 쓰기 정책이 **없는** 것이 맞는가?
   - INSERT/UPDATE 정책에 `with check`가 있는가?
   - 모든 `security definer` 함수에 `set search_path = ''`가 있는가?
   - service role 키를 쓰는 코드가 없는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/0-foundation/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- `profiles`에 사용자용 UPDATE 정책을 만들지 마라. 이유: 결제 없이 `plan`을 `'pro'`로 바꿀 수 있게 된다. 편의상 넣고 싶어지더라도 넣지 마라 — 이 한 줄이 유료화 전체를 무력화한다.
- RLS를 끄거나 `using (true)` 정책으로 우회하지 마라. 이유: 원본 금융 거래를 저장하는 프로젝트에서 행 격리는 애플리케이션 코드가 아니라 DB가 보장해야 한다 (ADR-007).
- 원격 Supabase 프로젝트에 연결하지 마라. 이유: mock-first 원칙상 이 Phase는 외부 계정 없이 끝나야 한다 (ADR-011).
- 로그인 화면이나 인증 플로우를 만들지 마라. 이유: 다음 step의 작업이다.
- 시드 데이터를 넣지 마라. 이유: 테스트는 자기 데이터를 스스로 만들고 치운다. 시드가 있으면 테스트가 전역 상태에 의존하게 된다.
- `amount`를 `integer`로 바꾸지 마라. 이유: 명세서에 소수점 금액이 들어오는 카드사가 있고, numeric이 문자열로 오는 것을 전제로 `formatKRW`가 작성되어 있다.
