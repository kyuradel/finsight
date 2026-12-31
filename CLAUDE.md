# 프로젝트: FinSight

카드 명세서 CSV를 LLM으로 분석해 지출을 분류·요약하는 한국 개인 사용자용 SaaS.
기획은 `docs/PRD.md`, 사용자 여정은 `docs/USER_FLOWS.md`, 아키텍처는 `docs/ARCHITECTURE.md`, 기술 결정은 `docs/ADR.md`, UI 규격은 `docs/UI_GUIDE.md`.

## 기술 스택
- Next.js 15 (App Router)
- TypeScript strict mode
- Tailwind CSS
- Supabase (Auth + Postgres + RLS)
- Polar (구독 결제)
- Claude API — 분류/매핑은 Haiku 4.5(`claude-haiku-4-5`), 인사이트는 Opus 5(`claude-opus-5`). 모델 ID에 날짜 접미사를 붙이지 않는다.
- Vitest (테스트), Vercel (배포)

## 아키텍처 규칙
- CRITICAL: 외부 API(Anthropic, Polar, Supabase) 호출은 `src/services/` 또는 `app/api/` 라우트 핸들러에서만 한다. 클라이언트 컴포넌트에서 직접 호출하지 않는다.
- CRITICAL: 사용자 데이터 테이블(`statements`, `transactions`, `analyses`, `merchant_rules`, `upload_events`)은 반드시 RLS를 켠다. service role 키로 RLS를 우회하는 경로를 새로 만들지 않는다 — 유일한 예외는 Polar 웹훅이다.
- CRITICAL: 요금제 권한 체크는 서버에서 한다. UI에서 버튼을 숨기는 것은 차단 수단이 아니다.
- CRITICAL: `profiles` 테이블에 사용자용 INSERT/UPDATE/DELETE RLS 정책을 만들지 않는다. `plan`을 쓰는 경로는 가입 트리거(`security definer`)와 Polar 웹훅(service role) 둘뿐이다. 사용자에게 UPDATE를 열어주면 결제 없이 Pro가 된다.
- CRITICAL: 거래 내역·가맹점명·금액·파일 내용을 서버 로그에 기록하지 않는다. 로그에는 에러 코드와 식별자만 남긴다.
- 모든 `security definer` 함수에 `set search_path = ''`를 지정하고 테이블을 스키마로 한정한다.
- RLS INSERT/UPDATE 정책에는 반드시 `with check`를 건다. `using`만으로는 삽입이 제한되지 않는다.
- 내부 경로 리다이렉트는 `src/lib/safe-redirect.ts`의 단일 함수로만 검증한다.
- CSV에서 읽은 값(가맹점명 등)은 신뢰할 수 없는 입력이다. 프롬프트에서 구분된 블록에 넣고, 모델 출력은 항상 스키마·열거형으로 검증한다.
- `ANTHROPIC_API_KEY`, `POLAR_ACCESS_TOKEN` 등 서버 전용 환경변수에 `NEXT_PUBLIC_` 접두사를 붙이지 않는다.
- 금액은 `numeric`/문자열로 다룬다. 부동소수점 연산으로 금액을 계산하지 않는다.
- CRITICAL: 개발용 로그인(`ENABLE_DEV_LOGIN`)과 fake 서비스는 프로덕션에서 절대 활성화되지 않아야 한다. 프로덕션 빌드에서 키 누락이나 dev 로그인 활성화는 빌드 실패로 처리한다.
- 로그인은 Google OAuth만. 프로덕션에 다른 로그인 수단을 추가하지 않는다.
- 컴포넌트는 `components/`, 타입은 `types/`, 유틸은 `lib/`, 외부 API 래퍼는 `services/`에 둔다.

## 개발 프로세스
- CRITICAL: 새 기능 구현 시 반드시 테스트를 먼저 작성하고, 테스트가 통과하는 구현을 작성할 것 (TDD)
- LLM 호출은 테스트에서 전부 목(mock)한다. 실제 API를 때리는 테스트를 작성하지 않는다.
- 화면을 만들기 전에 `docs/USER_FLOWS.md`에서 그 화면이 등장하는 시나리오와 실패 경로를 확인한다. 어떤 시나리오에도 등장하지 않는 화면은 만들지 않는다.
- 차트를 만들거나 차트 색을 고르기 전에 `docs/UI_GUIDE.md`의 색상·차트 규칙을 먼저 읽는다. 팔레트 값과 슬롯 순서는 검증을 통과한 값이므로 변경하지 않는다.
- 커밋 메시지는 conventional commits 형식을 따를 것 (feat:, fix:, docs:, refactor:)

## 명령어
npm run dev      # 개발 서버
npm run build    # 프로덕션 빌드
npm run lint     # ESLint
npm run test     # 테스트
