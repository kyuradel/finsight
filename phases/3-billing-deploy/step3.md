# Step 3: deploy

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/ARCHITECTURE.md` — "Mock 경계" 절 전체
- `/docs/ADR.md` — 특히 ADR-001, ADR-011
- `/src/lib/env.ts`, `/src/lib/env.test.ts`
- `/next.config.ts` — `assertProductionEnv` 호출 위치
- `/src/services/anthropic/index.ts`, `/src/services/polar/index.ts` — fake 전환 조건
- `/src/app/api/webhooks/polar/route.ts`
- `/.env.example`
- `/package.json`

여기까지 제품은 로컬에서 전부 동작하지만, **외부 키는 하나도 없다.** 이 step은 키가 들어왔을 때 안전하게 배포되도록 준비하고, 실제 배포를 수행한다.

## 작업

### 1. 프로덕션 환경변수 검증 (TDD — 구현보다 먼저)

`src/lib/env.ts`를 확장한다:

```ts
export const REQUIRED_PRODUCTION_ENV = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ANTHROPIC_API_KEY',
  'POLAR_ACCESS_TOKEN',
  'POLAR_WEBHOOK_SECRET',
] as const;

export function findMissingProductionEnv(env: NodeJS.ProcessEnv): string[]
// NODE_ENV === 'production'일 때 위 목록 중 비어 있는 키들을 반환한다. 아니면 빈 배열.
```

그리고 기존 `assertProductionEnv`를 확장해 **프로덕션 빌드에서 (a) dev 로그인이 켜져 있거나 (b) 필수 키가 하나라도 비어 있으면 빌드를 실패시킨다.** 에러 메시지에 빠진 키 이름을 모두 나열한다.

이것이 ADR-011이 명시한 "프로덕션에서 조용히 fake로 도는 위험"에 대한 방어다. fake 전환 조건이 "키 없음"이므로, 프로덕션에서 키가 빠지면 가짜 분석 결과를 유료로 파는 상태가 된다. **빌드 단계에서 막는다.**

`src/lib/env.test.ts`를 확장하라. 케이스: 프로덕션 + 전체 키 존재 → 통과, 프로덕션 + 일부 누락 → 누락 키 전부 나열, 개발 환경 → 항상 통과, 빈 문자열과 공백 문자열을 누락으로 취급하는지.

### 2. Vercel 설정

- `vercel.json`이 필요하면 최소한으로 둔다. 기본값으로 되는 것을 설정으로 적지 마라.
- **함수 실행 시간**: `/api/statements`와 `/api/analyze`는 LLM 호출을 포함해 10초를 넘길 수 있다. 해당 라우트의 `maxDuration`을 상향한다(Hobby 플랜은 60초가 상한). 상한을 넘기면 Pro 플랜이 필요하다는 사실을 아래 체크리스트에 적어라.
- Node 런타임을 명시한다. Edge 런타임을 쓰지 마라 — Anthropic SDK와 Supabase SSR이 Node API에 의존한다.

### 3. 배포 체크리스트 문서

`docs/DEPLOY.md`를 만든다. 사용자가 키를 발급받아 직접 수행할 절차를 **순서대로, 구체적으로** 적는다:

1. **Supabase** — 프로젝트 생성 → `supabase link` → `supabase db push`로 마이그레이션 적용 → URL/anon key/service role key 확보
2. **Google OAuth** — Google Cloud Console에서 OAuth 클라이언트 생성 → 승인된 리디렉션 URI에 Supabase 콜백 URL 등록 → Supabase Auth의 Google provider에 client ID/secret 입력 → Supabase의 Site URL과 Redirect URL에 배포 도메인 등록
3. **Anthropic** — API 키 발급
4. **Polar** — 계정 생성 → Pro 구독 제품 생성(가격은 코드의 상수와 일치시킬 것) → access token 발급 → 웹훅 엔드포인트를 `https://<도메인>/api/webhooks/polar`로 등록하고 secret 확보
5. **Vercel** — 저장소 연결 → 환경변수 입력(`.env.example`의 전체 목록, `ENABLE_DEV_LOGIN`은 **설정하지 않음**) → 배포
6. **배포 후 확인** — 아래 7번의 점검 목록

각 단계에 "이게 빠지면 무엇이 깨지는지"를 한 줄씩 덧붙여라. 예: Supabase Redirect URL을 등록하지 않으면 OAuth 콜백이 로컬호스트로 돌아간다.

### 4. README

`README.md`를 만든다: 제품 한 줄 설명, 로컬 개발 절차(Docker Desktop 실행 → `npx supabase start` → `ENABLE_DEV_LOGIN=true npm run dev`), 테스트 실행법, `docs/` 문서 안내. 기능을 장황하게 나열하지 마라.

### 5. 실제 배포

위 준비가 끝나면 배포를 시도한다. **외부 계정/키가 없어 진행할 수 없으면 이 step을 `blocked`로 기록하고 즉시 중단하라.**

`blocked_reason`에는 필요한 것을 구체적으로 적는다: "Supabase 프로젝트, Google OAuth 클라이언트, Anthropic API 키, Polar 계정+제품+웹훅 secret, Vercel 프로젝트 연결이 필요함. docs/DEPLOY.md의 1~5단계를 사용자가 수행해야 함."

키를 요구하거나, 더미 값을 넣어 배포를 통과시키려 하지 마라.

### 6. 배포 후 점검 (키가 주어진 경우에만)

- 랜딩 → Google 로그인 → 대시보드 진입
- fixture CSV 업로드 → 매핑 표시 → 분류 결과
- `plan='free'` 상태에서 인사이트·탐지가 잠겨 있는지
- Polar 체크아웃 → 결제(테스트 모드) → 웹훅 수신 → `plan='pro'` 전환 → 기능 열림
- 구독 취소 → 웹훅 → `plan='free'` 복귀
- 명세서 삭제, 계정 삭제
- `/privacy` 접근
- **프로덕션에서 `mock-upgrade` 라우트가 404/403인지** 직접 확인한다. 이게 열려 있으면 즉시 중단하고 수정하라.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
```

환경변수 가드 확인 (둘 다 **실패해야 정상**):

```bash
NODE_ENV=production ENABLE_DEV_LOGIN=true npm run build
NODE_ENV=production npm run build        # 필수 키가 비어 있으므로 실패
```

## 검증 절차

1. 위 AC 커맨드를 실행한다. 가드 커맨드 2개가 실제로 실패하는지 확인한다.
2. 아키텍처 체크리스트를 확인한다:
   - 프로덕션 빌드가 키 누락과 dev 로그인 활성화를 둘 다 막는가?
   - 에러 메시지가 빠진 키를 전부 알려주는가?
   - Edge 런타임을 쓰지 않았는가?
   - `docs/DEPLOY.md`의 절차가 실제 코드가 읽는 환경변수 이름과 일치하는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/3-billing-deploy/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 외부 계정/키 미비 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 더미 키나 플레이스홀더 값으로 프로덕션 빌드를 통과시키지 마라. 이유: fake 서비스가 프로덕션에서 돌면서 가짜 분석 결과를 유료로 제공하게 된다. 이게 ADR-011이 인정한 가장 큰 위험이다.
- 환경변수 가드를 느슨하게 만들지 마라(경고만 출력하고 통과시키기 등). 이유: 경고는 읽히지 않는다. 빌드 실패만이 실제 방어다.
- Edge 런타임을 쓰지 마라. 이유: Anthropic SDK와 `@supabase/ssr`이 Node API에 의존한다.
- `ENABLE_DEV_LOGIN`을 Vercel 환경변수에 넣지 마라. 프리뷰 환경에도 넣지 마라. 이유: 프리뷰 URL은 공개되며 누구나 로그인하고 무료로 Pro가 될 수 있다.
- 사용자에게 API 키를 대화창에 붙여넣으라고 요구하지 마라. 이유: 키는 Vercel/로컬 `.env.local`에 직접 넣는 것이다.
- 새 기능을 추가하지 마라. 이유: 이 step은 배포 준비다.
- 기존 테스트를 깨뜨리지 마라.
