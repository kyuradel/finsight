import { describe, expect, it } from 'vitest';

import { summarizeByCategory, type CategorySummaryRow } from './category-summary';

function row(summary: ReturnType<typeof summarizeByCategory>, category: string): CategorySummaryRow {
  const found = summary.rows.find((candidate) => candidate.category === category);
  if (!found) throw new Error(`no row for ${category}`);

  return found;
}

/** 어떤 입력에서도 비중은 유한한 0 이상의 수이고, 합이 100을 넘지 않아야 한다. */
function expectSaneShares(summary: ReturnType<typeof summarizeByCategory>): void {
  for (const candidate of summary.rows) {
    expect(Number.isFinite(candidate.share)).toBe(true);
    expect(candidate.share).toBeGreaterThanOrEqual(0);
  }

  const total = summary.rows.reduce((sum, candidate) => sum + candidate.share, 0);
  expect(total).toBeLessThanOrEqual(100);
}

describe('summarizeByCategory — 빈 입력', () => {
  it('거래가 0건이면 합계 0, 행 없음, 최다 카테고리 없음', () => {
    const summary = summarizeByCategory([]);

    expect(summary.rows).toEqual([]);
    expect(summary.total).toBe('0');
    expect(summary.transactionCount).toBe(0);
    expect(summary.topCategory).toBeNull();
    expect(summary.chartable).toBe(false);
    expectSaneShares(summary);
  });
});

describe('summarizeByCategory — 정상 집계', () => {
  it('단일 카테고리는 비중 100%다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '12000' },
      { category: '식비', amount: '3000' },
    ]);

    expect(summary.rows).toHaveLength(1);
    expect(row(summary, '식비')).toMatchObject({ total: '15000', count: 2, share: 100 });
    expect(summary.topCategory?.category).toBe('식비');
    expect(summary.chartable).toBe(true);
    expectSaneShares(summary);
  });

  it('금액 내림차순으로 정렬한다', () => {
    const summary = summarizeByCategory([
      { category: '교통', amount: '5000' },
      { category: '식비', amount: '30000' },
      { category: '쇼핑', amount: '10000' },
    ]);

    expect(summary.rows.map((candidate) => candidate.category)).toEqual(['식비', '쇼핑', '교통']);
    expect(summary.topCategory?.category).toBe('식비');
  });

  it('금액은 문자열로 더한다 — 배정밀도 한계를 넘는 합계도 정확하다', () => {
    const summary = summarizeByCategory([
      { category: '쇼핑', amount: '9007199254740993' },
      { category: '쇼핑', amount: '1' },
    ]);

    expect(row(summary, '쇼핑').total).toBe('9007199254740994');
  });

  it('소수부가 붙은 numeric도 원 단위 정수부로 다룬다', () => {
    const summary = summarizeByCategory([{ category: '카페·간식', amount: '4500.00' }]);

    expect(row(summary, '카페·간식').total).toBe('4500');
  });

  it('미분류 거래는 행에 넣지 않되 총 지출과 건수에는 넣는다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '10000' },
      { category: null, amount: '5000' },
    ]);

    expect(summary.rows).toHaveLength(1);
    expect(summary.uncategorizedCount).toBe(1);
    expect(summary.transactionCount).toBe(2);
    expect(summary.total).toBe('15000');
    // 분모는 카테고리가 붙은 양수 합계뿐이다.
    expect(row(summary, '식비').share).toBe(100);
    expectSaneShares(summary);
  });
});

describe('summarizeByCategory — 0과 음수', () => {
  it('금액이 0원뿐이면 비중은 전부 0이고 차트를 그리지 않는다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '0' },
      { category: '교통', amount: '0' },
    ]);

    expect(summary.total).toBe('0');
    expect(row(summary, '식비').share).toBe(0);
    expect(summary.topCategory).toBeNull();
    expect(summary.chartable).toBe(false);
    expectSaneShares(summary);
  });

  it('환불이 더 많은 카테고리는 비중 0으로 두고 실제 음수 합계를 남긴다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '100000' },
      { category: '쇼핑', amount: '50000' },
      { category: '쇼핑', amount: '-120000' },
    ]);

    expect(row(summary, '쇼핑').total).toBe('-70000');
    expect(row(summary, '쇼핑').share).toBe(0);
    // 분모에 음수를 섞지 않으므로 양수 카테고리가 100%를 가져간다.
    expect(row(summary, '식비').share).toBe(100);
    expect(summary.negativeCount).toBe(1);
    expect(summary.topCategory?.category).toBe('식비');
    expectSaneShares(summary);
  });

  it('총합이 정확히 0이어도 0으로 나누지 않는다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '50000' },
      { category: '쇼핑', amount: '-50000' },
    ]);

    expect(summary.total).toBe('0');
    expect(summary.chartable).toBe(false);
    expectSaneShares(summary);
  });

  it('총합이 음수여도 NaN·Infinity가 나오지 않는다', () => {
    const summary = summarizeByCategory([
      { category: '식비', amount: '10000' },
      { category: '쇼핑', amount: '-90000' },
    ]);

    expect(summary.total).toBe('-80000');
    expect(summary.negativeCount).toBe(1);
    expectSaneShares(summary);
  });

  it('양수 카테고리가 하나도 없으면 최다 지출 카테고리가 없다', () => {
    const summary = summarizeByCategory([{ category: '쇼핑', amount: '-1000' }]);

    expect(summary.topCategory).toBeNull();
    expect(summary.chartable).toBe(false);
  });
});
