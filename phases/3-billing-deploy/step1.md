# Step 1: data-deletion

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md` — 핵심 기능 6번
- `/docs/ARCHITECTURE.md` — "데이터 모델"의 CASCADE 규칙
- `/docs/ADR.md` — 특히 ADR-007
- `/docs/UI_GUIDE.md` — Danger 버튼 스타일
- `/src/app/(app)/settings/page.tsx`
- `/src/app/api/statements/route.ts`
- `/src/lib/supabase/server.ts`, `/src/lib/supabase/admin.ts` (웹훅 전용)
- `/supabase/migrations/` 전체 — CASCADE가 실제로 걸려 있는지 확인하라

원본 금융 거래를 저장하기로 한 이상(ADR-007), 사용자가 그것을 지울 수 있어야 한다. 이 step은 그 경로를 만든다.

## 작업

### 1. 명세서 삭제

`src/app/api/statements/[id]/route.ts` — `DELETE`:
- 세션 확인. 없으면 401.
- 세션 클라이언트로 `statements` 행을 삭제한다. RLS가 소유권을 보장하므로 별도 소유자 검사를 중복으로 넣지 마라.
- 삭제된 행이 0건이면 404.
- `transactions`, `analyses`는 CASCADE로 함께 삭제된다. **수동으로 하위 테이블을 먼저 지우는 코드를 쓰지 마라** — CASCADE가 제대로 걸려 있는지 확인하는 것이 더 중요하다. 안 걸려 있으면 마이그레이션을 고쳐라.

`1-analysis-engine/step1`에서 재제출용으로 만든 서버 액션이 있다면, 이 라우트로 통합하고 중복을 제거하라.

### 2. 계정 삭제

`src/app/api/account/route.ts` — `DELETE`:
- 세션 확인. 없으면 401.
- 사용자의 모든 `statements`를 삭제한다(CASCADE로 하위 전부 삭제).
- `profiles` 행을 삭제한다.
- 세션을 파기하고 `/`로 보낼 수 있게 응답한다.

`auth.users` 행 자체의 삭제는 service role이 필요하다. **웹훅 전용 admin 클라이언트를 여기서 가져다 쓰지 마라.** 대신:
- 마이그레이션에 `security definer` 함수 `delete_own_account()`를 추가한다. 이 함수는 `auth.uid()`를 기준으로 자기 자신만 지우며, 인자를 받지 않는다(다른 사용자 ID를 넘길 수 없게 한다).
- **`set search_path = ''`를 지정하고 테이블을 전부 스키마로 한정하라**(`auth.users`, `public.profiles`). 이유: `search_path`가 열린 `security definer` 함수는 호출자가 동명의 가짜 테이블을 끼워넣어 정의자 권한으로 실행시킬 수 있다.
- 함수 실행 권한을 `authenticated`에게만 부여하고 `anon`에서는 회수한다(`revoke execute ... from anon`).
- 라우트는 세션 클라이언트로 이 함수를 RPC 호출한다.

인자를 받지 않는 이유: 사용자 ID를 인자로 받는 `security definer` 함수는 남의 계정을 지울 수 있는 구멍이 된다.

### 3. 설정 화면 UI

`src/app/(app)/settings/page.tsx`에 추가:

- **데이터 관리** 섹션: 업로드한 명세서 목록 + 각 항목의 삭제 버튼. 삭제 전 확인을 받는다.
- **계정 삭제** 섹션: 무엇이 지워지는지 명시한다 — "업로드한 명세서, 거래 내역, 분석 결과가 모두 삭제되며 복구할 수 없습니다."
  - 확인 절차는 체크박스 하나로 끝내지 말고, 사용자가 자신의 이메일을 직접 입력해야 버튼이 활성화되게 한다. 이유: 되돌릴 수 없는 작업이다.
  - Pro 구독 중이면 "구독은 별도로 해지해야 합니다" 안내와 Polar 포털 링크를 함께 보여준다. 계정 삭제가 구독을 자동 해지하지 않는다.
- Danger 버튼은 UI_GUIDE의 Danger 스타일을 쓴다. 경고색을 본문 텍스트 색으로 쓰지 마라.

### 4. 개인정보처리방침

`src/app/(marketing)/privacy/page.tsx` — 정적 페이지. 아래 항목을 실제 구현과 일치하게 작성한다:

- 수집 항목: Google 계정 이메일, 업로드한 명세서의 거래 내역(날짜·가맹점명·금액), 분석 결과
- 수집 목적: 지출 분석 서비스 제공
- 제3자 제공/처리 위탁: **Anthropic(분석), Supabase(저장), Polar(결제), Vercel(호스팅)**
  - Anthropic에 보내는 범위를 구체적으로 적어라: 컬럼 헤더와 샘플 3행, 고유 가맹점명, 카테고리 집계와 상위 가맹점. **개별 거래 전체를 보내지 않는다는 점을 명시한다.**
- 보유 기간: Free는 최신 명세서 1건, Pro는 해지/삭제 시까지. **구독을 해지해도 기존 데이터는 다음 업로드 또는 삭제 시점까지 보관된다는 점을 명시한다**(ADR-013).
- 파기 방법: 명세서 단위 삭제, 계정 삭제 (경로를 함께 적어라)
- 서버 로그: 오류 추적을 위해 호스팅 제공자(Vercel)에 요청 로그가 남는다는 점. **거래 내역·가맹점명·금액은 로그에 기록하지 않는다**는 점을 함께 적는다. 구현이 실제로 그런지 확인하고 적어라.
- 문의처

**없는 사실을 적지 마라.** 암호화 수준, 인증 획득, 보안 조치를 구현하지 않았다면 쓰지 않는다. 랜딩과 푸터에서 이 페이지로 링크한다.

### 5. 테스트

- 명세서 삭제 라우트 — 비로그인 401, 없는 id 404, 삭제 후 `transactions`/`analyses`가 0건(통합 테스트에서 CASCADE 실제 확인).
- 계정 삭제 라우트 — 비로그인 401, 삭제 후 해당 사용자의 모든 테이블 행이 0건.
- `delete_own_account()` 통합 테스트 — 사용자 A가 호출했을 때 **B의 데이터는 남아 있는지** 단언한다.
- 설정 화면 테스트 — 이메일을 정확히 입력하기 전에는 계정 삭제 버튼이 비활성인지.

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
# /settings → 명세서 삭제 → 대시보드에서 사라지고 다른 명세서는 남아있는지
# /settings → 계정 삭제 (이메일 입력) → 로그아웃되고 재로그인 시 빈 상태
# /privacy 가 랜딩 푸터에서 접근 가능한지
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - CASCADE가 마이그레이션에 실제로 걸려 있고 통합 테스트로 확인되는가?
   - `delete_own_account()`가 인자를 받지 않는가? 남의 데이터가 남는가?
   - 웹훅 전용 admin 클라이언트를 가져다 쓰지 않았는가?
   - 개인정보처리방침의 내용이 실제 구현과 일치하는가? (특히 Anthropic 전송 범위)
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/3-billing-deploy/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- `security definer` 함수가 사용자 ID를 인자로 받게 만들지 마라. 이유: 남의 계정을 지울 수 있는 구멍이 된다. `auth.uid()`만 쓴다.
- 웹훅 전용 admin 클라이언트를 계정 삭제에 가져다 쓰지 마라. 이유: CLAUDE.md CRITICAL 규칙. RLS 우회 경로를 늘리지 않는다.
- 하위 테이블을 수동으로 먼저 지우는 코드를 쓰지 마라. 이유: CASCADE가 제대로 걸렸는지 검증되지 않은 채 가려진다.
- 계정 삭제를 확인 없이 실행하지 마라. 이유: 되돌릴 수 없다.
- 개인정보처리방침에 구현하지 않은 보안 조치를 적지 마라. 이유: 사실이 아닌 고지다.
- 랜딩 페이지를 구현하지 마라. 이유: 다음 step의 작업이다. 이 step에서는 `/privacy`만 만들고, 푸터 링크는 다음 step에서 연결된다 — 랜딩이 아직 없으면 링크 추가는 다음 step에 맡겨라.
- 기존 테스트를 깨뜨리지 마라.
