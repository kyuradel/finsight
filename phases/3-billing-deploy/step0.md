# Step 0: billing

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md` — 요금제 표, **"Free 보관 정책"** 문단
- `/docs/ARCHITECTURE.md` — "Mock 경계", "데이터 모델"의 service role 규칙
- `/docs/ADR.md` — 특히 ADR-003, ADR-008, ADR-011
- `/docs/UI_GUIDE.md`
- `/src/lib/entitlements.ts`, `/src/lib/entitlements.test.ts`
- `/src/lib/supabase/server.ts`, `/src/lib/supabase/client.ts`
- `/src/app/api/statements/route.ts` — Free 보관 정책이 여기에 들어간다
- `/src/app/(app)/layout.tsx`
- `/src/types/db.ts`, `/supabase/migrations/` — `profiles.polar_customer_id`

앞선 Phase에서 업로드 → 분석 → 대시보드 → Pro 게이팅까지 동작하고, `plan`은 DB에서 수동으로 바꿔 테스트해왔다. 이 step은 그 `plan`을 **결제로 바꾸는 경로**를 만든다.

## 작업

### 1. Polar 서비스 — real/fake 경계

`src/services/polar/`:

```ts
// types.ts
export interface PolarService {
  createCheckout(input: { userId: string; email: string; returnTo: string }): Promise<{ url: string }>;
  // Pro 구독 체크아웃 세션을 만들고 리다이렉트할 URL을 반환한다.
}

// index.ts
export function getPolarService(): PolarService
// process.env.POLAR_ACCESS_TOKEN이 비어 있으면 fake, 있으면 real을 반환한다.
```

- `real.ts` — `@polar-sh/sdk`로 체크아웃 생성. **성공 URL은 호출 측이 넘긴 복귀 경로를 쓴다**(아래 2번). `/settings`로 고정하지 마라.
- `fake.ts` — 외부로 나가지 않는다. **`/api/billing/mock-upgrade`로 가는 내부 URL을 반환한다.** 그 라우트는 `isDevLoginEnabled`와 동일한 이중 게이트(`NODE_ENV !== 'production'` && `ENABLE_DEV_LOGIN === 'true'`) 뒤에서만 존재하며, 현재 사용자의 `profiles.plan`을 `'pro'`로 바꾸고 `/settings`로 리다이렉트한다.
  - 이 라우트가 프로덕션에 열려 있으면 누구나 무료로 Pro가 된다. `src/lib/env.ts`의 기존 게이트를 재사용하고, 서버 핸들러에서 플래그를 다시 확인해 거부하라.

### 2. 체크아웃 라우트와 복귀 지점

`src/app/api/billing/checkout/route.ts` — `POST { returnTo? }`:
- 세션 확인. 없으면 401.
- 이미 `plan === 'pro'`면 400.
- `returnTo` 검증은 **`src/lib/safe-redirect.ts`의 `safeInternalPath`를 쓴다**(`0-foundation/step2`에서 만들었다). 여기서 다시 구현하지 마라 — 검증 로직이 두 벌이 되면 한쪽만 고쳐진다.
- `createCheckout` 호출 후 `{ url }` 반환.

**복귀 지점이 이 step의 핵심이다** (`docs/USER_FLOWS.md` S12, 가설 H4). 사용자가 Pro를 사는 유일한 순간은 자기 데이터의 분류 결과를 보고 잠긴 인사이트를 눌렀을 때다. 결제 후 설정 화면으로 돌려보내면 방금 뭘 샀는지 다시 찾아가야 한다.

- 대시보드의 잠긴 영역에서 결제를 시작하면 `returnTo = /dashboard?statement=<id>&upgraded=1`.
- 설정 화면에서 시작하면 `returnTo = /settings?upgraded=1`.
- 2회차 업로드 고지(S13)에서 시작하면 `returnTo = /upload?upgraded=1`.

### 2-1. 전환 직후 Pro 분석 자동 실행

`upgraded=1`을 달고 대시보드로 돌아왔을 때, 해당 명세서에 Pro 분석 결과(`analyses`)가 없으면 **자동으로 분석을 실행한다.** 사용자가 "분석하기"를 다시 누르게 만들지 마라 — 방금 그걸 사려고 결제한 것이다.

- 실행 전에 서버에서 `plan`을 다시 확인한다. 쿼리 파라미터는 신뢰하지 않는다.
- 웹훅이 아직 도착하지 않아 `plan`이 여전히 `'free'`일 수 있다. 이때는 "결제 확인 중입니다" 상태를 보여주고 수동 새로고침 수단을 제공한다(`docs/USER_FLOWS.md` 6절). 무한 폴링을 돌리지 마라.

### 3. 웹훅

`src/app/api/webhooks/polar/route.ts` — `POST`:

1. **서명을 먼저 검증한다.** `POLAR_WEBHOOK_SECRET`으로 검증하고, 실패하면 401로 끝낸다. 서명 검증 전에 본문을 신뢰해서 아무것도 하지 마라.
2. **어느 사용자인지 판정한다.** 체크아웃을 만들 때 서버가 `metadata.userId`에 우리 쪽 사용자 ID를 넣고, 웹훅은 **그 값만** 신뢰한다.
   - **이메일로 사용자를 찾지 마라.** Polar 쪽 이메일은 결제자가 입력하는 값이다. 남의 이메일로 구독을 만들면 그 계정이 Pro가 되거나, 더 나쁘게는 해지 이벤트로 남의 구독을 끊을 수 있다. 권한 상승 경로다.
   - `metadata.userId`가 없거나 형식이 UUID가 아니면 **200으로 응답하고 아무것도 바꾸지 않는다**. 500을 내면 Polar가 무한 재시도한다.
   - 해당 사용자의 `profiles` 행이 없으면(계정 삭제됨) 역시 **200으로 응답하고 종료한다.** 계정 삭제 후에도 구독 이벤트는 도착한다.
3. 구독 활성/갱신 이벤트 → 해당 사용자의 `plan`을 `'pro'`로, `polar_customer_id`를 기록.
4. 구독 취소/만료/환불 이벤트 → `plan`을 `'free'`로. **보관 중이던 명세서는 삭제하지 않는다** (ADR-013). 해지 시점에 데이터를 지우면 해지 버튼이 삭제 버튼이 된다. Free 규칙은 다음 업로드 시점에 적용된다.
5. 같은 이벤트가 재전송되어도 결과가 같아야 한다(**멱등**). Polar는 웹훅을 재시도한다. 순서가 뒤바뀐 재전송에 대비해 이벤트의 타임스탬프가 현재 `profiles`에 기록된 것보다 과거면 무시한다 — 그렇지 않으면 오래된 '취소' 이벤트가 방금 결제한 구독을 꺼버린다.
6. 알 수 없는 이벤트 타입은 200으로 조용히 무시한다. 500을 반환하면 Polar가 무한 재시도한다.
7. 본문 전체나 고객 이메일을 로그에 남기지 마라. 이벤트 타입과 `userId`만 남긴다.

**이 라우트가 service role 키를 쓰는 유일한 곳이다.** 웹훅에는 사용자 세션이 없으므로 RLS를 통과할 수 없다. `src/lib/supabase/admin.ts`를 여기서 처음 만들되:
- 파일 상단에 "Polar 웹훅 전용. 다른 곳에서 import 하지 말 것" 주석을 단다.
- `profiles` 갱신 외의 작업에 쓰지 않는다.

`POLAR_WEBHOOK_SECRET`이 없으면 이 라우트는 모든 요청을 401로 거부한다. fake 모드에서는 웹훅이 아예 오지 않으므로 그래도 된다.

### 4. 설정 화면

`src/app/(app)/settings/page.tsx`:
- 현재 요금제 표시.
- Free: Pro 기능 목록(PRD 요금제 표 기준) + 업그레이드 버튼 → 체크아웃 라우트 호출 후 받은 URL로 이동.
- Pro: 구독 중 표시. 해지는 Polar 고객 포털 링크로 보낸다(직접 해지 UI를 만들지 마라 — MoR이 처리한다).
- UI_GUIDE 규격을 따른다. 가격은 **`src/lib/pricing.ts`의 단일 상수**로 분리한다(이 step에서 만든다). 이 화면도, 체크아웃도, 이후 랜딩도 전부 이 상수를 읽는다. 숫자를 두 번 적지 마라. 값은 PRD 요금제 표를 따른다.

### 5. Free 보관 정책

`src/app/api/statements/route.ts` 업로드 처리에 추가한다:

- `can(plan, 'fullHistory')`가 false인 사용자가 새 명세서를 업로드하면, **적재 성공 후** 그 사용자의 이전 `statements`를 삭제한다. CASCADE로 `transactions`와 `analyses`가 함께 지워진다. 해지 후 남아 있던 여러 건도 이 시점에 정리된다(ADR-013).
- 삭제는 새 명세서 적재가 성공한 뒤에만 한다. 순서를 뒤집어서 "지웠는데 새 업로드가 실패"하는 상황을 만들지 마라.
- **이 삭제는 업로드 사용량 집계에 영향을 주지 않는다.** 하루 업로드 상한은 `upload_events`(`1-analysis-engine/step1`)를 세며 명세서 생명주기와 분리되어 있다. 집계를 `statements` 기준으로 되돌리지 마라 — 이 정책과 맞물려 Free 사용자의 상한이 즉시 무력화된다.
- 업로드 화면에서 **Free 사용자에게 업로드 전에 이 사실을 고지하고 확인을 받는다** (PRD "Free 보관 정책"). 조용히 지우지 마라.
- 이 고지 화면이 두 번째 전환 순간이다(`docs/USER_FLOWS.md` S13). 고지와 함께 "보관하려면 Pro" 경로를 같이 제공하고, 거기서 시작한 결제는 `returnTo = /upload?upgraded=1`로 돌아온다. 고지를 막다른 길로 만들지 마라.

### 6. 테스트

- `src/services/polar/fake.test.ts` — dev 게이트가 꺼져 있을 때 mock 업그레이드 URL을 내놓지 않는지.
- 웹훅 테스트 — 서명 불일치 401, 활성 이벤트로 `plan='pro'`, 취소 이벤트로 `plan='free'`, **같은 이벤트 2회 전송 후에도 결과 동일**, 알 수 없는 타입 200.
- 웹훅 보안 테스트 — `metadata.userId`가 없는 이벤트는 200이고 아무 행도 바뀌지 않는지, **이메일만 일치하고 `userId`가 다른 이벤트가 그 이메일 계정을 Pro로 만들지 않는지**, 존재하지 않는 `userId`(계정 삭제됨)에 대해 200인지, 과거 타임스탬프 이벤트가 무시되는지.
- 체크아웃 라우트 테스트 — 비로그인 401, 이미 Pro면 400.
- 업로드 라우트 테스트 보강 — Free 사용자 업로드 시 이전 명세서가 삭제되고 Pro는 보존되는지, 적재 실패 시 이전 명세서가 **삭제되지 않는지**.
- `mock-upgrade` 라우트 테스트 — 플래그가 꺼져 있으면 404 또는 403.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
NODE_ENV=production ENABLE_DEV_LOGIN=true npm run build   # 실패해야 한다
```

추가 수동 확인 (`POLAR_ACCESS_TOKEN` 없이, fake 경로로):

```bash
ENABLE_DEV_LOGIN=true npm run dev
# /settings → 업그레이드 → mock-upgrade 경유 → plan='pro'로 전환, 인사이트/탐지 열림
# Free 상태에서 2번째 업로드 → 고지 확인 후 이전 명세서가 사라지는지 확인
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - service role 클라이언트가 웹훅에서만 import 되는가?
   - 웹훅이 서명 검증을 **먼저** 하는가? 멱등한가?
   - mock 업그레이드가 이중 게이트 뒤에 있는가?
   - Free 보관 삭제가 적재 성공 **이후**에 일어나는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/3-billing-deploy/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 서명 검증 전에 웹훅 본문으로 DB를 바꾸지 마라. 이유: 누구나 요청을 보내 Pro가 될 수 있다.
- 웹훅에서 이메일로 사용자를 찾지 마라. 이유: 결제자가 입력하는 값이라 남의 계정을 Pro로 만들거나 남의 구독을 해지시킬 수 있다. 서버가 심은 `metadata.userId`만 신뢰한다.
- service role 클라이언트를 웹훅 밖에서 쓰지 마라. 이유: CLAUDE.md CRITICAL 규칙. RLS 우회 경로가 늘어나면 격리 보장이 무너진다.
- 알 수 없는 웹훅 이벤트에 500을 반환하지 마라. 이유: Polar가 무한 재시도하며 로그와 DB를 때린다.
- 구독 해지 UI를 직접 만들지 마라. 이유: MoR인 Polar가 결제·환불·해지의 법적 주체다. 자체 해지 UI는 상태 불일치만 만든다.
- 이전 명세서를 적재 전에 삭제하지 마라. 이유: 적재가 실패하면 사용자가 데이터를 잃는다.
- Free 사용자의 데이터를 고지 없이 삭제하지 마라. 이유: PRD가 명시한 요구사항이고, 고지 없는 삭제는 신뢰를 깬다.
- 실제 Polar 계정을 만들거나 키를 요구하지 마라. 이유: ADR-011. 이 step은 fake 경로로 완결되어야 한다.
- 기존 테스트를 깨뜨리지 마라.
