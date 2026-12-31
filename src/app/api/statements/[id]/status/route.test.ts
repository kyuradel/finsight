import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// 목 — Supabase 세션 클라이언트
// ---------------------------------------------------------------------------

type Op = { name: string; args: unknown[] };
type Call = { table: string; ops: Op[] };

type Scenario = {
  user: { id: string } | null;
  statement: Record<string, unknown> | null;
  inserted: number;
  categorized: number;
};

const scenario: Scenario = {
  user: { id: 'user-1' },
  statement: null,
  inserted: 0,
  categorized: 0,
};
const calls: Call[] = [];

function resolve(table: string, ops: Op[]): unknown {
  if (table === 'statements') {
    return { data: scenario.statement, error: null };
  }
  if (table === 'transactions') {
    // category is not null 조건이 붙은 쪽이 분류된 건수다.
    const filtered = ops.some((op) => op.name === 'not');
    return { count: filtered ? scenario.categorized : scenario.inserted, error: null };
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

const { GET } = await import('@/app/api/statements/[id]/status/route');

function get(id = 'stmt-1') {
  return GET({} as Request, { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  calls.length = 0;
  scenario.user = { id: 'user-1' };
  scenario.statement = {
    status: 'categorizing',
    error: null,
    skipped_rows: 2,
    column_mapping: { date: 0, merchant: 1, amount: 2 },
    csv_headers: ['이용일자', '가맹점명', '이용금액'],
  };
  scenario.inserted = 10;
  scenario.categorized = 4;
});

describe('GET /api/statements/[id]/status', () => {
  it('비로그인은 401', async () => {
    scenario.user = null;

    expect((await get()).status).toBe(401);
  });

  it('없는 id는 404 — RLS가 소유권을 보장하므로 남의 명세서도 여기로 떨어진다', async () => {
    scenario.statement = null;

    expect((await get('stmt-없음')).status).toBe(404);
  });

  it('상태와 진행 건수를 그대로 돌려준다', async () => {
    const body = await (await get()).json();

    expect(body).toEqual({
      status: 'categorizing',
      error: null,
      counts: { inserted: 10, skipped: 2, categorized: 4 },
      mapping: { date: 0, merchant: 1, amount: 2 },
      headers: ['이용일자', '가맹점명', '이용금액'],
    });
  });

  it('실패 문장은 statements.error에서 온다', async () => {
    scenario.statement = {
      ...scenario.statement,
      status: 'categorize_failed',
      error: '거래를 분류하지 못했습니다. 거래 내역은 그대로 있으니 다시 시도해 주세요.',
    };

    const body = await (await get()).json();

    expect(body.status).toBe('categorize_failed');
    expect(body.error).toContain('다시 시도해');
  });

  it('매핑 전이면 mapping과 headers는 null이다', async () => {
    scenario.statement = {
      status: 'parsing',
      error: null,
      skipped_rows: 0,
      column_mapping: null,
      csv_headers: null,
    };

    const body = await (await get()).json();

    expect(body).toMatchObject({ status: 'parsing', mapping: null, headers: null });
  });

  it('거래 전체를 읽지 않는다 — 폴링 대상이므로 건수만 센다', async () => {
    await get();

    for (const call of calls.filter((candidate) => candidate.table === 'transactions')) {
      const select = call.ops.find((op) => op.name === 'select');
      expect(select?.args[1]).toMatchObject({ count: 'exact', head: true });
    }
  });

  it('업로드 상한을 걸지 않는다 — 폴링이 상한을 먹으면 정상 사용이 막힌다', async () => {
    await get();

    expect(calls.some((call) => call.table === 'upload_events')).toBe(false);
  });
});
