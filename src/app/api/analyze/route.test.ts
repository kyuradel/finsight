import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// 목 — Supabase 세션 클라이언트와 Anthropic 서비스
// ---------------------------------------------------------------------------

type Op = { name: string; args: unknown[] };
type Call = { table: string; ops: Op[] };

type Row = { id: string; txn_date: string; merchant: string; amount: string };

/** 거래 한 건. 탐지가 보는 것은 id·날짜·가맹점·금액뿐이다. */
function row(merchant: string, amount: string, date = '2026-11-03', id = merchant + amount): Row {
  return { id, txn_date: date, merchant, amount };
}

type Statement = {
  status: string;
  updated_at: string;
  period_start: string | null;
  period_end: string | null;
};

type Scenario = {
  user: { id: string } | null;
  statement: Statement | null;
  /** 조건부 UPDATE가 행을 잡았는지. false면 다른 요청이 먼저 가져간 것이다. */
  claimed: boolean;
  transactions: Row[];
  rules: { merchant_key: string; category: string }[];
  profile: { plan: string } | null;
};

function freshStatement(status = 'mapped'): Statement {
  return {
    status,
    updated_at: new Date().toISOString(),
    period_start: '2026-11-01',
    period_end: '2026-11-30',
  };
}

const scenario: Scenario = {
  user: { id: 'user-1' },
  statement: freshStatement(),
  claimed: true,
  transactions: [],
  rules: [],
  profile: { plan: 'free' },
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
  if (table === 'profiles') {
    return { data: scenario.profile, error: null };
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
const generateInsights = vi.fn();
const describeAnomalies = vi.fn();
vi.mock('@/services/anthropic', () => ({
  getAnthropicService: () => ({ classifyMerchants, generateInsights, describeAnomalies }),
}));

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
  return Array.from({ length: 1000 }, (_, index) =>
    row(`가맹점${index % 50}`, '1000', '2026-11-03', `t${index}`),
  );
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
  scenario.statement = freshStatement();
  scenario.claimed = true;
  scenario.transactions = [];
  scenario.rules = [];
  scenario.profile = { plan: 'free' };
  classifyMerchants.mockReset();
  classifyMerchants.mockImplementation(classifyAll('기타'));
  generateInsights.mockReset();
  generateInsights.mockResolvedValue(['문장1', '문장2', '문장3']);
  describeAnomalies.mockReset();
  describeAnomalies.mockImplementation(async () => []);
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
    scenario.statement = { ...freshStatement('analyzing'), updated_at: minutesAgo(1) };
    scenario.transactions = [row('스타벅스', '5600')];

    const response = await post({ statementId: 'stmt-1' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'analyzing' });
    expect(classifyMerchants).not.toHaveBeenCalled();
  });

  it('이미 categorizing이어도 마찬가지다', async () => {
    scenario.statement = { ...freshStatement('categorizing'), updated_at: minutesAgo(2) };
    scenario.transactions = [row('스타벅스', '5600')];

    await post({ statementId: 'stmt-1' });

    expect(classifyMerchants).not.toHaveBeenCalled();
  });

  it('진행 상태로 들어간 지 5분이 지났으면 재시작을 허용한다', async () => {
    scenario.statement = { ...freshStatement('categorizing'), updated_at: minutesAgo(6) };
    scenario.transactions = [row('스타벅스', '5600')];

    const response = await post({ statementId: 'stmt-1' });

    expect(response.status).toBe(200);
    expect(classifyMerchants).toHaveBeenCalledTimes(1);
  });

  it('단계 진입 UPDATE에 방금 읽은 상태 조건을 함께 건다', async () => {
    scenario.transactions = [row('스타벅스', '5600')];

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
    scenario.transactions = [row('스타벅스', '5600')];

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
    scenario.transactions = [row('스타벅스', '5600')];

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(statementUpdates().map((update) => update.status)).toEqual(['categorizing', 'ready']);
    expect(body.status).toBe('ready');
  });

  it('상태를 바꿀 때마다 updated_at을 갱신한다', async () => {
    scenario.transactions = [row('스타벅스', '5600')];

    await post({ statementId: 'stmt-1' });

    for (const update of statementUpdates()) {
      expect(update.updated_at).toEqual(expect.any(String));
    }
  });

  it('분류가 실패하면 categorize_failed로 남고 거래는 건드리지 않는다', async () => {
    scenario.transactions = [row('스타벅스', '5600')];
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
    scenario.transactions = Array.from({ length: 2001 }, (_, index) =>
      row(`가맹점${index}`, '1000', '2026-11-03', `t${index}`),
    );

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
    scenario.transactions = [row('스타벅스', '5600')];

    await post({ statementId: 'stmt-1' });

    const update = callsFor('transactions', 'update')[0];
    expect(argsOf(update, 'eq')).toEqual(['statement_id', 'stmt-1']);
  });

  it('공백·대소문자만 다른 이름은 한 번만 분류한다', async () => {
    scenario.transactions = [
      row('GS25 역삼점', '3200'),
      row('gs25  역삼점', '1800'),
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
      row('스타벅스 강남점', '5600'),
      row('김밥천국', '8500'),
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
    scenario.transactions = [row('CU  테헤란로점', '4500')];
    scenario.rules = [{ merchant_key: 'cu 테헤란로점', category: '쇼핑' }];

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(classifyMerchants).not.toHaveBeenCalled();
    expect(body.byCategory).toEqual({ 쇼핑: { total: '4500', count: 1 } });
  });

  it('규칙에 알 수 없는 카테고리가 들어있으면 무시하고 LLM에 보낸다', async () => {
    scenario.transactions = [row('스타벅스', '5600')];
    scenario.rules = [{ merchant_key: '스타벅스', category: '반려동물' }];
    classifyMerchants.mockImplementation(classifyAll('카페·간식'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(classifyMerchants.mock.calls[0][0]).toEqual(['스타벅스']);
    expect(body.byCategory).toEqual({ '카페·간식': { total: '5600', count: 1 } });
  });

  it('모든 가맹점이 규칙에 있으면 LLM을 호출하지 않는다', async () => {
    scenario.transactions = [row('넷플릭스', '17000')];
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
      row('스타벅스', '5600'),
      row('메가커피', '2500'),
      row('김밥천국', '8500'),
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
      row('무신사 스토어', '-12000'),
      row('무신사 스토어', '30000'),
      row('네이버페이 충전', '0'),
    ];
    classifyMerchants.mockImplementation(classifyAll('쇼핑'));

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.byCategory).toEqual({ 쇼핑: { total: '18000', count: 3 } });
  });

  it('합계가 음수인 카테고리도 그대로 둔다', async () => {
    scenario.transactions = [row('쿠팡 와우멤버십', '-4990')];
    classifyMerchants.mockImplementation(classifyAll('쇼핑'));

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.byCategory).toEqual({ 쇼핑: { total: '-4990', count: 1 } });
  });

  it('분류 부분 실패 건수를 응답에 담는다', async () => {
    scenario.transactions = [row('정체불명', '1000')];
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
    scenario.transactions = [row('스타벅스', '5600')];

    await post({ statementId: 'stmt-1' });
    await post({ statementId: 'stmt-1' });

    expect(callsFor('transactions', 'insert')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 인사이트 — 요금제 차단은 서버에서 (CLAUDE.md CRITICAL)
// ---------------------------------------------------------------------------

const PURCHASES: Row[] = [
  row('스타벅스', '5600'),
  row('스타벅스', '4500'),
  row('김밥천국', '8500'),
];

/** 같은 가맹점·같은 금액이 2일 간격으로 2건. 중복 결제 의심 1건이 나오는 입력이다. */
const DUPLICATE_PURCHASES: Row[] = [
  row('배달의민족', '23000', '2026-11-03', 'd1'),
  row('배달의민족', '23000', '2026-11-05', 'd2'),
  row('김밥천국', '8500', '2026-11-06', 'k1'),
];

/** analyses에 쓰인 payload들. kind가 둘이므로 종류별로 걸러 본다. */
function analysisUpserts(kind: string): Record<string, unknown>[] {
  return callsFor('analyses', 'upsert')
    .map((call) => argsOf(call, 'upsert')[0] as Record<string, unknown>)
    .filter((payload) => payload.kind === kind);
}

describe('POST /api/analyze — Free', () => {
  it('인사이트를 생성하지 않고 분류 결과를 정상 응답한다', async () => {
    scenario.transactions = PURCHASES;
    classifyMerchants.mockImplementation(classifyAll('카페·간식'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(generateInsights).not.toHaveBeenCalled();
    expect(body.status).toBe('ready');
    expect(body.byCategory).toEqual({ '카페·간식': { total: '18600', count: 3 } });
  });

  it('분석 단계(analyzing)를 거치지 않고 ready로 끝난다', async () => {
    scenario.transactions = PURCHASES;

    await post({ statementId: 'stmt-1' });

    expect(statementUpdates().map((update) => update.status)).toEqual(['categorizing', 'ready']);
  });

  it('analyses에 아무것도 쓰지 않는다', async () => {
    scenario.transactions = PURCHASES;

    await post({ statementId: 'stmt-1' });

    expect(calls.filter((call) => call.table === 'analyses')).toHaveLength(0);
  });

  // UI에서 영역을 잠그는 것은 안내다. 차단은 여기서 한다 (CLAUDE.md CRITICAL).
  it('이상 거래 탐지와 설명을 수행하지 않는다', async () => {
    scenario.transactions = DUPLICATE_PURCHASES;

    await post({ statementId: 'stmt-1' });

    expect(describeAnomalies).not.toHaveBeenCalled();
    expect(callsFor('analyses', 'upsert')).toHaveLength(0);
  });

  it('알 수 없는 plan은 Free로 닫는다', async () => {
    scenario.profile = { plan: 'enterprise' };
    scenario.transactions = PURCHASES;

    await post({ statementId: 'stmt-1' });

    expect(generateInsights).not.toHaveBeenCalled();
  });

  it('profiles 행이 없어도 분류는 끝까지 간다', async () => {
    scenario.profile = null;
    scenario.transactions = PURCHASES;

    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(body.status).toBe('ready');
    expect(generateInsights).not.toHaveBeenCalled();
  });
});

describe('POST /api/analyze — Pro 인사이트', () => {
  beforeEach(() => {
    scenario.profile = { plan: 'pro' };
    scenario.transactions = PURCHASES;
    classifyMerchants.mockImplementation(classifyAll('카페·간식'));
  });

  it('categorizing → analyzing → ready로 간다', async () => {
    const body = await (await post({ statementId: 'stmt-1' })).json();

    expect(generateInsights).toHaveBeenCalledTimes(1);
    expect(statementUpdates().map((update) => update.status)).toEqual([
      'categorizing',
      'analyzing',
      'ready',
    ]);
    expect(body.status).toBe('ready');
  });

  it('개별 거래가 아니라 집계와 상위 가맹점만 넘긴다', async () => {
    await post({ statementId: 'stmt-1' });

    const input = generateInsights.mock.calls[0][0];
    expect(Object.keys(input).sort()).toEqual([
      'byCategory',
      'periodEnd',
      'periodStart',
      'topMerchants',
      'totalAmount',
      'transactionCount',
    ]);
    expect(input.totalAmount).toBe('18600');
    expect(input.transactionCount).toBe(3);
    expect(input.periodStart).toBe('2026-11-01');
    expect(input.byCategory).toEqual([{ category: '카페·간식', total: '18600', count: 3 }]);
    // 가맹점은 거래 3건이 아니라 고유 2곳으로 묶여 금액 내림차순으로 간다.
    expect(input.topMerchants).toEqual([
      { merchant: '스타벅스', total: '10100', count: 2 },
      { merchant: '김밥천국', total: '8500', count: 1 },
    ]);
  });

  it('결과를 kind=insight 한 행으로 저장한다', async () => {
    await post({ statementId: 'stmt-1' });

    expect(analysisUpserts('insight')).toEqual([
      {
        statement_id: 'stmt-1',
        user_id: 'user-1',
        kind: 'insight',
        payload: { lines: ['문장1', '문장2', '문장3'] },
      },
    ]);
  });

  it('두 번 분석해도 행을 더 만들지 않는다', async () => {
    await post({ statementId: 'stmt-1' });
    await post({ statementId: 'stmt-1' });

    expect(analysisUpserts('insight')).toHaveLength(2);
    // INSERT로 쌓지 않는다. 같은 (statement_id, kind)를 덮어써야 1행이 유지된다.
    expect(callsFor('analyses', 'insert')).toHaveLength(0);
    for (const call of callsFor('analyses', 'upsert')) {
      expect(argsOf(call, 'upsert')[1]).toEqual({ onConflict: 'statement_id,kind' });
    }
  });

  it('인사이트가 실패해도 분류 결과는 그대로 돌려준다', async () => {
    generateInsights.mockRejectedValue(new Error('INSIGHT_FAILED'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe('insight_failed');
    expect(body.byCategory).toEqual({ '카페·간식': { total: '18600', count: 3 } });
    expect(body.error).toContain('분류 결과는');
    expect(statementUpdates().map((update) => update.status)).toEqual([
      'categorizing',
      'analyzing',
      'insight_failed',
    ]);
    expect(callsFor('analyses', 'upsert')).toHaveLength(0);
  });

  it('분류가 실패하면 인사이트로 넘어가지 않는다', async () => {
    classifyMerchants.mockRejectedValue(new Error('CLASSIFY_FAILED'));

    await post({ statementId: 'stmt-1' });

    expect(generateInsights).not.toHaveBeenCalled();
  });

  it('기간을 모르면 빈 문자열로 넘긴다', async () => {
    scenario.statement = { ...freshStatement(), period_start: null, period_end: null };

    await post({ statementId: 'stmt-1' });

    expect(generateInsights.mock.calls[0][0]).toMatchObject({ periodStart: '', periodEnd: '' });
  });
});

// ---------------------------------------------------------------------------
// Pro 이상 거래 탐지 — 판정은 코드가 하고 LLM은 설명만 쓴다 (ADR-017)
// ---------------------------------------------------------------------------

describe('POST /api/analyze — Pro 이상 거래', () => {
  beforeEach(() => {
    scenario.profile = { plan: 'pro' };
    scenario.transactions = DUPLICATE_PURCHASES;
    classifyMerchants.mockImplementation(classifyAll('식비'));
    // 항목 하나에 문장 하나. 서비스 구현이 지키는 계약을 목에서도 지킨다.
    describeAnomalies.mockImplementation(
      async ({ duplicates, outliers }: { duplicates: unknown[]; outliers: unknown[] }) =>
        [...duplicates, ...outliers].map((_, index) => `설명${index + 1}`),
    );
  });

  it('탐지 결과를 kind=anomaly 한 행으로 저장한다', async () => {
    await post({ statementId: 'stmt-1' });

    expect(analysisUpserts('anomaly')).toEqual([
      {
        statement_id: 'stmt-1',
        user_id: 'user-1',
        kind: 'anomaly',
        payload: {
          duplicates: [
            {
              merchant: '배달의민족',
              amount: '23000',
              transactionIds: ['d1', 'd2'],
              dates: ['2026-11-03', '2026-11-05'],
            },
          ],
          outliers: [],
          descriptions: ['설명1'],
        },
      },
    ]);
  });

  it('두 번 분석해도 anomaly 행은 1개로 유지된다', async () => {
    await post({ statementId: 'stmt-1' });
    await post({ statementId: 'stmt-1' });

    expect(analysisUpserts('anomaly')).toHaveLength(2);
    expect(callsFor('analyses', 'insert')).toHaveLength(0);
    for (const call of callsFor('analyses', 'upsert')) {
      expect(argsOf(call, 'upsert')[1]).toEqual({ onConflict: 'statement_id,kind' });
    }
  });

  // 판정이 이미 끝났으므로 설명 호출에 거래 배열을 넘길 자리가 없다.
  it('설명 호출에는 탐지 결과만 넘긴다', async () => {
    await post({ statementId: 'stmt-1' });

    const input = describeAnomalies.mock.calls[0][0];
    expect(Object.keys(input).sort()).toEqual(['duplicates', 'outliers']);
    expect(JSON.stringify(input)).not.toContain('김밥천국');
  });

  it('설명 생성이 실패해도 200이고 탐지 결과는 저장된다', async () => {
    describeAnomalies.mockRejectedValue(new Error('ANOMALY_FAILED'));

    const response = await post({ statementId: 'stmt-1' });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe('ready');

    const [saved] = analysisUpserts('anomaly');
    const payload = saved.payload as { duplicates: unknown[]; descriptions: string[] };
    expect(payload.duplicates).toHaveLength(1);
    // 기본 문장이 자리를 메운다. 설명이 비어 경고가 사라지면 안 된다.
    expect(payload.descriptions[0]).toContain('배달의민족');
  });

  it('탐지 결과가 0건이어도 검사했다는 사실을 남긴다', async () => {
    scenario.transactions = PURCHASES;

    await post({ statementId: 'stmt-1' });

    expect(analysisUpserts('anomaly')[0].payload).toEqual({
      duplicates: [],
      outliers: [],
      descriptions: [],
    });
  });

  it('인사이트가 실패하면 탐지로 넘어가지 않는다', async () => {
    generateInsights.mockRejectedValue(new Error('INSIGHT_FAILED'));

    await post({ statementId: 'stmt-1' });

    expect(describeAnomalies).not.toHaveBeenCalled();
    expect(analysisUpserts('anomaly')).toHaveLength(0);
  });

  it('분류가 실패하면 탐지로 넘어가지 않는다', async () => {
    classifyMerchants.mockRejectedValue(new Error('CLASSIFY_FAILED'));

    await post({ statementId: 'stmt-1' });

    expect(describeAnomalies).not.toHaveBeenCalled();
  });
});
