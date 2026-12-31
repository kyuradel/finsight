import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * 진행 상태 폴링 대상. 2초 간격으로 들어오므로 가볍게 유지한다.
 *
 * 업로드 상한(src/lib/rate-limit.ts)을 여기 걸지 않는다 — 폴링이 하루 20건을
 * 먹어치워 정상 사용이 막힌다.
 *
 * 소유권은 RLS가 보장한다. 남의 명세서는 보이지 않는 행이므로 0건이 되고, 그게 404다.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  }

  const { data: statement } = await supabase
    .from('statements')
    .select('status, error, skipped_rows, column_mapping, csv_headers')
    .eq('id', id)
    .maybeSingle();

  if (!statement) {
    return NextResponse.json({ error: '명세서를 찾을 수 없습니다.' }, { status: 404 });
  }

  // 거래를 전부 읽으면 2,000건짜리 명세서에서 폴링 한 번이 2,000행을 끌어온다. 건수만 센다.
  const { count: inserted } = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('statement_id', id);

  const { count: categorized } = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('statement_id', id)
    .not('category', 'is', null);

  return NextResponse.json({
    status: statement.status,
    // 화면은 이 문장을 그대로 출력한다. 프론트에서 문구를 새로 만들지 않는다.
    error: statement.error,
    counts: {
      inserted: inserted ?? 0,
      skipped: statement.skipped_rows ?? 0,
      categorized: categorized ?? 0,
    },
    mapping: statement.column_mapping,
    headers: statement.csv_headers,
  });
}
