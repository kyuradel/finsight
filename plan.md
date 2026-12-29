# FinSight 구현 계획

4개 phase, **16개 step**. 각 step은 독립된 Claude 세션에서 실행되며, 지시의 정본은 `phases/{phase}/step{N}.md`다. 이 문서는 그 위를 덮는 지도이지 정본이 아니다 — 내용이 어긋나면 step 파일이 맞다.

설계 근거는 `docs/`에 있다: 기획 `PRD.md`, 사용자 여정과 가설 `USER_FLOWS.md`, 구조 `ARCHITECTURE.md`, 기술 결정 `ADR.md`, UI 규격 `UI_GUIDE.md`.

---

## 현재 상태

| Phase | Step | 상태 |
|---|---|---|
| 0-foundation | 0 `project-setup` | ✅ 완료 |
| 0-foundation | 1 `db-schema` | ✅ 완료 |
| 0-foundation | 2 `auth-flow` | ✅ 완료 |
| 1-analysis-engine | 0~3 | 대기 |
| 2-dashboard | 0~3 | 대기 |
| 3-billing-deploy | 0~4 | 대기 |

작업 브랜치는 `feat-0-foundation`. Phase 0은 세 step이 모두 커밋되어 있다.

step 2는 실행기가 중단된 뒤 별도 세션에서 AC 4개(`lint`/`build`/`test` 57개/`test:integration` 14개)와
프로덕션 빌드 가드 실패까지 검증한 뒤 `completed`로 기록했다. 그래서 `step2-output.json`만 없다 —
실행기가 만드는 파일이기 때문이고, 없어도 재실행에 영향을 주지 않는다.

`execute.py 0-foundation`을 다시 돌리면 pending step이 없으므로 곧바로 `_finalize`로 가고,
거기서 `git add -A`가 **작업 트리의 무관한 파일까지 한 덧어리로 커밋한다.**
Phase 1로 넘어가기 전에 `git status`가 깨끗한지 먼저 확인한다.

---

## Phase 0 — foundation

인증까지의 바닥. 외부 키 없이 전부 돈다.

| Step | 산출물 |
|---|---|
| 0 `project-setup` | Next.js 15 + TS strict + Tailwind v4, UI_GUIDE 색상 토큰 전체를 CSS 변수로(다크 2스코프), 플래시 없는 테마 복원, `formatKRW`/`formatCompactKRW`, Vitest(jsdom) |
| 1 `db-schema` | 4테이블 마이그레이션(`numeric` 금액, status `check`, CASCADE, 인덱스), 네 테이블 RLS — `profiles`는 SELECT 전용·쓰기 정책 없음, `search_path` 고정 가입 트리거, RLS 통합 테스트 |
| 2 `auth-flow` | 세션 갱신 미들웨어, Google OAuth 로그인·콜백, `(app)` 레이아웃 인증 가드, `safeInternalPath`, dev 로그인 이중 게이트 + 프로덕션 빌드 실패 |

## Phase 1 — analysis-engine

CSV를 거래로 바꾸고 분류까지. 여기서도 키 없이 fake로 전 구간이 돈다.

| Step | 산출물 |
|---|---|
| 0 `csv-parsing` | 합성 fixture 3종(UTF-8 BOM / EUC-KR / 괄호 음수), 인코딩 디코딩, 헤더 자동 탐색 파싱, 금액·날짜 정규화. 전부 순수 함수 |
| 1 `llm-mapping` | Anthropic 서비스 real/fake 경계 + 공유 재시도 정책, 업로드 라우트(크기·확장자·상한 검사, 상태 전이), 업로드 화면 + 매핑 결과 노출 + 수동 매핑 수정, `DELETE /api/statements/[id]` |
| 2 `categorize` | 카테고리 8종 상수, 가맹점 중복제거, 배치 분류(배치 단위 재시도), 분석 라우트, 멱등성 |
| 3 `analysis-pipeline` | 상태 기계 단일화(`nextAction`), 에러 카탈로그, 상태 조회 라우트, 업로드→분석 자동 연결, 동시 실행 가드, 진행 화면, 에러 경계 |

## Phase 2 — dashboard

보여주는 레이어 + Pro 기능. 요금제 권한 체크가 여기서 처음 들어온다.

| Step | 산출물 |
|---|---|
| 0 `dashboard-ui` | 서버 집계, KPI 타일, 스택 바·가로 막대(라이브러리 없이 SVG), 표 보기, 거래 목록, 빈 상태 3종, 음수/0 합계 처리 |
| 1 `insights` | `entitlements.ts`(fail closed), Sonnet 인사이트 생성, 라우트 게이팅, Free 잠금 표시 |
| 2 `anomaly` | 중복 결제·이상치 탐지(코드가 판정, LLM은 설명만), 중앙값 기준, Pro 게이팅 |
| 3 `category-edit` | 카테고리 수정 라우트(거래 단위 / 가맹점 단위), `CategoryPicker`, 미분류 탈출구, 재분석 버튼 |

## Phase 3 — billing-deploy

결제·삭제·랜딩·배포, 그리고 횡단 점검.

| Step | 산출물 |
|---|---|
| 0 `billing` | Polar real/fake, 체크아웃 + 복귀 지점, 서명 검증 웹훅(멱등, `metadata.userId`만 신뢰), 설정 화면, Free 보관 정책 |
| 1 `data-deletion` | 계정 삭제(`delete_own_account()` — 인자 없음), CASCADE 통합 확인, 설정 UI, 개인정보처리방침 |
| 2 `landing` | 랜딩, `DashboardView` 추출 + `/demo` 샘플 대시보드, 데이터 취급 고지, 요금제 |
| 3 `hardening` | 보안 헤더, 로깅 유틸 + 전 라우트 횡단 교체, 횡단 가드 테스트 4종 |
| 4 `deploy` | 프로덕션 환경변수 가드(누락 = 빌드 실패), Vercel 설정, `docs/DEPLOY.md`, README, 실제 배포 |

`hardening`이 `deploy`보다 앞에 오는 이유: 횡단 점검이라 코드가 전부 있어야 의미가 있지만, **배포 뒤로 밀면 안 된다.** 보안 헤더와 로그 정비가 없는 빌드가 첫 공개로 나가고, 더 나쁘게는 `deploy`가 외부 키 부재로 `blocked`되면 실행기가 즉시 중단해(`execute.py`는 blocked에서 `exit(2)`) 점검이 영원히 실행되지 않는다. 점검 대상은 `step0~2`까지로 이미 전부 갖춰진다 — `deploy`는 라우트를 하나도 만들지 않는다.

---

## 실행

phase 단위로 하나씩 실행하고, 끝나면 결과를 확인한 뒤 다음으로 넘어간다.

```bash
python scripts/execute.py 0-foundation
python scripts/execute.py 1-analysis-engine
python scripts/execute.py 2-dashboard
python scripts/execute.py 3-billing-deploy
```

각 phase는 **직전 phase 브랜치 위에서 이어서 분기한다** — `execute.py`는 `feat-{phase}` 브랜치가 없으면 현재 HEAD에서 만든다. 그래서 다음 phase를 시작하기 전에 (1) 직전 phase 브랜치에 서 있는지, (2) `git status`가 깨끗한지 둘 다 확인한다. 커밋되지 않은 파일을 남겨두면 phase 완료 시 `_finalize`의 `git add -A`가 그것까지 한 덩어리로 커밋한다.

`python3`가 아니라 `python`이다 — 이 머신에서 `python3`는 Microsoft Store 별칭이 잡혀 exit 49로 죽는다.

execute.py가 자동으로 하는 것: `feat-{phase}` 브랜치 생성, 가드레일(CLAUDE.md + `docs/*.md`) 주입, 완료 step의 summary 누적 전달, 실패 시 최대 3회 자가 교정, 코드(`feat`)와 메타데이터(`chore`) 2단계 커밋.

복구:
- `error` → `index.json`에서 해당 step을 `pending`으로 되돌리고 `error_message` 삭제 후 재실행
- `blocked` → `blocked_reason`을 해결한 뒤 같은 방식으로 재실행

### 전제 조건

| 시점 | 필요한 것 |
|---|---|
| `0-foundation/step1`부터 | Docker Desktop 실행 (로컬 Supabase 스택) |
| `3-billing-deploy/step3`까지 | 없음 — 외부 키 없이 fake로 전 구간이 돈다 (ADR-011) |
| `3-billing-deploy/step4` | Supabase 프로젝트, Google OAuth 클라이언트, Anthropic 키, Polar 계정+제품+웹훅 secret, Vercel 연결 |

`step4`(deploy)는 키가 없으면 **`blocked`로 기록하고 중단한다.** 더미 값으로 통과시키지 않는다 — 프로덕션에서 fake가 돌면 가짜 분석 결과를 유료로 파는 상태가 되고, 그게 ADR-011이 인정한 가장 큰 위험이다. 그래서 프로덕션 빌드는 키 누락과 dev 로그인 활성화를 **둘 다 빌드 실패로** 막는다.

---

## MVP 기준 검수에서 덜어낸 것

전 step을 다시 읽고 프로토타입에 과한 부분을 걷어냈다(커밋 `e9075d8`).

| 항목 | 판단 |
|---|---|
| 중복 업로드 409 + 덮어쓰기 플로우 | **삭제.** 근거가 사실과 달랐다 — 대시보드가 명세서 1건씩 집계하므로 두 번 올려도 금액이 부풀지 않는다 |
| 명세서 삭제를 서버 액션 → 라우트로 이전 | **한 번으로.** `1-analysis-engine/step1`에서 바로 라우트를 만든다 |
| 카테고리 수정 추적(`updated_at` 비교) | **삭제.** 마이그레이션+분기로 얻는 것이 안내 문구 노출 여부뿐. 재분석 버튼 상시 노출로 대체 |
| `/demo` | **축소.** `DashboardView` 추출로 화면 조립을 한 곳에, 샘플 데이터 40~60건 → 15~20건 |
| 폴링 `visibilityState` 일시정지 | **삭제.** 2초/2분 상한으로 이미 최대 60요청 |
| 번들 secret grep 스크립트 | **삭제.** `NEXT_PUBLIC_` 소스 레벨 가드가 같은 실수를 이미 잡는다 |

과해 보이지만 남긴 것: 하루 20건 업로드 상한(쿼리 하나로 비용 무제한 소진을 막는다), 동시 실행 조건부 UPDATE + 5분 stale 재시작(SQL 두 줄로 Sonnet 중복 호출을 막는다), `statements.status` 12종(step 1에서 `check` 제약으로 이미 생성됨 — 지금 줄이면 아끼는 것보다 드는 게 크다).

## 열려 있는 결정

- **`/demo` 전체 삭제** — 랜딩의 차트 2개 샘플 렌더만 남기면 `DashboardView` 추출과 샘플 데이터 유지 부담이 사라진다. 다만 `USER_FLOWS.md`의 가설 H3("로그인 전에 결과물을 먼저 보고 싶어한다")를 검증할 수단을 포기하는 제품 결정이다.
- **`insight_failed` 상태 제거** — 인사이트가 실패해도 명세서는 멀쩡히 쓸 수 있어 명세서 레벨 상태로 둘 이유가 약하다. 이미 DB `check` 제약에 들어가 있어 지금 빼려면 마이그레이션을 고쳐야 한다.
