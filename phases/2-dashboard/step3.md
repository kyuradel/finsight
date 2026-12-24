# Step 3: category-edit

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — **가설 H5, 시나리오 S8·S9를 읽어라. 이 step의 존재 이유다.**
- `/docs/ADR.md` — 특히 ADR-006(가맹점 단위 분류), ADR-008
- `/docs/UI_GUIDE.md` — 카테고리 고정 슬롯 표
- `/src/types/category.ts` — `CATEGORIES` 8개
- `/src/lib/merchants.ts` — 가맹점명 정규화 규칙
- `/src/app/api/analyze/route.ts`
- `/src/components/TransactionList.tsx`, `/src/components/charts/` 전체
- `/src/app/(app)/dashboard/page.tsx`
- `/src/types/db.ts`, `/supabase/migrations/`

이 Phase의 앞선 step들에서 대시보드, 인사이트, 이상 거래 탐지가 완성되었다. 모든 카테고리는 LLM이 정한 값이고, **사용자가 고칠 방법이 없다.**

LLM 분류는 반드시 틀린다. 틀렸을 때 고칠 수 없으면 사용자는 숫자 전체를 믿지 않게 된다(H5). 이 step이 그 경로를 만든다.

## 작업

### 1. 카테고리 수정 라우트

`src/app/api/transactions/category/route.ts` — `PATCH`:

```ts
// 요청 본문
{
  statementId: string;
  category: Category;        // CATEGORIES 안의 값이어야 한다
  scope: 'transaction' | 'merchant';
  transactionId: string;     // scope가 무엇이든 기준이 되는 거래
}
```

처리:
1. 세션 확인. 없으면 401.
2. `category`가 `CATEGORIES`에 없으면 400. 자유 문자열을 받지 마라.
3. `scope === 'transaction'` → 해당 거래 1건만 갱신.
4. `scope === 'merchant'` → 같은 명세서 안에서 **정규화된 가맹점명이 같은 모든 거래**를 갱신. 정규화는 `src/lib/merchants.ts`의 규칙을 그대로 쓴다. 새로 구현하지 마라 — 두 벌이 되면 분류와 수정이 서로 다른 집합을 보게 된다.
5. 응답: `{ updated: number }`.

RLS가 소유권을 보장하므로 별도 소유자 검사를 중복으로 넣지 마라.

**다른 명세서의 같은 가맹점까지 번지게 하지 마라.** 이유: 사용자는 지금 보고 있는 명세서를 고치는 중이고, 보이지 않는 과거 데이터가 함께 바뀌면 숫자가 설명 없이 변한다.

### 2. 수정 UI

`src/components/CategoryPicker.tsx` + `TransactionList` 연동:

- 거래 목록의 카테고리 칩을 누르면 8개 카테고리 선택이 열린다. 각 항목에 UI_GUIDE의 고정 슬롯 색 마크를 함께 보여준다.
- 카테고리를 고르면 **같은 가맹점 전체에 적용할지 묻는다.** 예: `스타벅스 거래 12건에 모두 적용할까요?` / `이 거래만`
  - 해당 가맹점의 거래가 1건뿐이면 묻지 않고 바로 적용한다. 선택지가 하나인 질문을 하지 마라.
  - 기본 선택은 **가맹점 전체**다. ADR-006과 같은 논리 — 사용자가 고치려는 것은 보통 "이 가게의 분류"이지 "이 한 건"이 아니다.
- 적용 후 집계·차트·표가 즉시 반영되어야 한다. Server Component를 다시 그리게 하라(`router.refresh()` 또는 서버 액션 + `revalidatePath`). 클라이언트에서 집계를 따로 계산해 덧그리지 마라 — 서버 집계와 어긋난다.
- 수정 중 실패하면 원래 카테고리로 되돌리고 한 줄로 알린다.

### 3. 수정 반영 재분석

카테고리를 고치면 집계와 차트는 즉시 바뀌지만 **인사이트와 이상 거래는 예전 분류를 기준으로 만들어진 상태**다.

- 자동으로 재생성하지 마라. 수정 한 번에 Sonnet 호출이 한 번씩 붙으면 비용이 사용자 조작 횟수에 비례한다.
- 대신 수정이 한 번이라도 일어나면 인사이트 영역에 **"분류를 수정했습니다. 다시 분석하면 반영됩니다"** 안내와 재분석 버튼을 띄운다.
- 재분석은 기존 `POST /api/analyze`를 그대로 호출한다. 이미 멱등이고 `analyses` 행을 갱신한다.
- Free 사용자에게는 이 안내를 띄우지 않는다. 인사이트 자체가 없다.

수정 여부 추적은 새 컬럼을 만들지 말고 **`analyses.created_at`과 수정된 거래의 `updated_at` 비교**로 판정한다. `transactions`에 `updated_at` 컬럼이 없으면 이 step에서 추가하고 갱신 시 채운다.

### 4. 미분류 처리

`categorize_failed`로 카테고리가 비어 있는 거래도 같은 UI로 수동 분류할 수 있어야 한다. 미분류 거래는 목록 상단에 모아 보여주고 건수를 표기한다.

이게 분류 LLM이 완전히 실패했을 때의 탈출구다. 재시도만이 유일한 길이 되지 않게 하라.

### 5. 테스트

- 라우트 테스트 — 비로그인 401, `CATEGORIES` 밖의 값 400, `scope='merchant'`일 때 같은 가맹점 N건이 모두 갱신되고 **다른 명세서의 같은 가맹점은 갱신되지 않는지**, 공백만 다른 가맹점명이 같은 집합으로 묶이는지.
- `CategoryPicker` 테스트 — 해당 가맹점 거래가 1건이면 범위 질문이 뜨지 않는지, 2건 이상이면 기본 선택이 가맹점 전체인지.
- 대시보드 통합 — 수정 후 카테고리별 집계 합계가 달라지는지.
- 재분석 안내 — 수정 후 Pro 사용자에게 안내가 뜨고 Free에게는 뜨지 않는지.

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
# fixture 업로드 → 분석 → /dashboard
# 1) 같은 가맹점이 여러 건인 거래의 카테고리 변경 → 범위 질문 → 전체 적용 → 차트 즉시 반영
# 2) 1건뿐인 가맹점 변경 → 질문 없이 바로 적용
# 3) plan='pro'에서 수정 후 인사이트 영역에 재분석 안내가 뜨는지
# 4) 라이트/다크 양쪽에서 카테고리 선택 UI가 읽히는지
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 가맹점명 정규화가 `src/lib/merchants.ts`를 재사용하는가?
   - 수정 범위가 현재 명세서로 제한되는가?
   - 카테고리가 `CATEGORIES` 8개로 강제되는가?
   - 인사이트가 수정마다 자동 재생성되지 않는가?
   - UI_GUIDE의 카테고리 슬롯 색을 쓰는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/2-dashboard/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 가맹점명 정규화를 새로 구현하지 마라. 이유: `src/lib/merchants.ts`에 이미 있고, 두 벌이 되면 분류가 묶은 집합과 수정이 묶는 집합이 달라진다.
- 수정이 다른 명세서까지 번지게 하지 마라. 이유: 보이지 않는 과거 데이터가 설명 없이 바뀐다.
- 카테고리를 자유 문자열로 받지 마라. 이유: UI_GUIDE의 색상 슬롯 매핑이 문자열 일치에 의존한다.
- 수정할 때마다 인사이트를 자동 재생성하지 마라. 이유: Sonnet 호출이 사용자 조작 횟수에 비례해 비용이 통제되지 않는다.
- 클라이언트에서 집계를 따로 계산해 덧그리지 마라. 이유: 서버 집계와 어긋나 같은 화면에 두 개의 진실이 생긴다.
- 사용자 수정 내역을 LLM 학습이나 프롬프트에 되먹이지 마라. 이유: 범위 밖이고, 개인정보처리방침에 적힌 전송 범위를 넘는다.
- 거래가 1건뿐인데 범위를 묻지 마라. 이유: 선택지가 하나인 질문이다.
- 기존 테스트를 깨뜨리지 마라.
