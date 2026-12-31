import { NextResponse } from 'next/server';

import { merchantKey, uniqueMerchants } from '@/lib/merchants';
import { sumAmounts } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { getAnthropicService } from '@/services/anthropic';
import { isCategory, type Category } from '@/types/category';

/**
 * 분류. 인사이트·이상거래 탐지는 다음 step에서 이 라우트 뒤에 붙는다.
 *
 * 소유권을 따로 검사하지 않는다 — 세션 클라이언트로만 읽으므로 남의 명세서는 0건으로 보이고,
 * 그 결과가 404다. 서버에서 user_id를 한 번 더 비교하면 RLS와 두 벌의 규칙이 생긴다.
 */

const MESSAGES = {
  unauthorized: '로그인이 필요합니다.',
  badRequest: '분석할 명세서를 찾을 수 없습니다.',
  notFound: '분석할 거래가 없습니다.',
} as const;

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

  // numeric을 그냥 select하면 부동소수점 숫자로 돌아온다. ::text 캐스트가 필수다 (types/db.ts).
  const { data: transactions } = await supabase
    .from('transactions')
    .select('merchant, amount::text')
    .eq('statement_id', statementId);

  const rows = (transactions ?? []) as TransactionRow[];
  if (rows.length === 0) {
    return NextResponse.json({ error: MESSAGES.notFound }, { status: 404 });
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
    const classification = await getAnthropicService().classifyMerchants(toClassify);
    unclassified = classification.unclassified;

    for (const merchant of toClassify) {
      resolved.set(merchantKey(merchant), classification.categories[merchant]);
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

  return NextResponse.json({
    categorized,
    uniqueMerchants: merchants.length,
    byCategory,
    unclassified,
  });
}
