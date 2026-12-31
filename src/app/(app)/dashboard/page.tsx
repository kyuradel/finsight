import Link from 'next/link';

import AnalysisProgress from '@/components/AnalysisProgress';
import AnomalyPanel, { type AnomalyView } from '@/components/AnomalyPanel';
import CategoryBars from '@/components/charts/CategoryBars';
import CategoryShareBar from '@/components/charts/CategoryShareBar';
import CategoryTable from '@/components/CategoryTable';
import InsightList from '@/components/InsightList';
import StatTile from '@/components/StatTile';
import TransactionList, { type TransactionRow } from '@/components/TransactionList';
import { summarizeByCategory } from '@/lib/category-summary';
import { can } from '@/lib/entitlements';
import { formatKRW } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { isCategory } from '@/types/category';
import type { Plan, Statement } from '@/types/db';

/**
 * 조회 레이어. 서버에서 Supabase를 직접 읽어 렌더한다 — 클라이언트 캐시 라이브러리를
 * 두지 않고, 명세서 전환도 쿼리 파라미터 링크로만 한다.
 *
 * 분석을 여기서 돌리지 않는다. 화면은 statements.status와 이미 적재된 거래를 읽을 뿐이다.
 */

type StatementRow = Pick<Statement, 'id' | 'filename' | 'status' | 'period_start' | 'period_end'>;

/** numeric은 ::text로 받는다. 그냥 select하면 부동소수점으로 돌아온다 (types/db.ts). */
type RawTransaction = {
  id: string;
  txn_date: string;
  merchant: string;
  amount: string;
  category: string | null;
};

/** payload는 jsonb다. 저장 당시의 모양을 믿지 않고 문자열 문장만 꺼낸다. */
function readInsightLines(payload: unknown): string[] | null {
  const lines = (payload as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) return null;

  const cleaned = lines.filter((line): line is string => typeof line === 'string');

  return cleaned.length > 0 ? cleaned : null;
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** 같은 이유로 탐지 결과도 모양을 검사한 뒤 꺼낸다. 깨진 항목은 통째로 버린다. */
function readAnomalyView(payload: unknown): AnomalyView | null {
  if (payload === null || typeof payload !== 'object') return null;

  const { duplicates, outliers, descriptions } = payload as Record<string, unknown>;

  return {
    duplicates: (Array.isArray(duplicates) ? duplicates : []).flatMap((item) => {
      const { merchant, amount, transactionIds, dates } = (item ?? {}) as Record<string, unknown>;
      if (typeof merchant !== 'string' || typeof amount !== 'string') return [];

      return [
        {
          merchant,
          amount,
          transactionIds: readStrings(transactionIds),
          dates: readStrings(dates),
        },
      ];
    }),
    outliers: (Array.isArray(outliers) ? outliers : []).flatMap((item) => {
      const { id, merchant, amount, multiple } = (item ?? {}) as Record<string, unknown>;
      if (typeof id !== 'string' || typeof merchant !== 'string') return [];
      if (typeof amount !== 'string' || typeof multiple !== 'string') return [];

      return [{ id, merchant, amount, multiple }];
    }),
    descriptions: readStrings(descriptions),
  };
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ statement?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // (app)/layout.tsx 가드가 이미 막는다. 타입을 좁히기 위한 분기다.
  if (!user) return null;

  const [{ data: statementRows }, { data: profile }] = await Promise.all([
    supabase
      .from('statements')
      .select('id, filename, status, period_start, period_end')
      .order('created_at', { ascending: false }),
    supabase.from('profiles').select('plan').eq('id', user.id).maybeSingle(),
  ]);

  const statements = (statementRows ?? []) as StatementRow[];

  // 빈 상태 ①: 명세서 0건. 이 사용자는 원래 /upload로 착지하므로 직접 들어온 경우다.
  // 가짜 샘플 차트를 보여주지 않는다 — 할 일이 하나뿐일 때는 그 화면으로 보낸다.
  if (statements.length === 0) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">대시보드</h1>
        <p className="text-sm leading-relaxed text-ink-secondary">
          아직 올린 명세서가 없습니다. 카드사에서 받은 CSV를 올리면 거래를 분류해 보여드립니다.
        </p>
        <Link
          href="/upload"
          className="inline-block rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
        >
          명세서 올리기
        </Link>
      </section>
    );
  }

  const { statement: requested } = await searchParams;
  // 목록에 없는 id는 이 사용자의 것이 아니거나 지워진 것이다(RLS). 최신 명세서로 떨어진다.
  const selected = statements.find((statement) => statement.id === requested) ?? statements[0];

  // 분류·요약은 Free에도 전부 제공되므로 차트·표에는 요금제 분기가 없다 (PRD 요금제 표).
  // plan이 갈라놓는 것은 진행 화면의 단계 표시와 인사이트 영역뿐이고, 그 판정은
  // lib/entitlements.can이 한다.
  const plan: Plan = profile?.plan === 'pro' ? 'pro' : 'free';

  const period =
    selected.period_start && selected.period_end
      ? `${selected.period_start} ~ ${selected.period_end}`
      : null;

  const header = (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">대시보드</h1>
      <p className="text-sm text-ink-secondary">
        {selected.filename}
        {period && <span className="ml-3 tabular-nums text-ink-muted">{period}</span>}
      </p>
      {statements.length > 1 && (
        <nav className="flex flex-wrap gap-x-4 gap-y-2">
          {statements.map((statement) => (
            <Link
              key={statement.id}
              href={`/dashboard?statement=${statement.id}`}
              aria-current={statement.id === selected.id ? 'page' : undefined}
              className={
                statement.id === selected.id
                  ? 'text-sm text-ink-primary'
                  : 'text-sm text-ink-muted transition-colors duration-150 hover:text-ink-secondary'
              }
            >
              {statement.filename}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );

  // 빈 상태 ②: 분석이 끝나지 않았다. 진행 화면은 1-analysis-engine/step3에서 만든 것을
  // 그대로 쓴다. categorize_failed는 예외다 — 거래 원본이 이미 저장되어 있으므로 목록을
  // 숨기지 않고 차트 자리에만 재시도를 둔다 (docs/USER_FLOWS.md 3절).
  if (selected.status !== 'ready' && selected.status !== 'categorize_failed') {
    return (
      <section className="space-y-8">
        {header}
        {/* 상태의 정본은 statements.status이고 진행 화면이 마운트 직후 그것을 읽는다.
            초기값을 여기서 따로 만들면 같은 모양이 두 벌이 된다. */}
        <AnalysisProgress statementId={selected.id} plan={plan} />
      </section>
    );
  }

  const [{ data: transactionRows }, insight, anomaly] = await Promise.all([
    supabase
      .from('transactions')
      .select('id, txn_date, merchant, amount::text, category')
      .eq('statement_id', selected.id)
      // date-only 문자열이라 사전순 정렬이 곧 날짜순이다. Date로 바꾸지 않는다.
      .order('txn_date', { ascending: false })
      .order('created_at', { ascending: false }),
    // Free에게는 읽지도 않는다. 보여주지 않을 문장을 가져올 이유가 없다.
    can(plan, 'insights')
      ? supabase
          .from('analyses')
          .select('payload')
          .eq('statement_id', selected.id)
          .eq('kind', 'insight')
          .maybeSingle()
      : Promise.resolve({ data: null }),
    can(plan, 'anomaly')
      ? supabase
          .from('analyses')
          .select('payload')
          .eq('statement_id', selected.id)
          .eq('kind', 'anomaly')
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const transactions: TransactionRow[] = ((transactionRows ?? []) as RawTransaction[]).map(
    (row) => ({
      ...row,
      // DB 값도 열거형 문을 지난다. 범위 밖 값 하나가 색상 슬롯 매핑을 깨뜨리게 두지 않는다.
      category: isCategory(row.category) ? row.category : null,
    }),
  );

  const summary = summarizeByCategory(transactions);

  // 빈 상태 ③: 분석은 끝났는데 카테고리가 하나도 붙지 않았다 (categorize_failed 경로).
  const needsCategorize = summary.rows.length === 0;

  return (
    <section className="space-y-8">
      {header}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label="총 지출" value={formatKRW(summary.total)} hero />
        <StatTile label="거래 건수" value={`${summary.transactionCount}건`} />
        <StatTile
          label="최다 지출 카테고리"
          value={summary.topCategory?.category ?? '—'}
          hint={summary.topCategory ? formatKRW(summary.topCategory.total) : undefined}
          markCategory={summary.topCategory?.category}
        />
      </div>

      {needsCategorize ? (
        <>
          <p className="text-sm leading-relaxed text-ink-secondary">
            거래는 모두 저장되어 있지만 카테고리를 붙이지 못했습니다. 분류를 다시 시도하면 차트가
            채워집니다.
          </p>
          <AnalysisProgress statementId={selected.id} plan={plan} />
        </>
      ) : (
        <>
          {summary.chartable ? (
            <>
              <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
                <h2 className="text-sm font-medium text-ink-muted">카테고리별 지출 비중</h2>
                <CategoryShareBar rows={summary.rows} />
              </div>

              <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
                <h2 className="text-sm font-medium text-ink-muted">카테고리별 금액</h2>
                <CategoryBars rows={summary.rows} />
                {summary.negativeCount > 0 && (
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    환불이 더 많은 카테고리 {summary.negativeCount}개는 막대에 표시되지 않습니다.
                    표 보기에서 실제 금액을 확인할 수 있습니다.
                  </p>
                )}
                {summary.uncategorizedCount > 0 && (
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    미분류 거래 {summary.uncategorizedCount}건은 차트에 포함되지 않습니다.
                  </p>
                )}
              </div>
            </>
          ) : (
            // 분모가 0이면 비중을 계산하지 않는다. 0으로 나눈 자리를 0%로 채우는 대신
            // 차트를 접고 한 줄로 알린다 — 표 보기에는 실제 금액이 그대로 남는다.
            <div className="rounded-lg border border-border bg-surface p-6">
              <p className="text-sm leading-relaxed text-ink-secondary">
                집계할 지출이 없습니다.
              </p>
            </div>
          )}

          <CategoryTable rows={summary.rows} />
        </>
      )}

      {/* 전환은 결과를 본 직후에 일어난다 (USER_FLOWS H4). 잠긴 영역도 차트와 표 바로
          뒤, 자기 데이터를 다 본 자리에 둔다. */}
      <InsightList
        plan={plan}
        lines={readInsightLines(insight.data?.payload)}
        statementId={selected.id}
      />

      <AnomalyPanel plan={plan} findings={readAnomalyView(anomaly.data?.payload ?? null)} />

      <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
        <h2 className="text-sm font-medium text-ink-muted">거래 내역</h2>
        <TransactionList transactions={transactions} statementId={selected.id} />
      </div>
    </section>
  );
}
