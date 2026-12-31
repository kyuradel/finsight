import { describe, expect, it } from 'vitest';

import {
  defaultDescriptions,
  findDuplicateCharges,
  findOutliers,
  OUTLIER_MIN_AMOUNT,
  OUTLIER_MIN_SAMPLE,
  type Txn,
} from '@/lib/anomaly';
import type { Category } from '@/types/category';

function txn(
  id: string,
  date: string,
  merchant: string,
  amount: string,
  category?: Category,
): Txn {
  return { id, txn_date: date, merchant, amount, category };
}

/** 금액이 같은 평범한 거래 n건. 중앙값 표본을 만드는 용도라 가맹점은 전부 다르다. */
function routine(count: number, amount = '10000', category?: Category): Txn[] {
  return Array.from({ length: count }, (_, index) =>
    txn(
      `r${index}`,
      `2026-11-${String(index + 1).padStart(2, '0')}`,
      `가맹점${index}`,
      amount,
      category,
    ),
  );
}

function idsOf(items: { id: string }[]): string[] {
  return items.map((item) => item.id);
}

// ---------------------------------------------------------------------------
// 중복 결제 의심
// ---------------------------------------------------------------------------

describe('findDuplicateCharges — 창(windowDays)', () => {
  it('같은 가맹점·같은 금액이 2일 간격이면 묶는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '배달의민족', '23000'),
      txn('t2', '2026-11-05', '배달의민족', '23000'),
    ]);

    expect(groups).toEqual([
      {
        merchant: '배달의민족',
        amount: '23000',
        transactionIds: ['t1', 't2'],
        dates: ['2026-11-03', '2026-11-05'],
      },
    ]);
  });

  it('10일 간격이면 묶지 않는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '배달의민족', '23000'),
      txn('t2', '2026-11-13', '배달의민족', '23000'),
    ]);

    expect(groups).toEqual([]);
  });

  // 창을 넓히면 할부가 중복으로 오인된다 (docs/USER_FLOWS.md 6절). 기본값을 고정한다.
  it('기본 창은 3일이다', () => {
    const pair = (gap: string) => [
      txn('t1', '2026-11-01', '쿠팡', '12000'),
      txn('t2', gap, '쿠팡', '12000'),
    ];

    expect(findDuplicateCharges(pair('2026-11-04'))).toHaveLength(1);
    expect(findDuplicateCharges(pair('2026-11-05'))).toHaveLength(0);
  });

  it('창을 넓히면 더 먼 거래도 묶인다', () => {
    const txns = [
      txn('t1', '2026-11-01', '쿠팡', '12000'),
      txn('t2', '2026-11-08', '쿠팡', '12000'),
    ];

    expect(findDuplicateCharges(txns, 7)).toHaveLength(1);
  });

  // 3일씩 떨어진 거래가 줄줄이 한 묶음이 되면 창이 사실상 사라진다. 묶음은 첫 건에서
  // 창 안쪽까지만 뻗는다.
  it('묶음은 첫 건을 기준으로 창 안쪽까지만 뻗는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-01', '쿠팡', '12000'),
      txn('t2', '2026-11-03', '쿠팡', '12000'),
      txn('t3', '2026-11-06', '쿠팡', '12000'),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].transactionIds).toEqual(['t1', 't2']);
  });

  it('순서가 뒤섞여 들어와도 날짜순으로 묶는다', () => {
    const groups = findDuplicateCharges([
      txn('t2', '2026-11-05', '배달의민족', '23000'),
      txn('t1', '2026-11-03', '배달의민족', '23000'),
    ]);

    expect(groups[0].transactionIds).toEqual(['t1', 't2']);
    expect(groups[0].dates).toEqual(['2026-11-03', '2026-11-05']);
  });
});

describe('findDuplicateCharges — 같은 건인지 판정', () => {
  it('가맹점명이 공백·대소문자만 다르면 같은 가맹점으로 본다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', 'GS25 역삼점', '3200'),
      txn('t2', '2026-11-04', 'gs25  역삼점', '3200'),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].transactionIds).toEqual(['t1', 't2']);
  });

  it('가맹점이 다르면 금액이 같아도 묶지 않는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '배달의민족', '23000'),
      txn('t2', '2026-11-04', '요기요', '23000'),
    ]);

    expect(groups).toEqual([]);
  });

  it('금액이 다르면 가맹점이 같아도 묶지 않는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '배달의민족', '23000'),
      txn('t2', '2026-11-04', '배달의민족', '23100'),
    ]);

    expect(groups).toEqual([]);
  });

  it('소수 표기만 다른 금액은 같은 금액이다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '배달의민족', '23000'),
      txn('t2', '2026-11-04', '배달의민족', '23000.00'),
    ]);

    expect(groups).toHaveLength(1);
  });
});

describe('findDuplicateCharges — 제외 대상', () => {
  it('0원 거래는 2건이어도 잡지 않는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '네이버페이 충전', '0'),
      txn('t2', '2026-11-04', '네이버페이 충전', '0'),
    ]);

    expect(groups).toEqual([]);
  });

  // 같은 금액의 환불 두 건은 중복 결제가 아니다 (ADR-017).
  it('환불(음수) 거래는 잡지 않는다', () => {
    const groups = findDuplicateCharges([
      txn('t1', '2026-11-03', '무신사', '-12000'),
      txn('t2', '2026-11-04', '무신사', '-12000'),
    ]);

    expect(groups).toEqual([]);
  });

  it('한 건뿐이면 묶음이 아니다', () => {
    expect(findDuplicateCharges([txn('t1', '2026-11-03', '배달의민족', '23000')])).toEqual([]);
  });

  it('거래가 없으면 빈 배열이다', () => {
    expect(findDuplicateCharges([])).toEqual([]);
  });
});

describe('findDuplicateCharges — 정렬', () => {
  it('금액 내림차순으로 돌려준다', () => {
    const groups = findDuplicateCharges([
      txn('s1', '2026-11-03', '스타벅스', '5600'),
      txn('s2', '2026-11-04', '스타벅스', '5600'),
      txn('b1', '2026-11-03', '배달의민족', '23000'),
      txn('b2', '2026-11-04', '배달의민족', '23000'),
    ]);

    expect(groups.map((group) => group.amount)).toEqual(['23000', '5600']);
  });
});

// ---------------------------------------------------------------------------
// 금액 이상치
// ---------------------------------------------------------------------------

describe('findOutliers — 표본', () => {
  it('거래가 10건 미만이면 탐지하지 않는다', () => {
    const txns = [...routine(8), txn('big', '2026-11-20', '가구점', '900000')];

    expect(OUTLIER_MIN_SAMPLE).toBe(10);
    expect(txns).toHaveLength(9);
    expect(findOutliers(txns)).toEqual([]);
  });

  it('10건이면 탐지한다', () => {
    const txns = [...routine(9), txn('big', '2026-11-20', '가구점', '900000')];

    expect(idsOf(findOutliers(txns))).toEqual(['big']);
  });

  // 중앙값이 0이면 배수가 Infinity가 되어 모든 거래가 이상치가 된다.
  it('금액이 전부 0이면 빈 배열이다', () => {
    expect(findOutliers(routine(20, '0'))).toEqual([]);
  });

  it('거래가 없으면 빈 배열이다', () => {
    expect(findOutliers([])).toEqual([]);
  });
});

describe('findOutliers — 금액 하한 (ADR-017)', () => {
  // 하한이 없으면 2,000원 커피를 주로 쓰는 사용자에게 15,000원 점심이 이상 거래로 뜬다.
  // 배수와 절대 금액 두 조건을 모두 만족해야 하는 이유가 이것이다.
  it('중앙값의 5배를 넘어도 5만원 이하면 잡지 않는다', () => {
    const txns = [...routine(9, '2000'), txn('lunch', '2026-11-20', '백반집', '15000')];

    expect(OUTLIER_MIN_AMOUNT).toBe('50000');
    expect(findOutliers(txns)).toEqual([]);
  });

  it('5만원을 넘고 배수도 넘으면 잡는다', () => {
    const txns = [...routine(9, '2000'), txn('big', '2026-11-20', '가구점', '51000')];

    expect(idsOf(findOutliers(txns))).toEqual(['big']);
  });

  it('하한과 정확히 같은 금액은 잡지 않는다', () => {
    const txns = [...routine(9, '2000'), txn('edge', '2026-11-20', '가구점', '50000')];

    expect(findOutliers(txns)).toEqual([]);
  });
});

describe('findOutliers — 카테고리별 중앙값 (ADR-017)', () => {
  // 의료비 30만원은 식비 중앙값 기준으로는 이상치지만 의료 중앙값 기준으로는 평범하다.
  // 전체 중앙값 하나로 판정하면 카테고리 특성이 비싼 쪽이 매달 경고로 뜬다.
  it('같은 카테고리의 중앙값으로만 판정한다', () => {
    const txns = [
      ...routine(10, '3000', '식비'),
      ...routine(10, '200000', '의료·건강').map((item) => ({ ...item, id: `m${item.id}` })),
    ];

    expect(findOutliers(txns)).toEqual([]);
  });

  it('자기 카테고리 안에서 튀는 건만 잡는다', () => {
    const txns = [
      ...routine(10, '3000', '식비'),
      ...routine(10, '200000', '의료·건강').map((item) => ({ ...item, id: `m${item.id}` })),
      txn('surgery', '2026-11-25', '대학병원', '1500000', '의료·건강'),
    ];

    expect(idsOf(findOutliers(txns))).toEqual(['surgery']);
  });

  // 중앙값이 한두 건에 좌우되지 않게 하는 보호가 카테고리 단위로도 걸려야 한다.
  it('카테고리 표본이 10건 미만이면 그 카테고리는 탐지하지 않는다', () => {
    const txns = [
      ...routine(10, '3000', '식비'),
      txn('h1', '2026-11-21', '약국', '12000', '의료·건강'),
      txn('h2', '2026-11-22', '대학병원', '900000', '의료·건강'),
    ];

    expect(findOutliers(txns)).toEqual([]);
  });
});

describe('findOutliers — 판정', () => {
  // 평균이었다면 놓치는 입력이다. 정상 9건의 합이 80,000보다 크므로 5×평균(85,000)이
  // 이상치보다 높아진다. 중앙값(10,000)의 5배는 50,000이라 잡힌다.
  it('고액 한 건을 중앙값 기준으로 잡는다 (평균 기준이었다면 놓친다)', () => {
    const txns = [...routine(9), txn('big', '2026-11-20', '가구점', '80000')];

    const outliers = findOutliers(txns);

    expect(outliers).toEqual([
      { id: 'big', merchant: '가구점', amount: '80000', multiple: '8.0' },
    ]);
  });

  it('중앙값의 5배를 넘지 않으면 잡지 않는다', () => {
    const txns = [...routine(9), txn('big', '2026-11-20', '가구점', '50000')];

    expect(findOutliers(txns)).toEqual([]);
  });

  // 하한(5만원)과 배수를 가르는 입력이다. 중앙값 20,000 기준으로 80,000은 4배라서
  // threshold 5에서는 안 잡히고 3에서는 잡히며, 5만원 하한은 양쪽 모두 통과한다.
  it('threshold를 낮추면 더 많이 잡힌다', () => {
    const txns = [...routine(9, '20000'), txn('big', '2026-11-20', '가구점', '80000')];

    expect(findOutliers(txns)).toEqual([]);
    expect(idsOf(findOutliers(txns, 3))).toEqual(['big']);
  });

  it('여러 건이면 금액 내림차순이다', () => {
    const txns = [
      ...routine(9),
      txn('mid', '2026-11-20', '가구점', '80000'),
      txn('top', '2026-11-21', '여행사', '900000'),
    ];

    expect(idsOf(findOutliers(txns))).toEqual(['top', 'mid']);
  });
});

describe('findOutliers — 환불과 0원', () => {
  // 음수가 중앙값 계산에 들어가면 중앙값이 음수 쪽으로 내려가 탐지가 무너진다.
  // 아래 입력은 음수를 포함하면 중앙값이 -1000이 되어 이상치가 하나도 남지 않는다.
  it('환불은 탐지 대상에서도 중앙값에서도 빠진다', () => {
    const refunds = Array.from({ length: 20 }, (_, index) =>
      txn(`refund${index}`, '2026-11-10', '무신사', '-1000'),
    );
    const txns = [...routine(10), ...refunds, txn('big', '2026-11-21', '가구점', '60000')];

    const outliers = findOutliers(txns);

    expect(idsOf(outliers)).toEqual(['big']);
    expect(outliers[0].multiple).toBe('6.0');
  });

  it('0원 거래는 이상치로 잡히지 않는다', () => {
    const zeros = Array.from({ length: 5 }, (_, index) =>
      txn(`zero${index}`, '2026-11-10', '충전', '0'),
    );
    const txns = [...routine(10), ...zeros];

    expect(findOutliers(txns)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 기본 설명 문장 — LLM 없이 조립한다
// ---------------------------------------------------------------------------

describe('defaultDescriptions', () => {
  const duplicates = [
    {
      merchant: '배달의민족',
      amount: '23000',
      transactionIds: ['t1', 't2'],
      dates: ['2026-11-03', '2026-11-05'],
    },
  ];
  const outliers = [{ id: 'big', merchant: '가구점', amount: '80000', multiple: '8.0' }];

  it('입력이 비면 빈 배열이다', () => {
    expect(defaultDescriptions({ duplicates: [], outliers: [] })).toEqual([]);
  });

  it('중복 묶음 다음에 이상치 순으로 한 줄씩 만든다', () => {
    const lines = defaultDescriptions({ duplicates, outliers });

    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('배달의민족');
    expect(lines[0]).toContain('23,000원');
    expect(lines[0]).toContain('2일');
    expect(lines[0]).toContain('2번');
    expect(lines[1]).toContain('가구점');
    expect(lines[1]).toContain('80,000원');
    expect(lines[1]).toContain('8.0배');
  });

  it('같은 날 결제된 묶음은 날짜 간격 대신 같은 날이라고 쓴다', () => {
    const lines = defaultDescriptions({
      duplicates: [{ ...duplicates[0], dates: ['2026-11-03', '2026-11-03'] }],
      outliers: [],
    });

    expect(lines[0]).toContain('같은 날');
    expect(lines[0]).not.toContain('0일');
  });
});
