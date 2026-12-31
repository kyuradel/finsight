import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DAILY_UPLOAD_LIMIT } from '@/lib/rate-limit';

// ---------------------------------------------------------------------------
// 목 — Supabase 세션 클라이언트와 Anthropic 서비스
// ---------------------------------------------------------------------------

type Op = { name: string; args: unknown[] };
type Call = { table: string; ops: Op[] };

type Scenario = {
  user: { id: string } | null;
  uploadEvents: { created_at: string }[];
};

const scenario: Scenario = { user: { id: 'user-1' }, uploadEvents: [] };
const calls: Call[] = [];

function resolve(table: string, ops: Op[]): unknown {
  const names = ops.map((op) => op.name);

  if (table === 'upload_events') {
    return names.includes('insert')
      ? { data: null, error: null }
      : { data: scenario.uploadEvents, error: null };
  }
  if (table === 'statements' && names.includes('insert')) {
    return { data: { id: 'stmt-1' }, error: null };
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

const mapColumns = vi.fn();
vi.mock('@/services/anthropic', () => ({ getAnthropicService: () => ({ mapColumns }) }));

const { POST } = await import('@/app/api/statements/route');

// ---------------------------------------------------------------------------
// 헬퍼
// ---------------------------------------------------------------------------

const HEADER_LINE = '이용일자,가맹점명,이용금액';

function csv(...rows: string[]): string {
  return [HEADER_LINE, ...rows].join('\n');
}

function post(body: string | File, options: { mapping?: unknown; headers?: HeadersInit } = {}) {
  const form = new FormData();
  form.set('file', typeof body === 'string' ? new File([body], 'statement.csv') : body);
  if (options.mapping !== undefined) {
    form.set('mapping', JSON.stringify(options.mapping));
  }

  return POST({
    headers: new Headers(options.headers),
    formData: async () => form,
  } as unknown as Request);
}

function opsFor(table: string, op: string): Op[] {
  return calls
    .filter((call) => call.table === table)
    .flatMap((call) => call.ops.filter((candidate) => candidate.name === op));
}

function insertedTransactions(): Record<string, string>[] {
  const insert = opsFor('transactions', 'insert')[0];
  return (insert?.args[0] ?? []) as Record<string, string>[];
}

function statementUpdates(): Record<string, unknown>[] {
  return opsFor('statements', 'update').map((op) => op.args[0] as Record<string, unknown>);
}

beforeEach(() => {
  calls.length = 0;
  scenario.user = { id: 'user-1' };
  scenario.uploadEvents = [];
  mapColumns.mockReset();
  mapColumns.mockResolvedValue({ date: 0, merchant: 1, amount: 2 });
});

// ---------------------------------------------------------------------------
// 거부 경로
// ---------------------------------------------------------------------------

describe('POST /api/statements — 거부', () => {
  it('비로그인은 401', async () => {
    scenario.user = null;

    expect((await post(csv('2026-01-03,스타벅스,5600'))).status).toBe(401);
  });

  it('CSV가 아니면 400', async () => {
    const response = await post(new File(['내용'], 'statement.xlsx'));

    expect(response.status).toBe(400);
    expect(calls.some((call) => call.table === 'statements')).toBe(false);
  });

  it('Content-Length가 5MB를 넘으면 본문을 읽기 전에 400', async () => {
    const formData = vi.fn();
    const response = await POST({
      headers: new Headers({ 'content-length': String(6 * 1024 * 1024) }),
      formData,
    } as unknown as Request);

    expect(response.status).toBe(400);
    expect(formData).not.toHaveBeenCalled();
  });

  it('파일 크기가 5MB를 넘으면 400', async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.csv');

    expect((await post(big)).status).toBe(400);
  });

  it('24시간 상한을 넘으면 429', async () => {
    scenario.uploadEvents = Array.from({ length: DAILY_UPLOAD_LIMIT + 1 }, () => ({
      created_at: new Date().toISOString(),
    }));

    const response = await post(csv('2026-01-03,스타벅스,5600'));

    expect(response.status).toBe(429);
  });

  it('429로 거부될 때 statements 행을 만들지 않는다', async () => {
    scenario.uploadEvents = Array.from({ length: DAILY_UPLOAD_LIMIT + 1 }, () => ({
      created_at: new Date().toISOString(),
    }));

    await post(csv('2026-01-03,스타벅스,5600'));

    expect(calls.some((call) => call.table === 'statements')).toBe(false);
  });

  it('상한은 statements가 아니라 upload_events를 센다', async () => {
    await post(csv('2026-01-03,스타벅스,5600'));

    // 기록을 먼저 넣고 그 테이블을 센다. 명세서를 전부 지워도 집계가 줄지 않는다.
    expect(opsFor('upload_events', 'insert')).toHaveLength(1);
    expect(opsFor('upload_events', 'select')).toHaveLength(1);
    expect(opsFor('statements', 'select').filter((op) => op.args[1] !== undefined)).toHaveLength(0);
  });

  it('mapping을 직접 보낸 재제출도 사용량에 기록한다', async () => {
    await post(csv('2026-01-03,스타벅스,5600'), { mapping: { date: 0, merchant: 1, amount: 2 } });

    expect(opsFor('upload_events', 'insert')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 상태 기계
// ---------------------------------------------------------------------------

describe('POST /api/statements — 상태 전이', () => {
  it('파싱 실패는 parse_failed로 남는다', async () => {
    const response = await post('안내문입니다\n또 다른 안내문입니다\n');

    expect(response.status).toBe(400);
    expect(statementUpdates()).toContainEqual(
      expect.objectContaining({ status: 'parse_failed' }),
    );
  });

  it('매핑 실패는 mapping_failed로 남고 헤더를 돌려준다', async () => {
    mapColumns.mockRejectedValue(new Error('MAPPING_FAILED'));

    const response = await post(csv('2026-01-03,스타벅스,5600'));
    const body = await response.json();

    expect(statementUpdates()).toContainEqual(
      expect.objectContaining({ status: 'mapping_failed' }),
    );
    expect(body.headers).toEqual(['이용일자', '가맹점명', '이용금액']);
  });

  it('유효 행이 0건이면 400과 매핑·헤더를 돌려준다', async () => {
    const response = await post(csv('합계,,', '소계,,'));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.mapping).toEqual({ date: 0, merchant: 1, amount: 2 });
    expect(body.headers).toHaveLength(3);
    expect(statementUpdates()).toContainEqual(
      expect.objectContaining({ status: 'no_valid_rows' }),
    );
  });

  it('성공하면 mapped로 끝난다', async () => {
    const response = await post(csv('2026-01-03,스타벅스,5600'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ statementId: 'stmt-1', status: 'mapped', inserted: 1, skipped: 0 });
    expect(statementUpdates()).toContainEqual(
      expect.objectContaining({
        status: 'mapped',
        period_start: '2026-01-03',
        period_end: '2026-01-03',
        column_mapping: { date: 0, merchant: 1, amount: 2 },
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 행 처리
// ---------------------------------------------------------------------------

describe('POST /api/statements — 행 처리', () => {
  it('mapping이 오면 LLM을 호출하지 않는다', async () => {
    await post(csv('2026-01-03,스타벅스,5600'), { mapping: { date: 0, merchant: 1, amount: 2 } });

    expect(mapColumns).not.toHaveBeenCalled();
  });

  it('LLM에는 샘플 3행까지만 넘긴다', async () => {
    await post(
      csv(
        '2026-01-03,스타벅스,5600',
        '2026-01-04,이마트24,3200',
        '2026-01-05,김밥천국,7000',
        '2026-01-06,네번째,1000',
      ),
    );

    expect(mapColumns.mock.calls[0][1]).toHaveLength(3);
  });

  it('깨진 행 하나로 업로드 전체를 실패시키지 않는다', async () => {
    const response = await post(
      csv('2026-01-03,스타벅스,5600', '날짜아님,이마트24,금액아님', '2026-01-05,김밥천국,7000'),
    );
    const body = await response.json();

    expect(body).toMatchObject({ inserted: 2, skipped: 1 });
  });

  it('1990년 이전과 1년 뒤 이후 날짜를 건너뛴다', async () => {
    const response = await post(
      csv('1989-12-31,옛날가게,1000', '2099-01-01,미래가게,1000', '2026-01-05,김밥천국,7000'),
    );
    const body = await response.json();

    expect(body).toMatchObject({ inserted: 1, skipped: 2 });
    expect(insertedTransactions()[0].merchant).toBe('김밥천국');
  });

  it('환불(음수)과 0원 거래는 버리지 않는다', async () => {
    const response = await post(
      csv('2026-01-03,스타벅스,"(12,000)"', '2026-01-04,포인트충전,0'),
    );
    const body = await response.json();

    expect(body).toMatchObject({ inserted: 2, skipped: 0 });
    expect(insertedTransactions().map((row) => row.amount)).toEqual(['-12000', '0']);
  });

  it('원본 문자열을 raw_* 컬럼에 그대로 담는다', async () => {
    await post(csv('2026/01/03,스타벅스 강남점,"5,600원"'));

    expect(insertedTransactions()[0]).toMatchObject({
      txn_date: '2026-01-03',
      amount: '5600',
      raw_date: '2026/01/03',
      raw_merchant: '스타벅스 강남점',
      raw_amount: '5,600원',
      category: null,
    });
  });

  it('기간은 유효 행의 최소·최대 날짜다', async () => {
    await post(csv('2026-01-20,가게A,1000', '2026-01-03,가게B,2000', '2026-02-11,가게C,3000'));

    expect(statementUpdates()).toContainEqual(
      expect.objectContaining({ period_start: '2026-01-03', period_end: '2026-02-11' }),
    );
  });
});
