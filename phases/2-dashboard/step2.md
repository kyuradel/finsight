# Step 2: anomaly

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md` — 핵심 기능 4번, 요금제 표
- `/docs/ARCHITECTURE.md` — "데이터 흐름"의 [분석] 갈래, "데이터 모델"의 `analyses`
- `/docs/ADR.md` — 특히 ADR-004, ADR-008
- `/docs/UI_GUIDE.md` — **"증감 시맨틱 색상" 표의 경고색과 "색 단독으로 의미를 전달하지 않는다" 규칙**
- `/src/lib/entitlements.ts`, `/src/lib/entitlements.test.ts`
- `/src/services/anthropic/` 전체
- `/src/app/api/analyze/route.ts`
- `/src/components/InsightList.tsx` — Free 잠금 상태 처리 패턴을 동일하게 따른다
- `/src/types/db.ts`, `/src/types/category.ts`

이전 step에서 권한 체크 모듈과 Pro 전용 인사이트가 들어갔다. 이 step은 같은 패턴으로 **중복 결제·이상 거래 탐지**를 추가한다.

## 작업

### 1. 탐지 로직 (순수 함수, TDD — 구현보다 먼저)

`src/lib/anomaly.ts`. **탐지는 코드가 한다. LLM이 하지 않는다.** 금액 비교를 LLM에 맡기면 결과가 비결정적이 되고 검증할 수 없다.

```ts
export type Txn = { id: string; txn_date: string; merchant: string; amount: string };

export type DuplicateGroup = {
  merchant: string;
  amount: string;
  transactionIds: string[];
  dates: string[];
};

export function findDuplicateCharges(txns: Txn[], windowDays = 3): DuplicateGroup[]
// 같은 가맹점 + 같은 금액이 windowDays 이내에 2건 이상 발생한 묶음을 찾는다.
// 가맹점명은 공백 정규화 후 비교한다(src/lib/merchants.ts의 정규화와 동일한 규칙).
// 금액이 0인 거래는 제외한다.
// 결과는 금액 내림차순.

export type OutlierTxn = { id: string; merchant: string; amount: string; multiple: string };

export function findOutliers(txns: Txn[], threshold = 5): OutlierTxn[]
// 거래 금액의 중앙값 대비 threshold배를 넘는 거래를 찾는다.
// 평균이 아니라 중앙값을 쓴다. 이유: 고액 거래 한 건이 평균을 끌어올려 자기 자신을 정상으로 만든다.
// 거래가 10건 미만이면 빈 배열을 반환한다(표본이 부족하면 탐지하지 않는다).
// **금액이 0 이하인 거래는 탐지 대상과 중앙값 계산에서 모두 제외한다.** 환불·취소 건이 섞이면
//   중앙값이 왜곡되고, 음수 거래가 '이상 지출'로 잡힌다.
// **중앙값이 0이면 빈 배열을 반환한다.** 0으로 나누면 배수가 Infinity가 되어 모든 거래가 이상치가 된다.
// multiple은 "7.2" 같은 배수 문자열.
```

금액 비교는 정수 문자열 기준으로 한다. 중앙값·배수 계산에 부동소수점이 필요하면 그 범위를 `src/lib/money.ts`에 가두고 **금액 자체는 문자열로 유지하라.**

`src/lib/anomaly.test.ts`를 먼저 작성하라. 최소한:
- 같은 가맹점·같은 금액·2일 간격 2건 → 중복으로 잡힘
- 같은 가맹점·같은 금액·10일 간격 → 잡히지 않음
- 가맹점명 공백만 다른 2건 → 중복으로 잡힘
- 금액 0 거래 2건 → 잡히지 않음
- 거래 9건 → `findOutliers`가 빈 배열
- 금액이 전부 0인 거래 20건 → 빈 배열 (중앙값 0, Infinity가 나오지 않음)
- 음수 거래가 섞인 경우 → 음수 거래가 이상치로 잡히지 않고, 중앙값 계산에서도 빠지는지
- 고액 1건이 섞여도 중앙값 기준이라 그 1건이 잡힘(평균 기준이었다면 놓침)

### 2. 설명 문장 생성

탐지 결과에 사람이 읽는 한 줄 설명을 붙인다. `AnthropicService`에 추가:

```ts
describeAnomalies(input: {
  duplicates: DuplicateGroup[];
  outliers: OutlierTxn[];
}): Promise<string[]>
// 각 항목에 대응하는 한국어 설명 한 줄씩. 입력이 비면 빈 배열.
```

- `real.ts` — `claude-opus-5`. **탐지 결과만 보낸다.** 전체 거래를 보내지 마라. 판정은 이미 코드가 끝냈고 이 호출은 설명 문장만 만든다 (ADR-017).
  - 프롬프트에 "주어진 금액·날짜·가맹점명만 사용하고 새로운 수치를 만들지 말 것"을 명시한다.
  - 반환 개수가 입력 항목 수와 다르면 입력 순서 기준으로 맞춘다(모자라면 코드로 조립한 기본 문장으로 채운다).
- `fake.ts` — 템플릿으로 조립한다. 예: `"<가맹점>에서 <금액>이 <N>일 사이에 <M>번 결제되었습니다."`

설명이 비어도 탐지 결과 자체는 표시되어야 한다. LLM 실패가 기능 전체를 막지 않게 하라 — `describeAnomalies`가 throw 하면 기본 문장으로 대체하고 계속 진행한다.

### 3. 분석 라우트 확장

`src/app/api/analyze/route.ts`:

1. `can(plan, 'anomaly')`가 true일 때만 탐지 + 설명을 수행한다.
2. 결과를 `analyses`에 `kind = 'anomaly'`, `payload = { duplicates, outliers, descriptions }`로 저장한다.
3. 인사이트와 동일하게 **같은 `statementId`에 행이 1개만 유지되도록 갱신**한다.
4. Free면 건너뛴다. 403을 반환하지 않는다.

### 4. 대시보드 표시

`src/components/AnomalyPanel.tsx`:

- Pro: 중복 결제 묶음과 이상 거래를 목록으로 보여준다. 각 항목에 설명 한 줄 + 관련 거래의 날짜·가맹점·금액.
- Free: `InsightList`와 동일한 잠금 패턴. 가짜 결과를 흐리게 깔지 마라.
- 탐지 결과가 0건이면 "이상 거래가 발견되지 않았습니다" 한 줄. 빈 카드를 숨기지 마라 — 검사했다는 사실 자체가 정보다.

색 사용 규칙:
- 경고색은 UI_GUIDE의 `#fab219`를 쓴다. 이 색은 **라이트 모드에서 표면 대비 1.79:1** 이라 글자색으로 쓰면 읽히지 않는다. 작은 마크/아이콘에만 쓰고, 텍스트는 잉크 색으로 둔다.
- **색 단독으로 의미를 전달하지 마라.** 경고 표시에는 아이콘과 "중복 결제 의심" 같은 라벨을 함께 붙인다.
- 카테고리 슬롯 색을 경고 표시에 재사용하지 마라.

### 5. 테스트

- `src/lib/anomaly.test.ts` — 위 명세대로 (TDD).
- `src/services/anthropic/real.test.ts` 보강 — SDK 목으로 전송 페이로드에 전체 거래가 없는지, 반환 개수 불일치 시 보정되는지.
- 라우트 테스트 — Free일 때 탐지가 수행되지 않는지, Pro일 때 `analyses`의 anomaly 행이 1개로 유지되는지, `describeAnomalies`가 throw 해도 응답이 200이고 탐지 결과가 들어있는지.
- `src/components/AnomalyPanel.test.tsx` — Free 잠금 렌더, 0건일 때 안내 문구 렌더, 경고 표시에 라벨이 함께 있는지.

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
# fixture에 같은 가맹점·같은 금액 거래를 2일 간격으로 2건 추가한 CSV를 만들어 업로드
# profiles.plan='pro'로 분석 → 중복 결제 1건이 잡히고 설명 한 줄이 붙는다
# 라이트 모드에서 경고 표시가 읽히는지 확인한다
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 탐지가 코드로 구현되었는가? (LLM이 판정하지 않는가)
   - 권한 판정이 `entitlements.ts`를 통하는가? 서버에서 막는가?
   - 금액이 문자열로 유지되는가?
   - 경고색이 텍스트가 아니라 마크에만 쓰였는가? 라벨이 함께 붙었는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/2-dashboard/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 이상 거래 판정을 LLM에 맡기지 마라. 이유: 결과가 비결정적이 되어 테스트할 수 없고, 금액 비교는 코드가 정확하다. LLM은 설명만 쓴다.
- 평균 기준으로 이상치를 판정하지 마라. 이유: 고액 거래 한 건이 평균을 끌어올려 자기 자신을 정상 범위로 만든다.
- 전체 거래를 LLM에 보내지 마라. 이유: 비용과 개인정보 노출 범위.
- 가맹점명 정규화를 여기서 새로 만들지 마라. 이유: `src/lib/merchants.ts`에 이미 있다. 두 벌이 되면 중복 판정과 분류가 어긋난다.
- Free 사용자에게 가짜/블러 탐지 결과를 보여주지 마라. 이유: 이전 step과 동일한 이유.
- 경고색을 본문 텍스트 색으로 쓰지 마라. 이유: 라이트 모드 대비 1.79:1로 읽히지 않는다.
- 결제 연동을 건드리지 마라. 이유: 다음 Phase의 작업이다.
- 기존 테스트를 깨뜨리지 마라.
