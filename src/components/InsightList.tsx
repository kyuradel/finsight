import Link from 'next/link';

import ReanalyzeButton from '@/components/ReanalyzeButton';
import { can } from '@/lib/entitlements';
import type { Plan } from '@/types/db';

/**
 * Pro 전용 자연어 인사이트. 사용자가 Pro를 사는 유일한 순간은 자기 데이터의 분류 결과를
 * 본 직후이므로(USER_FLOWS H4), 잠긴 상태도 결과 화면의 같은 자리에 둔다.
 *
 * 잠금은 안내일 뿐 차단이 아니다. 차단은 /api/analyze가 can()으로 한다 — 이 컴포넌트를
 * 지워도 Free 사용자에게 인사이트가 생성되지 않아야 한다.
 */
export default function InsightList({
  plan,
  lines,
  statementId,
}: {
  plan: Plan;
  lines: string[] | null;
  statementId: string;
}) {
  if (!can(plan, 'insights')) {
    return (
      <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
        <h2 className="text-sm font-medium text-ink-muted">인사이트</h2>
        {/* 없는 문장을 흐리게 깔아두지 않는다. 생성하지 않은 결과를 있는 것처럼 보여주는
            일이고, 블러를 위해 실제로 생성하면 비용만 나간다. */}
        <p className="text-sm leading-relaxed text-ink-secondary">
          Pro에서는 이 명세서의 지출을 읽어 눈여겨볼 지점을 문장으로 정리해 드립니다.
        </p>
        <Link
          href="/settings"
          className="inline-block rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
        >
          업그레이드
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
      <h2 className="text-sm font-medium text-ink-muted">인사이트</h2>
      {lines && lines.length > 0 ? (
        <ul className="list-disc space-y-3 pl-5">
          {lines.map((line) => (
            <li key={line} className="text-sm leading-relaxed text-ink-secondary">
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm leading-relaxed text-ink-secondary">아직 만들어진 인사이트가 없습니다.</p>
      )}
      {/* Free에게는 이 영역 자체가 잠겨 있으므로 띄우지 않는다 (위 분기에서 끝난다). */}
      <ReanalyzeButton statementId={statementId} />
    </div>
  );
}
