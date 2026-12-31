# Step 1: insights

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md` — 핵심 기능 3번, 요금제 표
- `/docs/ARCHITECTURE.md` — "패턴"의 권한 체크 규칙, "데이터 흐름"의 [분석] 갈래, "데이터 모델"의 `analyses`
- `/docs/ADR.md` — 특히 ADR-004, ADR-008, ADR-011
- `/docs/UI_GUIDE.md`
- `/src/services/anthropic/` 전체
- `/src/app/api/analyze/route.ts`
- `/src/app/(app)/dashboard/page.tsx` 및 `/src/components/` 의 대시보드 컴포넌트들
- `/src/types/db.ts`, `/src/types/category.ts`

이전 step에서 분류 결과를 보여주는 대시보드가 완성되었다. 이 step은 **Pro 전용 자연어 인사이트**를 추가하고, 이 프로젝트에서 처음으로 **요금제 권한 체크**를 도입한다.

## 작업

### 1. 권한 체크 모듈 (TDD — 구현보다 먼저)

`src/lib/entitlements.ts` — 요금제 판정의 단일 진실 공급원이다.

```ts
import type { Database } from '@/types/db'; // 실제 타입 경로에 맞춰라

export type Plan = 'free' | 'pro';
export type Feature = 'insights' | 'anomaly' | 'fullHistory';

export function can(plan: Plan, feature: Feature): boolean
// 'free'  → 세 기능 모두 false
// 'pro'   → 세 기능 모두 true
```

`src/lib/entitlements.test.ts`를 먼저 작성하라. 케이스: 각 plan × 각 feature, 그리고 알 수 없는 plan 문자열이 들어왔을 때 **false로 닫히는지**(fail closed). 이유: `plan` 컬럼이 오염되었을 때 유료 기능이 열리는 쪽으로 틀리면 안 된다.

**권한 판정을 이 모듈 밖에서 다시 구현하지 마라.** 라우트와 서버 컴포넌트는 `can()`만 호출한다.

### 2. 인사이트 생성

`AnthropicService`에 메서드를 추가한다:

```ts
generateInsights(input: {
  byCategory: { category: Category; total: string; count: number }[];
  totalAmount: string;
  transactionCount: number;
  periodStart: string;
  periodEnd: string;
  topMerchants: { merchant: string; total: string; count: number }[]; // 상위 20개
}): Promise<string[]>
// 한국어 문장 3~5개. 각 문장은 한 줄로 읽히는 길이.
```

- `real.ts` — `claude-opus-5`. 분석당 1회만 호출되므로 품질을 산다 (ADR-004). 모델 ID에 날짜 접미사를 붙이지 마라.
  - **입력에 개별 거래 전체를 넣지 마라.** 집계와 상위 가맹점 20개까지만 보낸다. 이유: 토큰 비용과 개인정보 노출 범위를 둘 다 제한한다.
  - 출력은 도구 사용/JSON 강제로 문자열 배열을 받는다. 자유 텍스트를 줄바꿈으로 쪼개지 마라.
  - 3개 미만이거나 5개를 넘으면 앞에서 잘라 3~5개로 맞춘다.
  - 프롬프트에 금액을 지어내지 말고 주어진 수치만 쓰라는 제약을 명시한다. 그리고 반환된 문장에 입력에 없는 금액이 등장하는지 검사할 수는 없으므로, **대신 프롬프트에서 금액 언급 시 반드시 입력값을 그대로 쓰도록 지시한다.**
- `fake.ts` — 네트워크 없이 집계로부터 템플릿 문장 3개를 조립해 반환한다(최다 지출 카테고리, 총액, 최다 이용 가맹점). 숫자는 입력에서 가져온다.

### 3. 분석 라우트 확장

`src/app/api/analyze/route.ts`:

1. 분류(기존 로직)는 요금제와 무관하게 수행한다.
2. `profiles.plan`을 조회하고 `can(plan, 'insights')`가 true일 때만 `generateInsights`를 호출한다.
3. 결과를 `analyses`에 `kind = 'insight'`, `payload = { lines: string[] }`로 INSERT 한다.
4. 같은 `statementId`에 이미 `kind = 'insight'` 행이 있으면 **새로 만들지 말고 갱신한다.** 호출할 때마다 행이 쌓이면 안 된다.
5. Free 사용자면 인사이트 단계를 건너뛴다. 403을 반환하지 말고, 분류 결과만 정상 응답한다 — 분류는 Free 기능이다.

**UI에서 버튼을 숨기는 것으로 차단을 대신하지 마라.** 라우트에서 `can()`으로 막는 것이 차단이고, UI는 안내일 뿐이다 (CLAUDE.md CRITICAL 규칙).

### 4. 대시보드 표시

`src/components/InsightList.tsx` + 대시보드에 배치:

- Pro: `analyses`의 `kind='insight'` 행에서 문장들을 읽어 목록으로 보여준다. 번호나 불릿 하나, 장식 금지.
- Free: 같은 자리에 **잠긴 상태**를 보여준다 — 무엇을 제공하는지 한 줄 설명 + 업그레이드 링크(`/settings`). 가짜 인사이트를 흐리게 깔아두지 마라. 이유: 생성하지도 않은 문장을 블러로 보여주는 것은 사용자를 속이는 것이고, LLM 비용도 그대로 발생시킨다.
- 인사이트가 아직 없으면(분석 미실행) 빈 상태 한 줄.
- UI_GUIDE 규격을 따른다. "Powered by AI" 배지를 붙이지 마라.

### 5. 테스트

- `src/lib/entitlements.test.ts` — 위 명세대로 (TDD).
- `src/services/anthropic/real.test.ts` 보강 — SDK 목으로: 전송 페이로드에 개별 거래가 들어있지 않고 상위 가맹점이 20개로 잘리는지, 6개 문장이 오면 5개로 잘리는지, 2개가 오면 어떻게 처리되는지.
- `src/services/anthropic/fake.test.ts` 보강 — 문장 3개를 반환하고 숫자가 입력과 일치하는지.
- 라우트 테스트 — Free plan일 때 `generateInsights`가 호출되지 않고 분류 응답은 정상인지, Pro일 때 호출되고 `analyses`에 1행만 유지되는지(두 번 호출 후에도 1행).
- `src/components/InsightList.test.tsx` — Free일 때 문장이 렌더되지 않고 업그레이드 안내가 렌더되는지.

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
npm run test:integration
```

추가 수동 확인 (`ANTHROPIC_API_KEY` 없이):

```bash
ENABLE_DEV_LOGIN=true npm run dev
# 1) 기본 plan='free' 상태로 분석 → 대시보드에 잠긴 인사이트 영역
# 2) 로컬 DB에서 profiles.plan을 'pro'로 바꾼 뒤 재분석 → 문장 3개 표시
# 3) 재분석을 2회 더 실행 → analyses의 insight 행이 1개로 유지되는지 확인
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 권한 판정이 `src/lib/entitlements.ts` 한 곳에서만 일어나는가?
   - 서버에서 차단하는가? (UI 숨김만으로 끝내지 않았는가)
   - 알 수 없는 plan에 대해 false로 닫히는가?
   - 모델명이 상수로 분리되었는가? Opus 5가 인사이트·탐지 설명에만 쓰이는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/2-dashboard/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 개별 거래 전체를 인사이트 프롬프트에 넣지 마라. 이유: 토큰 비용이 거래 건수에 비례하게 되고, 가맹점 수준 개인정보가 통째로 외부로 나간다.
- Free 사용자에게 가짜/블러 인사이트를 보여주지 마라. 이유: 없는 결과를 있는 것처럼 보여주는 것이고, 블러를 위해 실제 생성하면 비용만 나간다.
- Free 사용자의 분석 요청을 403으로 막지 마라. 이유: 분류·요약은 Free 기능이다 (PRD 요금제 표).
- 호출할 때마다 `analyses` 행을 추가하지 마라. 이유: 대시보드가 어느 행을 보여줄지 모호해지고 데이터가 무한히 쌓인다.
- 이상 거래 탐지를 구현하지 마라. 이유: 다음 step의 작업이다.
- 결제 연동을 건드리지 마라. 이유: `3-billing-deploy/step0`의 작업이다. 이 step에서는 `plan`을 DB에서 직접 바꿔 테스트한다.
- "Powered by AI" 류의 배지를 붙이지 마라. 이유: UI_GUIDE 안티패턴.
- 기존 테스트를 깨뜨리지 마라.
