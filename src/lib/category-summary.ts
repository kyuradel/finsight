// 대시보드 집계. 금액은 전부 문자열로 들어오고 문자열로 나간다 (src/lib/money.ts).
//
// 환불·취소가 음수로, 0원 거래가 0으로 들어오는 것은 예외가 아니라 정상 데이터다.
// 그래서 여기서 지켜야 할 것이 셋이다.
//   ① 분모는 양수 합계뿐이다 — 음수를 섞으면 비중 합이 100%를 넘는다.
//   ② 분모가 0이면 나누지 않는다 — NaN·Infinity가 막대 폭으로 흘러간다.
//   ③ 음수 합계를 뒤집지 않는다 — 환불 12만원이 지출 12만원으로 보인다.
// 차트는 음수를 길이 0으로 그리고, 실제 값은 표 보기가 보여준다.

import { sumAmounts } from '@/lib/money';
import { CATEGORIES, type Category } from '@/types/category';

export type CategorySummaryRow = {
  category: Category;
  /** 원 단위 정수 문자열. 환불이 더 많으면 음수다. */
  total: string;
  count: number;
  /** 양수 합계 기준 비중(%). 음수·0 카테고리는 0이고, 전체 합은 100을 넘지 않는다. */
  share: number;
};

export type CategorySummary = {
  /** 금액 내림차순. 색은 순위가 아니라 카테고리를 따르므로 정렬이 색을 바꾸지 않는다. */
  rows: CategorySummaryRow[];
  /** 모든 거래의 합. 0과 음수는 정상 결과다. */
  total: string;
  transactionCount: number;
  /** 카테고리가 붙지 않은 거래 수. 분류 실패분이 여기로 온다. */
  uncategorizedCount: number;
  /** 합계가 음수라 막대에 그려지지 않는 카테고리 수. */
  negativeCount: number;
  /** 최다 지출 카테고리. 양수 합계 중 최대값이며, 후보가 없으면 null이다. */
  topCategory: CategorySummaryRow | null;
  /** 비중을 그릴 수 있는가. 분모가 0이거나 총 지출이 0이면 보여줄 비중이 없다. */
  chartable: boolean;
};

export type SummaryInput = {
  category: Category | null;
  amount: string;
};

/** 금액 문자열 비교. Number로 바꾸면 큰 금액에서 순서가 조용히 틀어진다. */
function descending(a: string, b: string): number {
  const left = BigInt(a);
  const right = BigInt(b);

  if (left === right) return 0;
  return left > right ? -1 : 1;
}

/** 소수점 둘째 자리까지. 버림이므로 비중의 합이 100을 넘지 않는다. */
function percent(part: string, whole: string): number {
  const divisor = BigInt(whole);
  if (divisor <= BigInt(0)) return 0;

  const numerator = BigInt(part);
  if (numerator <= BigInt(0)) return 0;

  return Number((numerator * BigInt(10000)) / divisor) / 100;
}

export function summarizeByCategory(transactions: SummaryInput[]): CategorySummary {
  const amounts = new Map<Category, string[]>();
  let uncategorizedCount = 0;

  for (const transaction of transactions) {
    if (transaction.category === null) {
      uncategorizedCount += 1;
      continue;
    }

    const bucket = amounts.get(transaction.category) ?? [];
    bucket.push(transaction.amount);
    amounts.set(transaction.category, bucket);
  }

  // 슬롯 순서로 만든 뒤 금액으로 정렬한다. sort가 안정 정렬이므로 금액이 같으면
  // 슬롯 순서가 유지된다 — 같은 명세서를 두 번 열면 같은 순서가 나와야 한다.
  const totals = CATEGORIES.filter((category) => amounts.has(category)).map((category) => {
    const bucket = amounts.get(category) ?? [];

    return { category, total: sumAmounts(bucket), count: bucket.length };
  });

  const positiveTotal = sumAmounts(
    totals.map((entry) => entry.total).filter((total) => !total.startsWith('-')),
  );

  const rows = totals
    .sort((a, b) => descending(a.total, b.total))
    .map((entry) => ({ ...entry, share: percent(entry.total, positiveTotal) }));

  const total = sumAmounts(transactions.map((transaction) => transaction.amount));
  const top = rows[0];

  return {
    rows,
    total,
    transactionCount: transactions.length,
    uncategorizedCount,
    negativeCount: rows.filter((entry) => entry.total.startsWith('-')).length,
    // 정렬이 내림차순이므로 첫 행이 유일한 후보다. 0이거나 음수면 후보가 아니다.
    topCategory: top && BigInt(top.total) > BigInt(0) ? top : null,
    chartable: BigInt(positiveTotal) > BigInt(0) && BigInt(total) !== BigInt(0),
  };
}
