import { NextResponse } from 'next/server';

import { userMessage } from '@/lib/errors';
import { merchantKey, uniqueMerchants } from '@/lib/merchants';
import { sumAmounts } from '@/lib/money';
import { isAnalysisRunning, type StatementStatus } from '@/lib/statement-status';
import { createClient } from '@/lib/supabase/server';
import { getAnthropicService } from '@/services/anthropic';
import { MAX_ROWS } from '@/services/csv/parse';
import { isCategory, type Category } from '@/types/category';

/**
 * 분류. 인사이트·이상거래 탐지는 다음 phase에서 이 라우트 뒤에 붙는다 (ADR-015: 한 번의
 * 함수 실행 안에서 완주한다. 큐를 두지 않는다).
 *
 * 소유권을 따로 검사하지 않는다 — 세션 클라이언트로만 읽으므로 남의 명세서는 0건으로 보이고,
 * 그 결과가 404다. 서버에서 user_id를 한 번 더 비교하면 RLS와 두 벌의 규칙이 생긴다.
 */

const MESSAGES = {
  unauthorized: '로그인이 필요합니다.',
  badRequest: '분석할 명세서를 찾을 수 없습니다.',
  notFound: '분석할 거래가 없습니다.',
} as const;

/**
 * 진행 상태로 들어간 지 이만큼 지난 건은 함수 시간 제한으로 멈춘 것으로 보고 재시작을
 * 허용한다. 이 유예가 없으면 타임아웃으로 멈춘 명세서가 영구히 재시도 불가가 된다.
 */
const STALE_MS = 5 * 60 * 1000;

type TransactionRow = { merchant: string; amount: string };

type CategoryTotal = { total: string; count: number };

/** 가맹점명당 1회 UPDATE를 위해, 같은 가맹점의 DB 표기들을 키로 묶는다. */
function groupByMerchant(rows: TransactionRow[]): Map<string, { names: string[]; rows: string[] }> {
  const groups = new Map<string, { names: string[]; rows: string[] }>();

  for (const row of rows) {
    const key = merchantKey(row.merchant);
    const group = groups.get(key) ?? { names: [], rows: [] };

    if (!group.names.includes(row.merchant)) {
      group.names.push(row.merchant);
    }
    group.rows.push(row.amount);
    groups.set(key, group);
  }

  return groups;
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function mark(
  supabase: Db,
  statementId: string,
  status: StatementStatus,
  error: string | null = null,
): Promise<void> {
  await supabase
    .from('statements')
    .update({ status, error, updated_at: new Date().toISOString() })
    .eq('id', statementId);
}

function isStale(updatedAt: string | null): boolean {
  if (!updatedAt) return true;

  return Date.now() - new Date(updatedAt).getTime() > STALE_MS;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: MESSAGES.unauthorized }, { status: 401 });
  }

  let statementId: unknown;
  try {
    ({ statementId } = (await request.json()) as { statementId?: unknown });
  } catch {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }

  if (typeof statementId !== 'string' || statementId === '') {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }

  const { data: statement } = await supabase
    .from('statements')
    .select('status, updated_at')
    .eq('id', statementId)
    .maybeSingle();

  if (!statement) {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 404 });
  }

  const status = statement.status as StatementStatus;

  // 라우트는 멱등이지만 비용은 멱등하지 않다. 재시도를 두 번 누르거나 탭이 둘이면
  // LLM 호출이 두 번 나간다. 이미 돌고 있으면 새로 시작하지 않고 현재 상태만 돌려준다.
  if (isAnalysisRunning(status) && !isStale(statement.updated_at)) {
    return NextResponse.json({ status });
  }

  // numeric을 그냥 select하면 부동소수점 숫자로 돌아온다. ::text 캐스트가 필수다 (types/db.ts).
  const { data: transactions } = await supabase
    .from('transactions')
    .select('merchant, amount::text')
    .eq('statement_id', statementId);

  const rows = (transactions ?? []) as TransactionRow[];
  if (rows.length === 0) {
    return NextResponse.json({ error: MESSAGES.notFound }, { status: 404 });
  }

  if (rows.length > MAX_ROWS) {
    const error = userMessage('TOO_MANY_ROWS', { count: rows.length });
    await mark(supabase, statementId, 'categorize_failed', error);

    return NextResponse.json({ status: 'categorize_failed', error }, { status: 400 });
  }

  // 단계 진입 UPDATE에 "방금 읽은 상태"를 함께 건다. 영향 행이 0이면 그 사이에 다른
  // 요청이 가져간 것이므로 조용히 종료한다. 애플리케이션 변수로 잠그면 서버리스에서
  // 인스턴스마다 따로 논다 — 경합 방어는 DB 수준이어야 한다.
  const { data: claimed } = await supabase
    .from('statements')
    .update({ status: 'categorizing', error: null, updated_at: new Date().toISOString() })
    .eq('id', statementId)
    .eq('status', status)
    .select('id');

  if (!claimed || claimed.length === 0) {
    return NextResponse.json({ status });
  }

  const groups = groupByMerchant(rows);
  const merchants = uniqueMerchants(rows.map((row) => row.merchant));

  // ADR-018: 사용자가 이미 정한 가맹점은 LLM에 보내지 않는다. 규칙이 LLM을 이긴다.
  const { data: ruleRows } = await supabase
    .from('merchant_rules')
    .select('merchant_key, category')
    .in('merchant_key', [...groups.keys()]);

  const resolved = new Map<string, Category>();
  for (const rule of ruleRows ?? []) {
    // 열거형 밖의 값은 무시한다. 규칙 하나가 색상 슬롯 매핑을 깨뜨리게 두지 않는다.
    if (isCategory(rule.category)) {
      resolved.set(rule.merchant_key, rule.category);
    }
  }

  // ADR-006: 거래 건수가 아니라 남은 고유 가맹점 수에 비례해서만 호출한다.
  const toClassify = merchants.filter((merchant) => !resolved.has(merchantKey(merchant)));

  let unclassified = 0;
  if (toClassify.length > 0) {
    try {
      const classification = await getAnthropicService().classifyMerchants(toClassify);
      unclassified = classification.unclassified;

      for (const merchant of toClassify) {
        resolved.set(merchantKey(merchant), classification.categories[merchant]);
      }
    } catch {
      // 거래 원본은 이미 저장되어 있다. 분류 실패가 거래를 버리게 두지 않는다 —
      // 대시보드는 카테고리를 "미분류"로 표시하고 재시도 버튼을 보여준다.
      const error = userMessage('CLASSIFY_FAILED');
      await mark(supabase, statementId, 'categorize_failed', error);

      return NextResponse.json({ status: 'categorize_failed', error }, { status: 502 });
    }
  }

  const byCategory: Record<string, CategoryTotal> = {};
  let categorized = 0;

  for (const [key, group] of groups) {
    const category = resolved.get(key);
    if (!category) continue;

    // 가맹점 하나당 UPDATE 한 번. 거래 건수만큼 보내면 1000건 명세서가 1000왕복이 된다.
    await supabase
      .from('transactions')
      .update({ category })
      .eq('statement_id', statementId)
      .in('merchant', group.names);

    const previous = byCategory[category];
    byCategory[category] = {
      // 금액은 문자열로만 더한다. Number가 끼면 큰 금액에서 합계가 조용히 틀어진다.
      total: sumAmounts(previous ? [previous.total, ...group.rows] : group.rows),
      count: (previous?.count ?? 0) + group.rows.length,
    };
    categorized += group.rows.length;
  }

  // Free는 분류에서 끝난다 (USER_FLOWS 3절: categorized --> ready). Pro 인사이트·탐지가
  // 들어오면 여기서 'analyzing'으로 한 단계 더 가고, 그 뒤에 'ready'가 된다.
  await mark(supabase, statementId, 'ready');

  return NextResponse.json({
    status: 'ready',
    categorized,
    uniqueMerchants: merchants.length,
    byCategory,
    unclassified,
  });
}
