import { NextResponse } from 'next/server';

import { DAILY_UPLOAD_LIMIT, RATE_LIMIT_WINDOW_MS, isOverDailyLimit } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { getAnthropicService } from '@/services/anthropic';
import { validateColumnMapping } from '@/services/anthropic/mapping';
import type { ColumnMapping } from '@/services/anthropic/types';
import { decodeCsv } from '@/services/csv/decode';
import { normalizeAmount, normalizeDate } from '@/services/csv/normalize';
import { parseCsv } from '@/services/csv/parse';
import type { StatementStatus } from '@/types/db';

// 파일은 메모리에서 파싱한 뒤 폐기한다. Storage 버킷을 만들지 않는다 (ADR-016).

const MAX_FILE_BYTES = 5 * 1024 * 1024;

// 날짜 경계. 매핑이 틀려 금액 컬럼을 날짜로 읽으면 2099년 같은 값이 나오고, 그대로 두면
// 차트 축이 무너진다. date-only 문자열끼리 비교한다 — Date로 바꾸면 UTC/KST에서 하루가 밀린다.
const MIN_TXN_DATE = '1990-01-01';

const MESSAGES = {
  unauthorized: '로그인이 필요합니다.',
  notCsv: 'CSV 파일만 올릴 수 있습니다.',
  tooLarge: '파일이 5MB를 넘습니다. 기간을 나눠 다시 받아 주세요.',
  decodeFailed: '파일을 읽을 수 없습니다. 카드사에서 CSV 형식으로 다시 내려받아 주세요.',
  noHeader: '표의 머리글을 찾지 못했습니다. 카드사에서 CSV 형식으로 다시 내려받아 주세요.',
  tooManyRows: '거래가 너무 많습니다. 기간을 나눠 업로드해 주세요.',
  mappingFailed: '컬럼을 자동으로 찾지 못했습니다. 날짜·가맹점·금액 컬럼을 직접 지정해 주세요.',
  invalidMapping: '지정한 컬럼이 올바르지 않습니다. 다시 선택해 주세요.',
  noValidRows: '읽을 수 있는 거래가 없습니다. 컬럼 지정이 맞는지 확인해 주세요.',
  saveFailed: '거래를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

function parseFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'DECODE_FAILED') return MESSAGES.decodeFailed;
  if (code === 'TOO_MANY_ROWS') return MESSAGES.tooManyRows;
  return MESSAGES.noHeader;
}

/** 오늘로부터 1년 뒤. 경계가 1년이라 서버(UTC)와 사용자(KST)의 하루 차이는 판정을 바꾸지 않는다. */
function maxTxnDate(): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');

  return `${now.getUTCFullYear() + 1}-${month}-${day}`;
}

/** 상한에 걸린 사용자가 언제 다시 시도할 수 있는지. 창에서 가장 오래된 기록이 먼저 빠진다. */
function retryHint(oldest: string | undefined): string {
  if (!oldest) return '잠시 후 다시 시도해 주세요.';

  const when = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(new Date(oldest).getTime() + RATE_LIMIT_WINDOW_MS));

  return `${when} 이후에 다시 시도할 수 있습니다.`;
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function markStatement(
  supabase: Db,
  statementId: string,
  status: StatementStatus,
  error: string | null = null,
): Promise<void> {
  // 에러만 던지고 상태를 남기지 않으면 사용자가 새로고침했을 때 화면이 무슨 일이 있었는지 모른다.
  await supabase.from('statements').update({ status, error }).eq('id', statementId);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: MESSAGES.unauthorized }, { status: 401 });
  }

  // 선언된 크기로 먼저 거른다. 전체를 메모리에 올린 다음 재면 상한의 의미가 없다.
  const declaredBytes = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_FILE_BYTES) {
    return NextResponse.json({ error: MESSAGES.tooLarge }, { status: 400 });
  }

  const form = await request.formData();
  const file = form.get('file');

  if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.csv')) {
    return NextResponse.json({ error: MESSAGES.notCsv }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: MESSAGES.tooLarge }, { status: 400 });
  }

  const submittedMapping = form.get('mapping');
  let requestedMapping: unknown = null;
  if (typeof submittedMapping === 'string' && submittedMapping !== '') {
    try {
      requestedMapping = JSON.parse(submittedMapping);
    } catch {
      return NextResponse.json({ error: MESSAGES.invalidMapping }, { status: 400 });
    }
  }

  // 먼저 기록하고 나중에 센다 — 동시 요청 둘이 같은 수를 읽고 둘 다 통과하는 창이 사라진다.
  // 경계에서 과소 허용 쪽으로 기울지만 비용 방어에는 그쪽이 안전하다.
  await supabase.from('upload_events').insert({ user_id: user.id });

  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { data: events } = await supabase
    .from('upload_events')
    .select('created_at')
    .eq('user_id', user.id)
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .limit(DAILY_UPLOAD_LIMIT + 1);

  if (isOverDailyLimit(events?.length ?? 0)) {
    return NextResponse.json(
      { error: `하루 업로드 한도에 도달했습니다. ${retryHint(events?.[0]?.created_at)}` },
      { status: 429 },
    );
  }

  // 행을 먼저 만든다. 상태 기계가 `[*] --> parsing`으로 시작하므로, 행이 없으면
  // 아래의 실패 상태를 기록할 대상이 없다.
  const { data: created, error: createError } = await supabase
    .from('statements')
    .insert({ user_id: user.id, filename: file.name })
    .select('id')
    .single();

  if (createError || !created) {
    return NextResponse.json({ error: MESSAGES.saveFailed }, { status: 500 });
  }
  const statementId: string = created.id;

  let table;
  try {
    table = parseCsv(decodeCsv(Buffer.from(await file.arrayBuffer())));
  } catch (error) {
    const message = parseFailureMessage(error);
    await markStatement(supabase, statementId, 'parse_failed', message);

    return NextResponse.json(
      { statementId, status: 'parse_failed', error: message },
      { status: 400 },
    );
  }

  let mapping: ColumnMapping;
  if (requestedMapping !== null) {
    try {
      mapping = validateColumnMapping(requestedMapping, table.headers.length);
    } catch {
      await markStatement(supabase, statementId, 'mapping_failed', MESSAGES.invalidMapping);

      return NextResponse.json(
        {
          statementId,
          status: 'mapping_failed',
          headers: table.headers,
          error: MESSAGES.invalidMapping,
        },
        { status: 400 },
      );
    }
  } else {
    await markStatement(supabase, statementId, 'mapping');

    try {
      mapping = await getAnthropicService().mapColumns(table.headers, table.rows.slice(0, 3));
    } catch {
      await markStatement(supabase, statementId, 'mapping_failed', MESSAGES.mappingFailed);

      return NextResponse.json(
        {
          statementId,
          status: 'mapping_failed',
          headers: table.headers,
          error: MESSAGES.mappingFailed,
        },
        { status: 422 },
      );
    }
  }

  const latest = maxTxnDate();
  const rows: Record<string, string | null>[] = [];
  let skipped = 0;

  for (const row of table.rows) {
    const rawDate = row[mapping.date] ?? '';
    const rawMerchant = row[mapping.merchant] ?? '';
    const rawAmount = row[mapping.amount] ?? '';

    let txnDate: string;
    let amount: string;
    try {
      txnDate = normalizeDate(rawDate);
      amount = normalizeAmount(rawAmount);
    } catch {
      // 실제 명세서에는 합계 행·안내 행이 섞여 들어온다. 한 행 때문에 전체를 실패시키지 않는다.
      skipped += 1;
      continue;
    }

    if (rawMerchant.trim() === '' || txnDate < MIN_TXN_DATE || txnDate > latest) {
      skipped += 1;
      continue;
    }

    rows.push({
      statement_id: statementId,
      user_id: user.id,
      txn_date: txnDate,
      merchant: rawMerchant.trim(),
      amount,
      category: null, // 분류는 다음 step의 작업이다.
      raw_date: rawDate,
      raw_merchant: rawMerchant,
      raw_amount: rawAmount,
    });
  }

  if (rows.length === 0) {
    await markStatement(supabase, statementId, 'no_valid_rows', MESSAGES.noValidRows);

    return NextResponse.json(
      {
        statementId,
        status: 'no_valid_rows',
        mapping,
        headers: table.headers,
        inserted: 0,
        skipped,
        error: MESSAGES.noValidRows,
      },
      { status: 400 },
    );
  }

  const { error: insertError } = await supabase.from('transactions').insert(rows);
  if (insertError) {
    await markStatement(supabase, statementId, 'parsing', MESSAGES.saveFailed);

    return NextResponse.json({ error: MESSAGES.saveFailed }, { status: 500 });
  }

  const dates = rows.map((row) => row.txn_date as string).sort();

  await supabase
    .from('statements')
    .update({
      status: 'mapped',
      error: null,
      column_mapping: mapping,
      period_start: dates[0],
      period_end: dates[dates.length - 1],
    })
    .eq('id', statementId);

  return NextResponse.json({
    statementId,
    status: 'mapped',
    mapping,
    headers: table.headers,
    inserted: rows.length,
    skipped,
  });
}
