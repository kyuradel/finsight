# Step 4: deploy

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/ARCHITECTURE.md` — "Mock 경계" 절 전체
- `/docs/ADR.md` — 특히 ADR-001, ADR-011
- `/src/lib/env.ts`, `/src/lib/env.test.ts`
- `/next.config.ts` — `assertProductionEnv` 호출 위치와 `step3`가 붙인 `headers()` 설정
- `/src/lib/security-headers.ts`, `/src/lib/log.ts` — 바로 앞 `step3`의 산출물
- `/src/services/anthropic/index.ts`, `/src/services/polar/index.ts` — fake 전환 조건
- `/src/app/api/webhooks/polar/route.ts`
- `/.env.example`
- `/package.json`

여기까지 제품은 로컬에서 전부 동작하고 보안 헤더·로그 정비까지 끝났지만, **외부 키는 하나도 없다.** 이 step은 키가 들어왔을 때 안전하게 배포되도록 준비하고, 실제 배포를 수행한다.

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
// env.VERCEL_ENV === 'production'일 때, 위 목록 중 비어 있는 키들을 반환한다. 그 외에는 빈 배열.
// 미설정·빈 문자열·공백뿐인 값은 모두 "비어 있음"으로 본다.
```

그리고 기존 `assertProductionEnv`를 확장해 **(a) dev 로그인이 켜져 있거나 (b) 프로덕션 배포 빌드인데 필수 키가 하나라도 비어 있으면 빌드를 실패시킨다.** 에러 메시지에 빠진 키 이름을 **전부** 나열한다 — 하나씩 알려주면 키를 채우는 동안 빌드를 여섯 번 돌려야 한다.

**두 조건의 판정 기준이 다르다. 하나로 합치지 마라.**

| 조건 | 판정 기준 | 이유 |
|---|---|---|
| dev 로그인 활성화 | `NODE_ENV === 'production'` | 프리뷰 배포도 막아야 한다. 프리뷰에 열린 dev 로그인은 공개된 우회로다 |
| 필수 키 누락 | `VERCEL_ENV === 'production'` | 로컬과 프리뷰는 **키 없이 fake로 도는 것이 정상**이다 (ADR-011 mock-first) |

**키 누락을 `NODE_ENV`로 판정하면 안 되는 이유**: `next build`는 그 자체로 프로덕션 빌드다 — Next.js가 `next.config.ts`를 평가하기 **전에** `process.env.NODE_ENV`를 `'production'`으로 세팅한다. 따라서 `NODE_ENV` 기준으로 막으면 아무 옵션 없이 돌린 로컬 `npm run build`가 즉시 실패하고, 앞선 15개 step의 AC가 전부 깨진다. 같은 이유로 `NODE_ENV=production`을 명령 앞에 덧붙여도 새로운 조건이 만들어지지 않는다. `VERCEL_ENV`는 Vercel이 배포에서만 주입하므로(`production` / `preview` / `development`) 로컬에서는 비어 있고, 두 경우를 실제로 가른다.

이것이 ADR-011이 명시한 "프로덕션에서 조용히 fake로 도는 위험"에 대한 방어다. fake 전환 조건이 "키 없음"이므로, 프로덕션에서 키가 빠지면 가짜 분석 결과를 유료로 파는 상태가 된다. **빌드 단계에서 막는다.**

`src/lib/env.test.ts`를 확장하라. 두 함수 모두 `env` 객체를 **인자로 받으므로 실제 환경과 무관하게 단위 테스트할 수 있다.** 빌드를 돌려 확인하지 말고 여기서 경우를 전부 고정하라:

| 입력 | 기대 |
|---|---|
| `VERCEL_ENV='production'` + 필수 키 전부 존재 | `[]` |
| `VERCEL_ENV='production'` + 일부 누락 | 누락된 키 **전부** 나열 |
| `VERCEL_ENV` 미설정 또는 `'preview'` | `[]` — 키가 없어도 통과 |
| 값이 `''` 또는 `'   '` | 누락으로 취급 |

`assertProductionEnv`도 같이 확장한다: `NODE_ENV='production'` + `ENABLE_DEV_LOGIN='true'` → throw(기존 동작 유지), `VERCEL_ENV='production'` + 키 누락 → throw, `VERCEL_ENV` 미설정 + 키 누락 → **throw 하지 않음**.

### 2. Vercel 설정

- `vercel.json`이 필요하면 최소한으로 둔다. 기본값으로 되는 것을 설정으로 적지 마라.
- **함수 실행 시간**: `/api/statements`와 `/api/analyze`는 LLM 호출을 포함해 수십 초가 걸릴 수 있다. 해당 라우트의 `maxDuration`을 상향한다. Fluid compute 기준 **Hobby는 300초가 기본이자 상한, Pro는 기본 300초·최대 800초**다(ADR-001). 설계 전제는 300초이고, 거래 2,000건 상한이 그 안에 들어오게 하는 방어선이다. 또한 **Hobby는 약관상 상업적 사용이 제한**되므로 실제 결제를 받으려면 Pro 전환이 필요하다 — 아래 체크리스트에 적어라.
- Node 런타임을 명시한다. Edge 런타임을 쓰지 마라 — Anthropic SDK와 Supabase SSR이 Node API에 의존한다.
- **`next.config.ts`에는 바로 앞 `step3`이 붙인 `headers()` 설정이 이미 들어 있다.** 환경변수 가드만 추가하고 그 설정을 지우거나 덮어쓰지 마라 — 헤더가 조용히 빠진 채로 배포되면 응답을 직접 확인하기 전까지 드러나지 않는다.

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
- `step3`이 붙인 보안 헤더가 배포 도메인의 응답에도 실려 있는지 확인한다: `curl -sI https://<도메인>/ | Select-String -Pattern "content-security-policy|strict-transport-security|x-frame-options"`. 로컬에서만 확인하고 넘어가지 마라 — 플랫폼 설정이 헤더를 덮어쓰는 경우가 있다.

## Acceptance Criteria

이 프로젝트의 개발 셸은 **PowerShell**이다. `VAR=value cmd` 형식은 PowerShell에서 파싱 에러이므로 쓰지 마라.

```powershell
npm run lint
npm run build      # 키가 없어도 성공해야 한다 (로컬·프리뷰는 fake 경로)
npm test
npm run test:integration
```

환경변수 가드는 **세 가지를 따로** 확인한다. 각 명령 끝에서 환경변수를 되돌려라 — PowerShell은 세션 내내 값을 유지하므로, 지우지 않으면 다음 명령이 조용히 같은 조건으로 돈다.

```powershell
# (1) 프로덕션 배포 빌드 + 필수 키 누락 → 실패해야 정상. 빠진 키 이름이 전부 출력되는지 확인한다.
$env:VERCEL_ENV = 'production'; npm run build; Remove-Item Env:VERCEL_ENV

# (2) dev 로그인 활성화 → 실패해야 정상 (VERCEL_ENV와 무관)
$env:ENABLE_DEV_LOGIN = 'true'; npm run build; Remove-Item Env:ENABLE_DEV_LOGIN

# (3) 평소 빌드 → 성공해야 정상
npm run build
```

(1)이 실패하지 않으면 `.env.local`이 키를 채우고 있는 것이다 — Next.js는 `next.config` 평가 전에 `.env.local`을 읽는다. 그때는 해당 키를 빈 값으로 덮어써서(`$env:ANTHROPIC_API_KEY = ''`) 누락 경로를 재현하고, **실패 원인이 의도한 가드인지 에러 메시지로 확인하라.** 실제 키 값을 출력하거나 커밋에 남기지 마라.

"필수 키가 모두 있으면 통과한다"는 조건은 위 **단위 테스트**가 담당한다. 그걸 확인하겠다고 **더미 키를 `.env.local`에 넣지 마라** — 그 값이 그대로 배포로 흘러가면 ADR-011이 막으려던 상태(프로덕션에서 fake가 도는 것)가 된다.

## 검증 절차

1. 위 AC 커맨드를 실행한다. 가드 (1)(2)가 실제로 실패하고 (3)이 성공하는지, 그리고 실패 메시지가 의도한 가드의 것인지 확인한다.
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
