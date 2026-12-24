# 아키텍처

## 디렉토리 구조
```
src/
├── app/
│   ├── (marketing)/
│   │   ├── page.tsx              # 랜딩
│   │   └── privacy/page.tsx      # 개인정보처리방침
│   ├── (auth)/
│   │   ├── login/page.tsx           # Google 로그인 버튼
│   │   └── callback/route.ts        # OAuth 코드 교환
│   ├── (app)/
│   │   ├── layout.tsx            # 인증 가드
│   │   ├── dashboard/page.tsx
│   │   ├── upload/page.tsx
│   │   └── settings/page.tsx     # 요금제, 데이터 삭제
│   └── api/
│       ├── statements/route.ts           # 업로드 + 파싱
│       ├── statements/[id]/route.ts      # 삭제
│       ├── analyze/route.ts              # 분류/인사이트/탐지
│       ├── account/route.ts              # 계정 삭제
│       └── webhooks/polar/route.ts       # 구독 상태 갱신
├── components/        # UI 컴포넌트 (charts/ 하위에 차트)
├── types/             # TypeScript 타입 정의
├── lib/               # supabase 클라이언트, 포맷터, 권한 체크
└── services/          # 외부 API 래퍼 (anthropic, polar, csv)
```

## 패턴
- **Server Components 기본.** 대시보드는 서버에서 Supabase를 직접 읽어 렌더한다. 업로드 진행 상태, 테마 토글처럼 인터랙션이 필요한 곳만 Client Component.
- **외부 API는 `services/`에서만 호출한다.** 컴포넌트와 API 라우트는 서비스 함수를 호출할 뿐 SDK를 직접 만지지 않는다. 이게 Vitest 목 경계가 된다.
- **Anthropic/Polar 키는 서버 전용.** 클라이언트 번들에 들어가는 환경변수는 Supabase anon key와 URL뿐이다.
- **권한 체크는 서버에서.** `lib/entitlements.ts`의 단일 함수가 `plan`을 보고 기능 접근을 판정한다. UI에서 버튼을 숨기는 것은 보조 수단이지 차단 수단이 아니다.

## 데이터 흐름

```
[업로드]
CSV 파일 (Client)
  → POST /api/statements
  → services/csv: 인코딩 감지 → 파싱
  → services/anthropic: 헤더 매핑 (Haiku, 헤더+3행만 전송)
  → statements + transactions INSERT (RLS 적용)
  → statementId 반환

[분석]
POST /api/analyze { statementId }
  → transactions SELECT
  → 고유 가맹점명 추출 (중복제거)
  → services/anthropic: 배치 분류 (Haiku) → transactions.category UPDATE
  → [Pro만] services/anthropic: 인사이트 생성 (Sonnet) → analyses INSERT
  → [Pro만] lib/anomaly: 중복/이상 탐지 (코드 로직 + Sonnet 설명) → analyses INSERT

[조회]
/dashboard (Server Component)
  → Supabase SELECT (statements, transactions 집계, analyses)
  → 차트/타일 렌더
```

## 상태 관리
- 서버 상태: Server Components + Supabase 직접 조회. 전역 클라이언트 캐시 라이브러리를 쓰지 않는다.
- 클라이언트 상태: `useState`만. 업로드 진행률, 분석 폴링, 테마 토글이 전부다.
- 테마: `<html data-theme>` 속성 + localStorage. 초기 플래시 방지용 인라인 스크립트를 `layout.tsx`에 둔다.

## 데이터 모델

```
profiles          id (= auth.users.id), plan ('free'|'pro'), polar_customer_id, created_at
statements        id, user_id, filename, status, error, period_start, period_end, column_mapping (jsonb), created_at
transactions      id, statement_id, user_id, txn_date, merchant, amount, category, created_at
analyses          id, statement_id, user_id, kind ('insight'|'anomaly'), payload (jsonb), created_at
```

규칙:
- `statements`, `transactions`, `analyses` 전부 `user_id` 기준 RLS 활성화. 정책은 `auth.uid() = user_id`.
- `transactions`, `analyses`는 `statement_id`에 `ON DELETE CASCADE`. 명세서 삭제 = 하위 데이터 전부 삭제.
- `profiles`는 `auth.users` INSERT 트리거로 자동 생성, 기본 `plan = 'free'`.
- Polar 웹훅만 service role로 `profiles.plan`을 갱신한다. 그 외 서버 경로는 사용자 세션으로만 DB에 접근한다.
- 금액은 `numeric`. 부동소수점을 쓰지 않는다.
- `statements.status`는 분석 진행 단계를 담는다. 허용값과 전이 규칙은 `docs/USER_FLOWS.md` 3절이 정본이다. 화면은 이 값을 읽어 진행·실패·완료를 표시하므로, 상태를 메모리나 클라이언트에만 두지 마라.
- `statements.error`는 사용자가 읽을 한국어 문장이다. 스택 트레이스를 넣지 않는다.

## Mock 경계 (키 없이 개발하기)

외부 키가 없어도 전 구간이 동작해야 한다. `services/`의 각 모듈은 **같은 인터페이스를 구현한 real/fake 두 벌**을 두고, 진입점에서 환경변수 유무로 고른다. 호출하는 쪽은 어느 쪽인지 알지 못한다.

| 서비스 | 전환 조건 | fake 동작 |
|---|---|---|
| `services/anthropic` | `ANTHROPIC_API_KEY` 없음 | 고정 fixture 응답 반환 (헤더 매핑, 분류, 인사이트 각각) |
| `services/polar` | `POLAR_ACCESS_TOKEN` 없음 | 체크아웃이 외부로 나가지 않고 `profiles.plan`을 즉시 `'pro'`로 전환 |
| Supabase | — (fake 없음) | 로컬 스택 `npx supabase start`. 계정 불필요, 고정 로컬 키 사용 |

Supabase만 fake를 두지 않는다. 이유: RLS 정책의 정확성이 CRITICAL 규칙인데, 인메모리 fake는 RLS를 한 번도 실행하지 않아 배포 시점에야 결함이 드러난다. 로컬 Postgres는 Docker Desktop만 있으면 외부 계정 없이 뜬다.

**개발용 로그인 문**: 로컬 Supabase는 Google provider에 실제 client ID를 요구하므로, 개발 중에는 비밀번호 로그인으로 세션을 만든다. 이 경로는 `NODE_ENV !== 'production'` **그리고** `ENABLE_DEV_LOGIN === 'true'` 두 조건을 모두 만족할 때만 존재한다. 프로덕션 빌드에서 이 문이 열려 있으면 빌드를 실패시킨다.

## 보안 경계

RLS만으로 끝나지 않는 지점들이다. 각 항목은 어긴 결과가 무엇인지까지 적는다.

| 경계 | 규칙 | 어기면 |
|---|---|---|
| `profiles` 쓰기 | 사용자 세션은 SELECT만. 쓰기는 가입 트리거와 Polar 웹훅뿐 | 브라우저에서 `plan='pro'`로 결제 우회 |
| RLS 정책 | INSERT/UPDATE에 `with check` 필수 | 남의 `user_id`로 행 삽입 |
| `security definer` | `set search_path = ''` + 스키마 한정 | 정의자 권한으로 가짜 테이블 실행 |
| service role | Polar 웹훅 한 곳. `admin.ts`를 다른 곳에서 import 금지 | RLS 우회 경로 확산 |
| 웹훅 사용자 판정 | 서버가 심은 `metadata.userId`만 신뢰. 이메일 매칭 금지 | 남의 계정을 Pro로 만들거나 남의 구독 해지 |
| 리다이렉트 | `safe-redirect.ts` 단일 함수 | 오픈 리다이렉트 |
| 개발용 우회로 | dev 로그인·mock 결제는 `NODE_ENV` + 플래그 이중 게이트, 프로덕션 빌드 실패로 강제 | 프리뷰 URL에서 무료 Pro |
| 프롬프트 입력 | CSV 유래 문자열은 구분된 블록. 출력은 스키마·열거형 검증 | 분류·인사이트가 파일 내용에 조종됨 |
| 로그 | 에러 코드와 식별자만. 거래 내역 금지 | 처리방침 밖 저장소에 금융 PII가 남고 삭제 요청으로 못 지움 |
| 비용 | 사용자당 24시간 업로드 20건 상한 | 한 계정이 LLM 비용을 무제한 소모 |

비용 상한은 요금제 제한이 아니라 **남용 방어**다. PRD는 업로드 횟수를 제한하지 않으며, 명세서가 월 1회 발행이므로 정상 사용자는 이 상한에 닿지 않는다.
