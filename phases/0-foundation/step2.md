# Step 2: auth-flow

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/ARCHITECTURE.md` — 특히 "디렉토리 구조", "Mock 경계" 절
- `/docs/ADR.md` — 특히 ADR-002, ADR-010, ADR-011
- `/docs/UI_GUIDE.md` — 로그인 화면도 이 규격을 따른다
- `/src/lib/supabase/server.ts`, `/src/lib/supabase/client.ts`
- `/src/types/db.ts`
- `/supabase/migrations/` 전체
- `/src/app/layout.tsx`, `/src/components/ThemeToggle.tsx`

이전 step들에서 Next.js + 테마 토큰 + Supabase 로컬 스택 + 4테이블 RLS 스키마 + Supabase 클라이언트 래퍼가 만들어졌다. 그 코드를 읽고 일관성을 유지하라.

## 작업

### 1. 세션 갱신 미들웨어

`src/middleware.ts` — `@supabase/ssr`의 쿠키 기반 세션은 요청마다 갱신해줘야 만료되지 않는다. 공식 패턴대로 미들웨어에서 세션을 갱신하고 쿠키를 응답에 다시 실어준다.

`matcher`에서 정적 자산(`_next/static`, `_next/image`, 파비콘, 이미지 확장자)은 제외한다.

**미들웨어에서 인증 리다이렉트를 처리하지 마라.** 이유: 보호 범위가 미들웨어와 레이아웃 두 곳에 흩어지면 어느 쪽이 진짜 가드인지 알 수 없게 된다. 리다이렉트는 아래 3번의 레이아웃 가드 한 곳에서만 한다.

### 2. 로그인 화면

`src/app/(auth)/login/page.tsx`:

- Google 로그인 버튼 하나. 클릭하면 브라우저 클라이언트의 `signInWithOAuth({ provider: 'google', options: { redirectTo: <origin>/callback } })`를 호출한다.
- 이미 로그인된 사용자가 들어오면 `/dashboard`로 리다이렉트한다.
- UI_GUIDE의 버튼·입력·레이아웃 규격을 따른다. `max-w-3xl`, 좌측 정렬, 중앙 정렬 금지.
- Google 로고를 쓸 거라면 인라인 SVG로 넣는다. 외부 이미지를 참조하지 마라.

### 3. OAuth 콜백과 착지 지점

`src/app/(auth)/callback/route.ts` — 쿼리의 `code`를 `exchangeCodeForSession`으로 교환한다. `code`가 없거나 교환이 실패하면 `/login?error=...`로 돌려보낸다.

교환에 성공한 뒤 어디로 보낼지는 `docs/USER_FLOWS.md` 2절 진입 상태 표를 따른다:

- `next` 쿼리 파라미터가 있으면 그 경로로 보낸다(아래 5번 세션 만료 복귀가 이걸 쓴다).
- 검증은 **`src/lib/safe-redirect.ts`의 단일 함수**로 한다. 이후 결제 복귀(`returnTo`)도 같은 함수를 쓰므로, 여기서 만들고 다시 구현하지 마라 — 검증 로직이 두 벌이 되면 한쪽만 고쳐진다.

```ts
export function safeInternalPath(raw: string | null, fallback: string): string
// raw가 안전한 내부 경로면 그대로, 아니면 fallback을 반환한다. 절대 throw 하지 않는다.
// 허용: 슬래시 하나로 시작하고, 두 번째 문자가 슬래시나 백슬래시가 아닌 경로.
// 거부: 절대 URL(http:, https:, javascript:, data: 등 스킴 포함), 프로토콜 상대 경로(//evil.com),
//       백슬래시 변형(/\evil.com), 퍼센트 인코딩으로 위장한 것(%2f%2fevil.com), 개행·제어문자 포함.
// 판정 전에 한 번 디코딩해서 검사한다. 디코딩이 실패하면 거부한다.
```
- `next`가 없고 사용자의 `statements`가 0건이면 `/upload`로 보낸다.
- 그 외에는 `/dashboard`.

명세서가 0건인 사용자를 빈 대시보드로 보내지 않는 이유: 할 일이 하나뿐일 때는 그 화면으로 바로 보낸다. 빈 대시보드는 다음 행동을 한 단계 더 생각하게 만든다.

### 4. 인증 가드

`src/app/(app)/layout.tsx` — 서버에서 세션을 조회하고, 없으면 `/login`으로 리다이렉트한다. 이 레이아웃 아래의 모든 라우트가 보호된다.

같은 레이아웃에 최소한의 앱 셸을 둔다: 좌측 제품명, 우측에 테마 토글 + 로그아웃. 네비게이션 항목은 이후 step에서 추가되므로 지금 비워둔다.

`src/app/(app)/dashboard/page.tsx` — **이 step에서는 로그인한 사용자의 이메일과 `plan` 값을 출력하는 자리표시 화면만** 만든다. 실제 대시보드는 `2-dashboard/step0`의 작업이다.

### 5. 세션 만료 복귀

`(app)` 레이아웃 가드가 리다이렉트할 때 현재 경로를 `next` 쿼리 파라미터에 실어 `/login?next=<현재경로>`로 보낸다. 로그인 후 콜백이 그 경로로 돌려보낸다.

로그인 화면은 `next`가 있을 때 원래 보던 화면으로 돌아간다는 안내를 한 줄 띄운다. `docs/USER_FLOWS.md` 6절의 "업로드 중 세션 만료" 항목이 이 경로다.

업로드 도중 세션이 만료된 경우 **파일 자체는 복구되지 않는다.** 복귀 후 파일을 다시 선택해야 한다는 것을 안내 문구에 포함하라. 복구되는 것처럼 보이게 만들지 마라.

### 6. 로그아웃

`src/components/SignOutButton.tsx` (Client) + 서버 액션 또는 `POST /api/auth/signout`. 세션을 파기하고 `/login`으로 보낸다. GET으로 로그아웃되게 만들지 마라(프리페치에 의해 로그아웃된다).

### 7. 개발용 로그인 문 (mock-first)

로컬 Supabase에서 Google provider는 실제 client ID를 요구하므로, 키가 들어오기 전까지 세션을 만들 수단이 필요하다.

`src/lib/env.ts`:

```ts
export function isDevLoginEnabled(env: NodeJS.ProcessEnv): boolean
// true 조건: env.NODE_ENV !== 'production' && env.ENABLE_DEV_LOGIN === 'true'
// 둘 중 하나라도 어긋나면 false. 'TRUE', '1', 'yes' 같은 변형은 모두 false로 취급한다.

export function assertProductionEnv(env: NodeJS.ProcessEnv): void
// NODE_ENV === 'production'인데 ENABLE_DEV_LOGIN === 'true'이면 throw 한다.
```

**`isDevLoginEnabled`와 `assertProductionEnv`를 테스트 먼저 작성하라** (`src/lib/env.test.ts`). 케이스: 두 조건 모두 만족 / NODE_ENV만 production / 플래그 변형 문자열 / 플래그 미설정.

`assertProductionEnv`를 `next.config.ts`에서 호출해 **프로덕션 빌드 시 dev 로그인이 켜져 있으면 빌드가 실패하게** 한다.

개발용 로그인 자체는 `isDevLoginEnabled`가 true일 때만 렌더/동작한다:
- `/login` 화면 하단에 이메일+비밀번호 폼을 조건부로 렌더한다.
- 제출 시 Supabase 비밀번호 인증으로 세션을 만든다. 해당 사용자가 없으면 그 자리에서 생성한다(로컬 전용이므로 service role이 아니라 `signUp`을 쓴다).
- 이 폼과 핸들러 모두 플래그가 꺼져 있으면 존재하지 않아야 한다. 화면에서 숨기는 것만으로 끝내지 마라 — 서버 핸들러도 플래그를 다시 확인하고 거부해야 한다.

### 8. 테스트

- `src/lib/env.test.ts` — 위 명세대로 (TDD).
- `src/lib/safe-redirect.test.ts` (TDD) — 허용: `/dashboard`, `/dashboard?statement=1`. 거부하고 fallback으로 대체: `https://evil.com`, `//evil.com`, `/\evil.com`, `%2f%2fevil.com`, `javascript:alert(1)`, 빈 문자열, `null`, 개행이 섞인 값.
- `src/app/(auth)/login/page.test.tsx` 또는 분리한 폼 컴포넌트 테스트 — dev 플래그가 꺼져 있을 때 비밀번호 폼이 렌더되지 않고, 켜져 있을 때 렌더되는 것을 단언한다. Supabase 클라이언트는 목으로 대체한다.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
```

추가 수동 확인:

```bash
ENABLE_DEV_LOGIN=true npm run dev
# /dashboard 접근 → /login?next=/dashboard 리다이렉트
# 명세서 0건 사용자의 첫 로그인 → /upload 착지
# dev 로그인으로 진입 → /dashboard에 이메일과 plan='free' 표시
# 로그아웃 → /login 리다이렉트
```

그리고 **`NODE_ENV=production ENABLE_DEV_LOGIN=true npm run build`가 실패하는 것**을 확인한다. 실패하지 않으면 이 step은 완료가 아니다.

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - ARCHITECTURE.md 디렉토리 구조를 따르는가? (`(auth)`, `(app)` 라우트 그룹)
   - ADR 기술 스택을 벗어나지 않았는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가? (특히 dev 로그인 이중 게이트)
   - UI_GUIDE.md 규격을 따르는가?
3. 결과에 따라 `phases/0-foundation/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 프로덕션 경로에 Google 외의 로그인 수단을 추가하지 마라. 이유: ADR-010. 개발용 비밀번호 로그인은 플래그 뒤에서만 존재한다.
- dev 로그인 게이트를 환경변수 하나로 줄이지 마라. 이유: `NODE_ENV` 단독이면 프리뷰 배포에서 열리고, 플래그 단독이면 프로덕션에서 실수로 켤 수 있다. 두 조건이 모두 필요하다.
- service role 키를 쓰지 마라. 이유: CLAUDE.md CRITICAL 규칙. dev 사용자 생성도 `signUp`으로 처리한다.
- 대시보드 UI를 구현하지 마라. 이유: `2-dashboard/step0`의 작업이고, UI_GUIDE 차트 규격 검토가 필요하다.
- CSV 업로드나 분석 관련 코드를 만들지 마라. 이유: `1-analysis-engine`의 작업이다.
- 기존 테스트를 깨뜨리지 마라.
