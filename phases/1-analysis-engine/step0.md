# Step 0: csv-parsing

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md` — 핵심 기능 1번
- `/docs/ARCHITECTURE.md` — "패턴", "데이터 흐름"의 [업로드] 갈래
- `/docs/ADR.md` — 특히 ADR-005
- `/src/lib/format.ts`, `/src/lib/format.test.ts` — 금액을 문자열로 다루는 방식
- `/src/types/db.ts`
- `/package.json`, `/vitest.config.ts`

앞선 Phase에서 Next.js + 테마 + Supabase 스키마(RLS) + Google OAuth 인증이 완성되어 있다. 이 step은 **순수 함수 레이어만** 다룬다 — DB도, LLM도, 라우트도 건드리지 않는다.

## 작업

`src/services/csv/` 아래에 CSV 해석 모듈을 만든다. 전부 순수 함수이고 외부 I/O가 없어야 한다.

### 1. 합성 fixture 3종

`src/services/csv/__fixtures__/` 에 국내 카드사 명세서를 모사한 CSV 3개를 만든다. 실제 명세서 파일은 없으므로 합성 데이터로 간다. 셋은 서로 다음이 달라야 한다:

| fixture | 인코딩 | 특징 |
|---|---|---|
| `issuer-a.csv` | UTF-8 (BOM 있음) | 표준적인 형태. 헤더가 1행. 컬럼명 `이용일자, 가맹점명, 이용금액` |
| `issuer-b.csv` | EUC-KR | **헤더 앞에 안내문 3행**이 붙어 있음. 컬럼명 `거래일, 가맹점, 승인금액, 할부개월` |
| `issuer-c.csv` | UTF-8 (BOM 없음) | 날짜가 `2026.01.05` 형식, 금액에 콤마와 `원`, **취소 거래가 괄호 음수** `(12,000)`. 컬럼명 `승인일시, 이용하신곳, 금액(원), 구분` |

각 fixture는 10~15행 정도면 충분하다. 가맹점명에 콤마가 들어간 따옴표 필드를 최소 1건, 금액 0원 거래 1건을 포함시켜라.

EUC-KR fixture는 실제로 EUC-KR로 인코딩된 바이트여야 한다. UTF-8로 저장해놓고 EUC-KR이라고 이름만 붙이지 마라 — 그러면 디코딩 테스트가 아무것도 검증하지 않는다.

### 2. 인코딩 디코딩

`iconv-lite` 설치 후 `src/services/csv/decode.ts`:

```ts
export function decodeCsv(buffer: Buffer): string
// UTF-8 BOM이 있으면 제거하고 UTF-8로 디코딩한다.
// BOM이 없으면 UTF-8 엄격 디코딩을 시도하고, 실패하면 CP949(EUC-KR 상위호환)로 디코딩한다.
// 둘 다 실패하면 throw 한다.
```

CP949를 먼저 시도하지 마라. 이유: CP949는 거의 모든 바이트열을 에러 없이 받아들이므로, 먼저 시도하면 UTF-8 파일이 깨진 한글로 조용히 디코딩된다.

### 3. 표 파싱

`papaparse` 설치 후 `src/services/csv/parse.ts`:

```ts
export type RawTable = { headers: string[]; rows: string[][] };

export const MAX_ROWS = 2000;  // PRD "처리 한계". 상한을 올리려면 ADR-015를 함께 재검토한다

export function parseCsv(text: string): RawTable
// 1. 전체를 행 배열로 파싱한다 (따옴표 안의 콤마를 올바로 처리해야 한다).
// 2. 헤더 행을 자동 탐색한다: 비어있지 않은 셀이 2개 이상이고, 이후 행들과 열 개수가 일치하는 첫 행.
//    그 앞의 안내문 행들은 버린다.
// 3. 헤더보다 열이 적은 꼬리 행(합계, 안내문)은 버린다.
// 데이터 행이 MAX_ROWS를 넘으면 throw 한다. 이유: 5MB CSV는 수만 행이 될 수 있고,
//   전부 메모리에 올린 뒤 DB에 벌크 INSERT 하면 함수 시간 제한과 메모리를 둘 다 넘긴다.
//   상한을 두지 않으면 거부 시점이 '파싱 중 크래시'가 된다.
// 열이 하나도 식별되지 않으면 throw 한다.
```

### 4. 값 정규화

`src/services/csv/normalize.ts`:

```ts
export function normalizeAmount(raw: string): string
// 콤마, 공백, '원', 통화기호를 제거한다.
// 괄호로 감싼 값은 음수로 변환한다: "(12,000)" → "-12000"
// 선행 '-' 는 보존한다. 빈 값이나 숫자가 없으면 throw 한다.
// 결과는 숫자 문자열이다. Number로 변환해서 반환하지 마라.

export function normalizeDate(raw: string): string
// "2026-01-05", "2026.01.05", "2026/01/05", "20260105", "2026-01-05 13:22:10" 를 모두
// "2026-01-05"로 변환한다. 2자리 연도나 월/일만 있는 값은 throw 한다.
```

`normalizeAmount`가 숫자를 반환하지 않는 이유: 금액은 DB `numeric`으로 들어가고 `formatKRW`도 문자열을 받는다. 중간에 `number`로 바뀌면 큰 금액에서 정밀도가 깨진다.

### 5. 테스트 (TDD — 구현보다 먼저)

`decode.test.ts`, `parse.test.ts`, `normalize.test.ts`를 먼저 작성하고 실패를 확인한 뒤 구현하라. 최소한 아래를 덮어야 한다:

- 세 fixture 각각이 디코딩 → 파싱까지 통과하고, 기대한 헤더 배열과 행 수가 나온다.
- `issuer-b.csv`의 안내문 3행이 제거된다.
- `issuer-c.csv`의 괄호 음수가 `-`로 바뀐다.
- 따옴표 안 콤마가 들어간 가맹점명이 한 셀로 유지된다.
- 금액 `0`이 `"0"`으로 살아남는다(falsy 처리로 버려지지 않는다).
- UTF-8 파일이 CP949로 잘못 디코딩되지 않는다.
- 잘못된 입력(빈 파일, 헤더 없음, 날짜 `26-1-5`)이 throw 한다.
- `MAX_ROWS + 1`행짜리 입력이 throw 한다.
- **헤더에 같은 이름이 두 번 나오거나 빈 헤더 셀이 있어도** 파싱이 깨지지 않고 열 개수가 유지된다. `RawTable.headers`는 원본 표기를 그대로 담는다 — 중복을 임의로 이름 바꿔 구분하지 마라(다음 step이 인덱스로 참조한다).

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
```

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - 파일이 `src/services/csv/` 안에만 추가되었는가?
   - 모든 함수가 순수 함수인가? (DB·네트워크·파일시스템 접근 없음)
   - 금액이 문자열로 유지되는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
3. 결과에 따라 `phases/1-analysis-engine/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- LLM을 호출하지 마라. 이유: 헤더 매핑은 다음 step의 작업이다. 이 step에서는 컬럼의 **의미**를 추측하지 않고 표를 그대로 돌려준다.
- DB에 쓰지 마라. 이유: 저장은 다음 step의 라우트 핸들러가 담당한다.
- API 라우트나 업로드 화면을 만들지 마라. 이유: 다음 step의 작업이다.
- 카드사 이름으로 분기하는 어댑터를 만들지 마라. 이유: ADR-005에 따라 포맷 차이는 LLM 헤더 매핑이 흡수한다. 여기서 분기를 만들면 그 결정이 무효화된다.
- 금액을 `number`로 변환하지 마라. 이유: 정밀도가 깨지고 DB `numeric` 왕복과 어긋난다.
- fixture를 "실제 카드사 양식"이라고 주석에 적지 마라. 합성 데이터임을 명시하라.
- 기존 테스트를 깨뜨리지 마라.
