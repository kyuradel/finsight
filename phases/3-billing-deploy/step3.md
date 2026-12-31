# Step 3: hardening

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md` — CRITICAL 규칙 전부. 이 step은 그 규칙들이 **실제로 지켜졌는지 검사하는 장치**를 만드는 step이다.
- `/docs/ARCHITECTURE.md` — "디렉토리 구조", "패턴"의 환경변수·로그 규칙
- `/docs/ADR.md`
- `/src/lib/errors.ts` — `1-analysis-engine/step3`에서 만든 에러 카탈로그
- `/src/app/layout.tsx` — `0-foundation/step0`의 테마 인라인 스크립트
- `/src/app/api/` 하위 라우트 전부
- `/src/services/` 하위 전부
- `/next.config.ts` (또는 `.js`)

이 step은 앞선 14개 step이 전부 끝난 뒤, **실제 배포(`step4`) 직전에** 실행된다. **새 기능을 만들지 않는다.** 이미 있는 코드를 가로질러 점검하고, 같은 실수가 다시 들어오지 못하게 자동 검사를 붙이는 것이 전부다.

**배포보다 먼저 오는 이유**: 보안 헤더와 로그 정비가 없는 빌드를 먼저 공개하면, 첫 공개 시점에 거래 내역이 로그에 남고 CSP가 없는 상태로 돌아간다. 또한 `step4`는 외부 키가 없으면 `blocked`로 멈추므로, 순서가 반대면 키가 없는 동안 이 점검이 영원히 실행되지 않는다(실행기는 blocked에서 즉시 중단한다).

## 배경

앞선 step들은 각자 자기가 만든 것만 검증했다. 그래서 프로젝트 전체에 걸리는 규칙 세 가지는 아무도 검사하지 않는다. 이 step이 그 셋을 담당한다.

## 작업

### 1. 보안 헤더

`src/lib/security-headers.ts` — 헤더 배열을 여기서 export 하고 `next.config`가 import 한다. **헤더 목록을 `next.config`에 직접 인라인하지 마라.** 이유: 테스트에서 import 할 수 없어 검증이 불가능해진다.

```ts
// Supabase origin은 NEXT_PUBLIC_SUPABASE_URL에서 뽑는다. 하드코딩하지 마라.
export function securityHeaders(supabaseUrl: string): { key: string; value: string }[]
```

포함할 헤더:

| 헤더 | 값 |
|---|---|
| `Content-Security-Policy` | 아래 지시어 |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |

CSP 지시어:

```
default-src 'self';
frame-ancestors 'none';
object-src 'none';
base-uri 'self';
form-action 'self';
img-src 'self' data:;
style-src 'self' 'unsafe-inline';
script-src 'self' 'unsafe-inline';
connect-src 'self' <supabaseUrl의 origin>;
```

**`script-src`를 nonce나 해시로 조이지 마라. 이유:** `src/app/layout.tsx`의 테마 인라인 스크립트는 하이드레이션 전에 실행되어야 플래시가 없다. nonce를 쓰면 `headers()` 호출 때문에 모든 라우트가 동적 렌더링으로 바뀌고, 해시를 쓰면 스크립트를 한 글자 고칠 때마다 조용히 깨져서 테마 플래시로만 드러난다. 대신 인라인 스크립트의 **개수를 0으로 묶는 것**을 아래 3번 테스트로 강제한다. 이것이 이 프로젝트에서 `script-src`를 조이는 것과 같은 효과를 낸다.

`connect-src`에 Supabase origin이 빠지면 로그인과 세션 갱신이 전부 깨진다. 로컬 스택(`http://127.0.0.1:54321`)과 프로덕션(`https://<project>.supabase.co`) 양쪽에서 동작해야 하므로 반드시 `NEXT_PUBLIC_SUPABASE_URL`에서 origin을 파싱해 넣어라.

`next.config`의 `headers()`는 모든 경로(`/:path*`)에 이 헤더를 붙인다.

**테스트를 먼저 쓴다.** `src/lib/security-headers.test.ts`:
- 로컬 URL과 프로덕션 URL 각각에 대해 `connect-src`에 해당 origin이 들어가는지
- `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`가 전부 있는지
- 잘못된 URL이 들어오면 throw 하는지

### 2. 로깅 유틸과 횡단 교체

`src/lib/log.ts`:

```ts
// 식별자와 코드만 받는다. 자유 문자열 필드를 추가하지 마라.
export type LogContext = {
  statementId?: string;
  userId?: string;
  route?: string;
  status?: number;
};

export function logError(code: string, ctx?: LogContext): void
export function logWarn(code: string, ctx?: LogContext): void
```

- 출력은 한 줄 JSON. `{ level, code, ...ctx }`만 담는다.
- `ctx`에 허용 키 외의 키가 들어오면 **조용히 버린다**(throw 하지 않는다 — 로깅이 요청을 실패시키면 안 된다).
- `code`는 `src/lib/errors.ts`의 `AppErrorCode` 또는 짧은 kebab-case 문자열. **예외 객체나 그 `message`를 `code`에 넣지 마라.** 이유: Supabase 오류 메시지에는 쿼리 일부가, Anthropic 오류 본문에는 전송한 프롬프트 조각이 들어 있다. 둘 다 가맹점명을 포함할 수 있다.

그다음 **`src/app/api/` 와 `src/services/` 전체를 훑어** `console.log` / `console.error` / `console.warn` 직접 호출을 전부 `logError` / `logWarn`으로 바꾼다. 바꾸면서 인자로 넘기던 예외 객체·응답 본문·행 데이터를 전부 떼어내고 코드와 식별자만 남겨라.

**라우트의 동작을 바꾸지 마라.** 이 작업은 로그 호출부만 교체한다. 응답 코드, 상태 전이, 조건문에 손대지 마라.

### 3. 횡단 가드 테스트

`src/lib/guards.test.ts` — 소스 트리를 읽어 단언하는 테스트. 구현 파일 없이 테스트만 있는 것이 맞다.

1. **로깅** — `src/app/api/**` 와 `src/services/**` 의 `.ts` 파일에 `console.` 직접 호출이 0건이다. (`src/lib/log.ts` 자신은 예외)
2. **인라인 스크립트** — `dangerouslySetInnerHTML`이 등장하는 파일은 `src/app/layout.tsx` 하나뿐이고, 그 안에서도 1회뿐이다.
3. **환경변수 누출** — 소스 전체에서 `NEXT_PUBLIC_` 으로 시작하는 식별자는 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` 둘뿐이다.
   - 빌드 산출물(`.next/static`)을 뒤져 키 값을 찾는 스크립트를 만들지 마라. 서버 전용 키가 클라이언트 번들에 들어가는 경로는 **`NEXT_PUBLIC_` 접두사를 붙이는 것 하나뿐**이고, 그건 이 소스 레벨 단언이 이미 잡는다. 번들 grep은 같은 것을 비싸게 두 번 확인하는 일이다 — 센티넬 값 주입 빌드와 역검증까지 딸려온다.
4. **service role 경계** — `src/lib/supabase/admin.ts` 를 import 하는 파일은 `src/app/api/webhooks/polar/route.ts` 하나뿐이다.

각 단언은 실패했을 때 **어느 파일의 몇 번째 줄인지** 메시지에 담아라. "위반이 있습니다"만 나오면 고칠 수 없다.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
```

그리고 **가드 테스트가 실제로 잡는지** 확인한다. 아무 파일에 `console.error('x')` 한 줄과 `process.env.NEXT_PUBLIC_LEAK_TEST` 참조를 넣고 `npm test`가 **실패하는 것**을 확인한 뒤 원복한다. 잡지 못하는 가드는 없는 것과 같다.

## 검증 절차

1. 위 AC 커맨드를 전부 실행한다.
2. 헤더가 실제로 응답에 실리는지 확인한다(설정 파일 단위 테스트만으로는 부족하다):

```bash
npm run build && npm run start &
curl -sI http://localhost:3000/ | grep -iE "content-security-policy|x-frame-options|strict-transport-security"
```

3. 앱이 여전히 동작하는지 확인한다. CSP가 과하면 **조용히 깨지는 것이 아니라 로그인부터 막힌다**:

```bash
ENABLE_DEV_LOGIN=true npm run dev
# 로그인 → 업로드 → 대시보드까지 한 바퀴 돌고, 브라우저 콘솔에 CSP 위반 메시지가 0건인지 확인
# 테마 토글이 동작하고, 새로고침 시 플래시가 없는지 확인
```

4. 아키텍처 체크리스트:
   - ARCHITECTURE.md 디렉토리 구조를 따르는가?
   - ADR 기술 스택을 벗어나지 않았는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
5. 결과에 따라 `phases/3-billing-deploy/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 새 기능이나 새 화면을 만들지 마라. 이유: 이 step은 점검과 가드 전용이다. 기능이 섞이면 가드 실패인지 기능 버그인지 구분이 안 된다.
- `script-src`에 nonce나 해시를 쓰지 마라. 이유: 위 1번에 적은 대로 테마 플래시와 동적 렌더링 비용을 부른다. 인라인 스크립트 개수를 가드 테스트로 묶는 것이 이 프로젝트의 선택이다.
- CSP 위반이 난다고 `default-src`에 `*`나 `unsafe-eval`을 넣지 마라. 이유: 막으려던 것을 그대로 여는 것이다. 어떤 지시어가 무엇을 막았는지 특정해서 그 지시어만 최소로 열어라.
- 로그 교체 중에 라우트의 응답 코드나 상태 전이를 바꾸지 마라. 이유: 앞선 step들의 테스트가 그 동작을 보장하고 있다. 여기서 바뀌면 어느 step의 계약이 깨졌는지 추적이 어렵다.
- 가드 테스트가 실패한다고 테스트의 허용 목록을 넓혀서 통과시키지 마라. 이유: 허용 목록을 넓히는 순간 그 규칙은 없는 것과 같다. 위반한 코드를 고쳐라. 넓혀야 할 정당한 이유가 있다면 `blocked`로 중단하고 사유를 적어라.
- `npm audit` 수정, 의존성 업그레이드, CI 파이프라인 구성을 하지 마라. 이유: 이 step의 범위 밖이고, 의존성 변경은 앞선 14개 step의 검증을 전부 무효화한다.
- 기존 테스트를 깨뜨리지 마라.
