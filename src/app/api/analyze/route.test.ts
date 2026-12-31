import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// 목 — Supabase 세션 클라이언트와 Anthropic 서비스
// ---------------------------------------------------------------------------

type Op = { name: string; args: unknown[] };
type Call = { table: string; ops: Op[] };

type Row = { merchant: string; amount: string };

type Scenario = {
  user: { id: string } | null;
  statement: { status: string; updated_at: string } | null;
  /** 조건부 UPDATE가 행을 잡았는지. false면 다른 요청이 먼저 가져간 것이다. */
  claimed: boolean;
  transactions: Row[];
  rules: { merchant_key: string; category: string }[];
};

const scenario: Scenario = {
  user: { id: 'user-1' },
  statement: { status: 'mapped', updated_at: new Date().toISOString() },
  claimed: true,
  transactions: [],
  rules: [],
};
const calls: Call[] = [];

function resolve(table: string, ops: Op[]): unknown {
  const names = ops.map((op) => op.name);

  if (table === 'statements') {
    return names.includes('update')
      ? { data: scenario.claimed ? [{ id: 'stmt-1' }] : [], error: null }
      : { data: scenario.statement, error: null };
  }
  if (table === 'transactions' && names.includes('select')) {
    return { data: scenario.transactions, error: null };
  }
  if (table === 'merchant_rules') {
    return { data: scenario.rules, error: null };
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

const classifyMerchants = vi.fn();
vi.mock('@/services/anthropic', () => ({ getAnthropicService: () => ({ classifyMerchants }) }));

const { POST } = await import('@/app/api/analyze/route');

// ---------------------------------------------------------------------------
// 헬퍼
// ---------------------------------------------------------------------------

function post(body: unknown) {
  return POST({ json: async () => body } as unknown as Request);
}

function callsFor(table: string, op: string): Call[] {
  return calls.filter(
    (call) => call.table === table && call.ops.some((candidate) => candidate.name === op),
  );
}

function argsOf(call: Call, op: string): unknown[] {
  return call.ops.find((candidate) => candidate.name === op)!.args;
}

function statementUpdates(): Record<string, unknown>[] {
  return callsFor('statements', 'update').map(
    (call) => argsOf(call, 'update')[0] as Record<string, unknown>,
  );
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

/** 거래 1000건, 고유 가맹점 50개. ADR-006이 지켜지는지 보는 입력이다. */
function manyTransactions(): Row[] {
  return Array.from({ length: 1000 }, (_, index) => ({
    merchant: `가맹점${index % 50}`,
    amount: '1000',
  }));
}

/** 모든 입력을 한 카테고리로 돌려주는 분류기. */
function classifyAll(category: string) {
  return async (merchants: string[]) => ({
    categories: Object.fromEntries(merchants.map((merchant) => [merchant, category])),
    unclassified: 0,
  });
}

beforeEach(() => {
  calls.length = 0;
  scenario.user = { id: 'user-1' };
  scenario.statement = { status: 'mapped', updated_at: new Date().toISOString() };
  scenario.claimed = true;
  scenario.transactions = [];
  scenario.rules = [];
  classifyMerchants.mockReset();
  classifyMerchants.mockImplementation(classifyAll('기타'));
});

// ---------------------------------------------------------------------------
// 거부 경로
// ---------------------------------------------------------------------------

describe('POST /api/analyze — 거부', () => {
  it('비로그인은 401', async () => {
    scenario.user = null;

    expect((await post({ statementId: 'stmt-1' })).status).toBe(401);
  });

  it('statementId가 없으면 400', async () => {
    expect((await post({})).status).toBe(400);
  });

  it('본문이 JSON이 아니면 400', async () => {
    const response = await POST({
      json: async () => {
        throw new Error('bad json');
      },
    } as unknown as Request);

    expect(response.status).toBe(400);
  });

  it('거래가 0건이면 404', async () => {
    const response = await post({ statementId: 'stmt-없음' });

    expect(response.status).toBe(404);
    expect(classifyMerchants).not.toHaveBeenCalled();
  });

  it('명세서가 없으면 404 — RLS가 남의 명세서를 여기로 떨어뜨린다', async () => {
    scenario.statement = null;

    const response = await post({ statementId: 'stmt-남의것' });

    expect(response.status).toBe(404);
    expect(classifyMerchants).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 동시 실행 가드 — 라우트는 멱등이지만 비용은 멱등하지 않다
// ---------------------------------------------------------------------------

describe('POST /api/analyze — 동시 실행 가드', () => {
  it('이미 analyzing이면 LLM을 호출하지 않고 현재 상태를 돌려준다', async () => {
    scenario.statement = { status: 'analyzing', updated_at: minutesAgo(1) };
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    const response = await post({ statementId: 'stmt-1' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'analyzing' });
    expect(classifyMerchants).not.toHaveBeenCalled();
  });

  it('이미 categorizing이어도 마찬가지다', async () => {
    scenario.statement = { status: 'categorizing', updated_at: minutesAgo(2) };
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    await post({ statementId: 'stmt-1' });

    expect(classifyMerchants).not.toHaveBeenCalled();
  });

  it('진행 상태로 들어간 지 5분이 지났으면 재시작을 허용한다', async () => {
    scenario.statement = { status: 'categorizing', updated_at: minutesAgo(6) };
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    const response = await post({ statementId: 'stmt-1' });

    expect(response.status).toBe(200);
    expect(classifyMerchants).toHaveBeenCalledTimes(1);
  });

  it('단계 진입 UPDATE에 방금 읽은 상태 조건을 함께 건다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    await post({ statementId: 'stmt-1' });

    const claim = callsFor('statements', 'update')[0];
    expect(argsOf(claim, 'update')[0]).toMatchObject({ status: 'categorizing' });
    expect(claim.ops.filter((op) => op.name === 'eq').map((op) => op.args)).toEqual([
      ['id', 'stmt-1'],
      ['status', 'mapped'],
    ]);
  });

  it('조건부 UPDATE가 0행이면 LLM을 호출하지 않고 끝낸다', async () => {
    scenario.claimed = false;
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    const response = await post({ statementId: 'stmt-1' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'mapped' });
    expect(classifyMerchants).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 상태 전이
// ---------------------------------------------------------------------------

describe('POST /api/analyze — 상태 전이', () => {
  it('성공하면 categorizing을 거쳐 ready로 끝난다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(statementUpdates().map((update) => update.status)).toEqual(['categorizing', 'ready']);
    expect(body.status).toBe('ready');
  });

  it('상태를 바꿀 때마다 updated_at을 갱신한다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    await post({ statementId: 'stmt-1' });

    for (const update of statementUpdates()) {
      expect(update.updated_at).toEqual(expect.any(String));
    }
  });

  it('분류가 실패하면 categorize_failed로 남고 거래는 건드리지 않는다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];
    classifyMerchants.mockRejectedValue(new Error('CLASSIFY_FAILED'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.status).toBe('categorize_failed');
    // 실패 문장은 errors.ts가 만든다. 거래가 남아 있다는 사실을 담아야 재업로드로 가지 않는다.
    expect(body.error).toContain('거래 내역은 그대로');
    expect(statementUpdates().map((update) => update.status)).toEqual([
      'categorizing',
      'categorize_failed',
    ]);
    expect(callsFor('transactions', 'update')).toHaveLength(0);
  });

  it('거래가 상한을 넘으면 건수와 함께 categorize_failed로 남는다', async () => {
    scenario.transactions = Array.from({ length: 2001 }, (_, index) => ({
      merchant: `가맹점${index}`,
      amount: '1000',
    }));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.status).toBe('categorize_failed');
    expect(body.error).toContain('2001');
    expect(classifyMerchants).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 호출량 — ADR-006
// ---------------------------------------------------------------------------

describe('POST /api/analyze — LLM 호출량', () => {
  it('거래 1000건·고유 가맹점 50개면 50개 입력으로 1회만 호출한다', async () => {
    scenario.transactions = manyTransactions();

    await post({ statementId: 'stmt-1' });

    expect(classifyMerchants).toHaveBeenCalledTimes(1);
    expect(classifyMerchants.mock.calls[0][0]).toHaveLength(50);
  });

  it('UPDATE는 거래 건수가 아니라 가맹점 수만큼 나간다', async () => {
    scenario.transactions = manyTransactions();

    await post({ statementId: 'stmt-1' });

    expect(callsFor('transactions', 'update')).toHaveLength(50);
  });

  it('UPDATE는 해당 명세서로 범위를 좁힌다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    await post({ statementId: 'stmt-1' });

    const update = callsFor('transactions', 'update')[0];
    expect(argsOf(update, 'eq')).toEqual(['statement_id', 'stmt-1']);
  });

  it('공백·대소문자만 다른 이름은 한 번만 분류한다', async () => {
    scenario.transactions = [
      { merchant: 'GS25 역삼점', amount: '3200' },
      { merchant: 'gs25  역삼점', amount: '1800' },
    ];

    await post({ statementId: 'stmt-1' });

    expect(classifyMerchants.mock.calls[0][0]).toEqual(['GS25 역삼점']);
    expect(callsFor('transactions', 'update')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// merchant_rules 선매칭 — ADR-018
// ---------------------------------------------------------------------------

describe('POST /api/analyze — 가맹점 규칙 선매칭', () => {
  it('규칙이 있는 가맹점은 LLM에 보내지 않는다', async () => {
    scenario.transactions = [
      { merchant: '스타벅스 강남점', amount: '5600' },
      { merchant: '김밥천국', amount: '8500' },
    ];
    scenario.rules = [{ merchant_key: '스타벅스 강남점', category: '카페·간식' }];
    classifyMerchants.mockImplementation(classifyAll('식비'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(classifyMerchants.mock.calls[0][0]).toEqual(['김밥천국']);
    expect(body.byCategory['카페·간식']).toEqual({ total: '5600', count: 1 });
    expect(body.byCategory['식비']).toEqual({ total: '8500', count: 1 });
  });

  it('규칙 매칭은 공백·대소문자를 무시한다', async () => {
    scenario.transactions = [{ merchant: 'CU  테헤란로점', amount: '4500' }];
    scenario.rules = [{ merchant_key: 'cu 테헤란로점', category: '쇼핑' }];

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(classifyMerchants).not.toHaveBeenCalled();
    expect(body.byCategory).toEqual({ 쇼핑: { total: '4500', count: 1 } });
  });

  it('규칙에 알 수 없는 카테고리가 들어있으면 무시하고 LLM에 보낸다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];
    scenario.rules = [{ merchant_key: '스타벅스', category: '반려동물' }];
    classifyMerchants.mockImplementation(classifyAll('카페·간식'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(classifyMerchants.mock.calls[0][0]).toEqual(['스타벅스']);
    expect(body.byCategory).toEqual({ '카페·간식': { total: '5600', count: 1 } });
  });

  it('모든 가맹점이 규칙에 있으면 LLM을 호출하지 않는다', async () => {
    scenario.transactions = [{ merchant: '넷플릭스', amount: '17000' }];
    scenario.rules = [{ merchant_key: '넷플릭스', category: '문화·여가' }];

    await post({ statementId: 'stmt-1' });

    expect(classifyMerchants).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 집계와 응답
// ---------------------------------------------------------------------------

describe('POST /api/analyze — 집계', () => {
  it('카테고리별 금액을 문자열로 합산한다', async () => {
    scenario.transactions = [
      { merchant: '스타벅스', amount: '5600' },
      { merchant: '메가커피', amount: '2500' },
      { merchant: '김밥천국', amount: '8500' },
    ];
    classifyMerchants.mockImplementation(async (merchants: string[]) => ({
      categories: Object.fromEntries(
        merchants.map((merchant) => [merchant, merchant === '김밥천국' ? '식비' : '카페·간식']),
      ),
      unclassified: 0,
    }));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(body).toMatchObject({ categorized: 3, uniqueMerchants: 3 });
    expect(body.byCategory).toEqual({
      '카페·간식': { total: '8100', count: 2 },
      식비: { total: '8500', count: 1 },
    });
  });

  it('환불(음수)과 0원 거래를 집계에서 버리지 않는다', async () => {
    scenario.transactions = [
      { merchant: '무신사 스토어', amount: '-12000' },
      { merchant: '무신사 스토어', amount: '30000' },
      { merchant: '네이버페이 충전', amount: '0' },
    ];
    classifyMerchants.mockImplementation(classifyAll('쇼핑'));

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.byCategory).toEqual({ 쇼핑: { total: '18000', count: 3 } });
  });

  it('합계가 음수인 카테고리도 그대로 둔다', async () => {
    scenario.transactions = [{ merchant: '쿠팡 와우멤버십', amount: '-4990' }];
    classifyMerchants.mockImplementation(classifyAll('쇼핑'));

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.byCategory).toEqual({ 쇼핑: { total: '-4990', count: 1 } });
  });

  it('분류 부분 실패 건수를 응답에 담는다', async () => {
    scenario.transactions = [{ merchant: '정체불명', amount: '1000' }];
    classifyMerchants.mockResolvedValue({ categories: { 정체불명: '기타' }, unclassified: 1 });

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.unclassified).toBe(1);
  });

  it('같은 명세서를 두 번 분석해도 같은 결과가 나온다 (멱등)', async () => {
    scenario.transactions = manyTransactions();

    const first = await (await post({ statementId: 'stmt-1' })).json();
    const second = await (await post({ statementId: 'stmt-1' })).json();

    expect(second).toEqual(first);
  });

  it('두 번째 분석도 거래를 더 만들지 않는다', async () => {
    scenario.transactions = [{ merchant: '스타벅스', amount: '5600' }];

    await post({ statementId: 'stmt-1' });
    await post({ statementId: 'stmt-1' });

    expect(callsFor('transactions', 'insert')).toHaveLength(0);
  });
});
