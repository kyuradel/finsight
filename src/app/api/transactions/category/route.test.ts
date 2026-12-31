import { beforeEach, describe, expect, it, vi } from 'vitest';

import { summarizeByCategory } from '@/lib/category-summary';
import type { Category } from '@/types/category';

// ---------------------------------------------------------------------------
// 목 — Supabase 세션 클라이언트. UPDATE가 실제로 행을 바꾸게 둔다.
// 수정이 집계에 반영되는지 보려면 목이 상태를 들고 있어야 한다.
// ---------------------------------------------------------------------------

type Op = { name: string; args: unknown[] };
type Call = { table: string; ops: Op[] };

type Row = {
  id: string;
  statement_id: string;
  merchant: string;
  amount: string;
  category: Category | null;
};

function row(
  id: string,
  merchant: string,
  category: Category | null,
  amount = '5600',
  statementId = 'stmt-1',
): Row {
  return { id, statement_id: statementId, merchant, amount, category };
}

const scenario: { user: { id: string } | null; transactions: Row[] } = {
  user: { id: 'user-1' },
  transactions: [],
};
const calls: Call[] = [];

/** eq/in 필터를 그대로 적용한다 — 범위가 명세서로 좁혀지는지가 이 테스트의 핵심이다. */
function filtered(ops: Op[]): Row[] {
  let rows = scenario.transactions;

  for (const op of ops) {
    if (op.name === 'eq') {
      const [column, value] = op.args as [string, string];
      rows = rows.filter((candidate) => candidate[column as keyof Row] === value);
    }
    if (op.name === 'in') {
      const [column, values] = op.args as [string, string[]];
      rows = rows.filter((candidate) => values.includes(String(candidate[column as keyof Row])));
    }
  }

  return rows;
}

function resolve(table: string, ops: Op[]): unknown {
  const names = ops.map((op) => op.name);

  if (table === 'transactions') {
    const rows = filtered(ops);

    if (names.includes('update')) {
      const patch = ops.find((op) => op.name === 'update')!.args[0] as { category: Category };
      for (const target of rows) {
        target.category = patch.category;
      }

      return { data: rows.map(({ id }) => ({ id })), error: null };
    }

    return {
      data: rows.map(({ id, merchant, category }) => ({ id, merchant, category })),
      error: null,
    };
  }

  return { data: null, error: null };
}

const supabase = {
  auth: { getUser: async () => ({ data: { user: scenario.user } }) },
  from(table: string) {
    const ops: Op[] = [];
    calls.push({ table, ops });

    const builder: unknown = new Proxy(
      {},
      {
        get(_target, prop) {
          if (typeof prop !== 'string') return undefined;
          if (prop === 'then') {
            return (onFulfilled: (value: unknown) => unknown) =>
              Promise.resolve(resolve(table, ops)).then(onFulfilled);
          }
          return (...args: unknown[]) => {
            ops.push({ name: prop, args });
            return builder;
          };
        },
      },
    );

    return builder;
  },
};

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

const { PATCH } = await import('@/app/api/transactions/category/route');

// ---------------------------------------------------------------------------
// 헬퍼
// ---------------------------------------------------------------------------

function patch(body: unknown) {
  return PATCH({ json: async () => body } as unknown as Request);
}

function callsFor(table: string, op: string): Call[] {
  return calls.filter(
    (call) => call.table === table && call.ops.some((candidate) => candidate.name === op),
  );
}

function argsOf(call: Call, op: string): unknown[] {
  return call.ops.find((candidate) => candidate.name === op)!.args;
}

function categoryOf(id: string): Category | null {
  return scenario.transactions.find((candidate) => candidate.id === id)?.category ?? null;
}

/** 스타벅스 3건(한 건은 다른 명세서) + 김밥천국 1건. */
function mixedTransactions(): Row[] {
  return [
    row('t1', '스타벅스 강남점', '식비'),
    row('t2', '스타벅스 강남점', '식비', '4500'),
    row('t3', '김밥천국', '식비', '8500'),
    row('t4', '스타벅스 강남점', '식비', '5600', 'stmt-2'),
  ];
}

beforeEach(() => {
  calls.length = 0;
  scenario.user = { id: 'user-1' };
  scenario.transactions = mixedTransactions();
});

// ---------------------------------------------------------------------------
// 거부 경로
// ---------------------------------------------------------------------------

describe('PATCH /api/transactions/category — 거부', () => {
  const valid = {
    statementId: 'stmt-1',
    transactionId: 't1',
    category: '카페·간식',
    scope: 'transaction',
  };

  it('비로그인은 401', async () => {
    scenario.user = null;

    const response = await patch(valid);

    expect(response.status).toBe(401);
    expect(callsFor('transactions', 'update')).toHaveLength(0);
  });

  it('본문이 JSON이 아니면 400', async () => {
    const response = await PATCH({
      json: async () => {
        throw new Error('bad json');
      },
    } as unknown as Request);

    expect(response.status).toBe(400);
  });

  // 색상 슬롯 매핑이 문자열 일치에 의존한다. 열거형 밖의 값을 받으면 그 매핑이 빗나간다.
  it('CATEGORIES 밖의 카테고리는 400', async () => {
    const response = await patch({ ...valid, category: '반려동물' });

    expect(response.status).toBe(400);
    expect(callsFor('transactions', 'update')).toHaveLength(0);
  });

  it('카테고리가 문자열이 아니어도 400', async () => {
    expect((await patch({ ...valid, category: null })).status).toBe(400);
  });

  it('statementId가 없으면 400', async () => {
    expect((await patch({ ...valid, statementId: undefined })).status).toBe(400);
  });

  it('transactionId가 없으면 400', async () => {
    expect((await patch({ ...valid, transactionId: '' })).status).toBe(400);
  });

  it('scope가 두 값 밖이면 400', async () => {
    expect((await patch({ ...valid, scope: 'all' })).status).toBe(400);
  });

  // RLS가 남의 거래를 보이지 않게 하므로, 남의 것을 고치려는 요청은 0건 갱신으로 떨어진다.
  it('없는 거래는 404', async () => {
    expect((await patch({ ...valid, transactionId: 't없음' })).status).toBe(404);
    expect((await patch({ ...valid, transactionId: 't없음', scope: 'merchant' })).status).toBe(404);
  });

  it('다른 명세서의 거래를 이 명세서 id로 고칠 수 없다', async () => {
    const response = await patch({ ...valid, transactionId: 't4' });

    expect(response.status).toBe(404);
    expect(categoryOf('t4')).toBe('식비');
  });
});

// ---------------------------------------------------------------------------
// scope='transaction' — 1건만
// ---------------------------------------------------------------------------

describe('PATCH /api/transactions/category — 거래 1건', () => {
  it('해당 거래만 바꾸고 같은 가맹점의 다른 거래는 두지 않는다', async () => {
    const response = await patch({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '카페·간식',
      scope: 'transaction',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated: 1 });
    expect(categoryOf('t1')).toBe('카페·간식');
    expect(categoryOf('t2')).toBe('식비');
  });

  it('가맹점 규칙을 저장하지 않는다 — 범위를 고른 것은 사용자다', async () => {
    await patch({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '카페·간식',
      scope: 'transaction',
    });

    expect(calls.filter((call) => call.table === 'merchant_rules')).toHaveLength(0);
  });

  it('미분류 거래도 같은 경로로 분류된다', async () => {
    scenario.transactions = [row('t1', '정체불명', null)];

    const response = await patch({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '기타',
      scope: 'transaction',
    });

    expect(response.status).toBe(200);
    expect(categoryOf('t1')).toBe('기타');
  });
});

// ---------------------------------------------------------------------------
// scope='merchant' — 같은 명세서의 같은 가맹점 전체
// ---------------------------------------------------------------------------

describe('PATCH /api/transactions/category — 가맹점 전체', () => {
  const request = {
    statementId: 'stmt-1',
    transactionId: 't1',
    category: '카페·간식',
    scope: 'merchant',
  };

  it('같은 명세서의 같은 가맹점을 모두 바꾼다', async () => {
    const response = await patch(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated: 2 });
    expect(categoryOf('t1')).toBe('카페·간식');
    expect(categoryOf('t2')).toBe('카페·간식');
  });

  // 보이지 않는 과거 데이터가 설명 없이 바뀌면 사용자는 숫자를 믿지 못한다.
  it('다른 명세서의 같은 가맹점은 건드리지 않는다', async () => {
    await patch(request);

    expect(categoryOf('t4')).toBe('식비');
    for (const call of callsFor('transactions', 'update')) {
      expect(argsOf(call, 'eq')).toEqual(['statement_id', 'stmt-1']);
    }
  });

  it('다른 가맹점은 건드리지 않는다', async () => {
    await patch(request);

    expect(categoryOf('t3')).toBe('식비');
  });

  // 분류가 묶은 집합과 수정이 묶는 집합이 같아야 한다 (src/lib/merchants.ts).
  it('공백·대소문자만 다른 가맹점명을 한 집합으로 묶는다', async () => {
    scenario.transactions = [
      row('t1', 'GS25 역삼점', '식비'),
      row('t2', 'gs25  역삼점', '식비'),
      row('t3', 'GS25 삼성점', '식비'),
    ];

    const response = await patch(request);

    expect(await response.json()).toEqual({ updated: 2 });
    expect(categoryOf('t2')).toBe('카페·간식');
    expect(categoryOf('t3')).toBe('식비');
  });

  it('가맹점 규칙을 정규화된 키로 UPSERT 한다 (ADR-018)', async () => {
    await patch(request);

    const [upsert] = callsFor('merchant_rules', 'upsert');
    expect(argsOf(upsert, 'upsert')[0]).toEqual({
      user_id: 'user-1',
      merchant_key: '스타벅스 강남점',
      category: '카페·간식',
    });
    // 같은 가맹점에 규칙이 둘이면 어느 쪽이 이기는지가 정의되지 않는다.
    expect(argsOf(upsert, 'upsert')[1]).toEqual({ onConflict: 'user_id,merchant_key' });
  });

  it('두 번 고쳐도 규칙 행이 쌓이지 않는다', async () => {
    await patch(request);
    await patch({ ...request, category: '기타' });

    expect(callsFor('merchant_rules', 'insert')).toHaveLength(0);
    expect(callsFor('merchant_rules', 'upsert')).toHaveLength(2);
  });

  // 규칙은 앞으로 분류될 거래에만 적용된다. 수정이 LLM 재호출을 트리거하지도 않는다.
  it('다른 명세서를 소급해 고치는 UPDATE를 보내지 않는다', async () => {
    await patch(request);

    expect(callsFor('transactions', 'update')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 대시보드 집계 반영 — 수정이 숫자에 닿는지
// ---------------------------------------------------------------------------

describe('PATCH /api/transactions/category — 집계 반영', () => {
  it('가맹점 전체 수정 후 카테고리별 합계가 달라진다', async () => {
    const before = summarizeByCategory(
      scenario.transactions.filter((candidate) => candidate.statement_id === 'stmt-1'),
    );
    expect(before.rows).toEqual([{ category: '식비', total: '18600', count: 3, share: 100 }]);

    await patch({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '카페·간식',
      scope: 'merchant',
    });

    const after = summarizeByCategory(
      scenario.transactions.filter((candidate) => candidate.statement_id === 'stmt-1'),
    );

    expect(after.rows.map(({ category, total, count }) => ({ category, total, count }))).toEqual([
      { category: '카페·간식', total: '10100', count: 2 },
      { category: '식비', total: '8500', count: 1 },
    ]);
    // 합계는 그대로다 — 수정은 카테고리를 옮길 뿐 금액을 만들지 않는다.
    expect(after.total).toBe(before.total);
  });

  it('미분류를 분류하면 미분류 건수가 줄어든다', async () => {
    scenario.transactions = [row('t1', '정체불명', null), row('t2', '김밥천국', '식비', '8500')];

    await patch({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '기타',
      scope: 'transaction',
    });

    const after = summarizeByCategory(scenario.transactions);

    expect(after.uncategorizedCount).toBe(0);
    expect(after.rows).toHaveLength(2);
  });
});
