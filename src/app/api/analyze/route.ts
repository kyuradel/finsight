import { NextResponse } from 'next/server';

import { defaultDescriptions, findDuplicateCharges, findOutliers } from '@/lib/anomaly';
import { can } from '@/lib/entitlements';
import { userMessage } from '@/lib/errors';
import { merchantKey, uniqueMerchants } from '@/lib/merchants';
import { sumAmounts } from '@/lib/money';
import { isAnalysisRunning, type StatementStatus } from '@/lib/statement-status';
import { createClient } from '@/lib/supabase/server';
import { getAnthropicService } from '@/services/anthropic';
import { MAX_ROWS } from '@/services/csv/parse';
import { isCategory, type Category } from '@/types/category';
import type { Plan } from '@/types/db';

/**
 * 분류 → (Pro) 인사이트 → (Pro) 이상 거래 탐지 (ADR-015: 한 번의 함수 실행 안에서
 * 완주한다. 큐를 두지 않는다).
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

/** 탐지(lib/anomaly)가 날짜와 식별자를 쓰므로 분류 때보다 두 컬럼을 더 읽는다. */
type TransactionRow = { id: string; txn_date: string; merchant: string; amount: string };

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

/** 금액 문자열 내림차순. Number로 바꾸면 큰 금액에서 순서가 조용히 틀어진다. */
function byTotalDescending(a: { total: string }, b: { total: string }): number {
  const left = BigInt(a.total);
  const right = BigInt(b.total);

  if (left === right) return 0;
  return left > right ? -1 : 1;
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
    .select('status, updated_at, period_start, period_end')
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
    .select('id, txn_date, merchant, amount::text')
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

  const summary = {
    categorized,
    uniqueMerchants: merchants.length,
    byCategory,
    unclassified,
  };

  // 요금제는 여기서 처음 본다. 분류까지는 Free 기능이므로 plan을 보기 전에 끝난다 —
  // Free 사용자의 분석 요청을 403으로 막지 않는다 (PRD 요금제 표).
  const { data: profile } = await supabase
    .from('profiles')
    .select('plan')
    .eq('id', user.id)
    .maybeSingle();

  // 판정은 lib/entitlements.can 한 곳에서만 한다. 여기서 plan을 직접 비교하지 마라.
  const plan = profile?.plan as Plan;
  const insightsAllowed = can(plan, 'insights');
  const anomalyAllowed = can(plan, 'anomaly');

  if (!insightsAllowed && !anomalyAllowed) {
    // Free는 분류에서 끝난다 (USER_FLOWS 3절: categorized --> ready).
    await mark(supabase, statementId, 'ready');

    return NextResponse.json({ status: 'ready', ...summary });
  }

  await mark(supabase, statementId, 'analyzing');

  if (insightsAllowed) {
    const categoryTotals = Object.entries(byCategory)
      .map(([category, entry]) => ({ category: category as Category, ...entry }))
      .sort(byTotalDescending);

    // 거래가 아니라 가맹점 단위 집계를 넘긴다. 상위 몇 개까지 실제로 전송할지는
    // 서비스 구현이 정한다 (services/anthropic/types.ts InsightInput).
    const merchantTotals = [...groups.values()]
      .map((group) => ({
        merchant: group.names[0],
        total: sumAmounts(group.rows),
        count: group.rows.length,
      }))
      .sort(byTotalDescending);

    let lines: string[];
    try {
      lines = await getAnthropicService().generateInsights({
        byCategory: categoryTotals,
        totalAmount: sumAmounts(rows.map((row) => row.amount)),
        transactionCount: rows.length,
        periodStart: statement.period_start ?? '',
        periodEnd: statement.period_end ?? '',
        topMerchants: merchantTotals,
      });
    } catch {
      // 인사이트 한 번의 실패가 화면 전체를 막지 않는다. 분류 결과는 이미 저장되어 있고,
      // 인사이트 영역만 재시도 상태가 된다 (USER_FLOWS 3절).
      const error = userMessage('INSIGHT_FAILED');
      await mark(supabase, statementId, 'insight_failed', error);

      return NextResponse.json({ status: 'insight_failed', error, ...summary });
    }

    // 호출할 때마다 행을 쌓지 않는다. (statement_id, kind) 유니크 제약이 받는다.
    await supabase.from('analyses').upsert(
      {
        statement_id: statementId,
        user_id: user.id,
        kind: 'insight',
        payload: { lines },
      },
      { onConflict: 'statement_id,kind' },
    );
  }

  if (anomalyAllowed) {
    // 판정은 LLM이 아니라 코드가 한다 (ADR-017). 같은 명세서를 두 번 분석하면 같은
    // 경고가 나와야 하므로, 이 결과는 요청 시점이나 모델 응답에 좌우되지 않는다.
    // 이상치는 같은 카테고리 중앙값 기준이다 (ADR-017). 분류 결과를 거래에 붙여서
    // 넘기지 않으면 전부 한 묶음이 되어 전체 중앙값으로 판정된다.
    const categorized = rows.map((row) => ({
      ...row,
      category: resolved.get(merchantKey(row.merchant)) ?? null,
    }));

    const findings = {
      duplicates: findDuplicateCharges(rows),
      outliers: findOutliers(categorized),
    };

    let descriptions: string[];
    try {
      descriptions = await getAnthropicService().describeAnomalies(findings);
    } catch {
      // 설명이 비어도 탐지 결과 자체는 표시되어야 한다. 문장 생성 한 번의 실패로
      // 이미 확정된 경고를 숨기지 않는다.
      descriptions = defaultDescriptions(findings);
    }

    await supabase.from('analyses').upsert(
      {
        statement_id: statementId,
        user_id: user.id,
        kind: 'anomaly',
        payload: { ...findings, descriptions },
      },
      { onConflict: 'statement_id,kind' },
    );
  }

  await mark(supabase, statementId, 'ready');

  return NextResponse.json({ status: 'ready', ...summary });
}
