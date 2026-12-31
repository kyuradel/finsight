import Link from 'next/link';

import type { DuplicateGroup, OutlierTxn } from '@/lib/anomaly';
import { can } from '@/lib/entitlements';
import { formatKRW } from '@/lib/format';
import type { Plan } from '@/types/db';

/**
 * Pro 전용 이상 거래 탐지 (ADR-017). 판정은 이미 lib/anomaly가 끝냈고, 여기는 결과를
 * 읽기만 한다 — 화면에서 다시 계산하지 않는다.
 *
 * 잠금은 안내일 뿐 차단이 아니다. 차단은 /api/analyze가 can()으로 한다.
 *
 * 경고색(#fab219)은 라이트 모드에서 표면 대비 1.79:1이라 글자색으로 쓰면 읽히지 않는다.
 * 색은 삼각형 마크의 채움에만 쓰고, 테두리는 잉크 색이라 색을 못 봐도 모양이 남는다.
 * 그리고 색 단독으로 의미를 전달하지 않도록 마크 옆에 항상 라벨을 붙인다.
 */

export type AnomalyView = {
  duplicates: DuplicateGroup[];
  outliers: OutlierTxn[];
  /** `[...duplicates, ...outliers]`와 같은 순서. 모자라면 그 자리는 비워 둔다. */
  descriptions: string[];
};

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
      <h2 className="text-sm font-medium text-ink-muted">이상 거래</h2>
      {children}
    </div>
  );
}

function WarningMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      strokeWidth={1.5}
      className="mt-0.5 h-4 w-4 shrink-0 fill-warn stroke-current"
    >
      <path d="M8 2.5 14.5 13.5h-13z" strokeLinejoin="round" />
    </svg>
  );
}

function Finding({
  label,
  description,
  detail,
  dates,
}: {
  label: string;
  description?: string;
  detail: string;
  dates?: string;
}) {
  return (
    <li className="flex items-start gap-2">
      <WarningMark />
      <div className="space-y-1">
        <p className="text-sm font-medium">{label}</p>
        {description && <p className="text-sm leading-relaxed text-ink-secondary">{description}</p>}
        <p className="text-sm tabular-nums text-ink-muted">{detail}</p>
        {dates && <p className="text-sm tabular-nums text-ink-muted">{dates}</p>}
      </div>
    </li>
  );
}

export default function AnomalyPanel({
  plan,
  findings,
}: {
  plan: Plan;
  findings: AnomalyView | null;
}) {
  if (!can(plan, 'anomaly')) {
    return (
      <Card>
        {/* 없는 결과를 흐리게 깔아두지 않는다 (InsightList와 같은 이유). */}
        <p className="text-sm leading-relaxed text-ink-secondary">
          Pro에서는 중복 결제로 보이는 묶음과 평소보다 큰 금액을 찾아 알려 드립니다.
        </p>
        <Link
          href="/settings"
          className="inline-block rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
        >
          업그레이드
        </Link>
      </Card>
    );
  }

  const duplicates = findings?.duplicates ?? [];
  const outliers = findings?.outliers ?? [];
  const descriptions = findings?.descriptions ?? [];

  // 0건이어도 카드를 숨기지 않는다. 검사했다는 사실 자체가 정보다 (USER_FLOWS 6절).
  if (duplicates.length === 0 && outliers.length === 0) {
    return (
      <Card>
        <p className="text-sm leading-relaxed text-ink-secondary">
          이상 거래가 발견되지 않았습니다.
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <ul className="space-y-4">
        {duplicates.map((group, index) => (
          <Finding
            key={group.transactionIds.join(',')}
            label="중복 결제 의심"
            description={descriptions[index]}
            detail={`${group.merchant} · ${formatKRW(group.amount)} · ${group.transactionIds.length}건`}
            dates={group.dates.join(', ')}
          />
        ))}
        {outliers.map((outlier, index) => (
          <Finding
            key={outlier.id}
            label="금액 이상치"
            description={descriptions[duplicates.length + index]}
            detail={`${outlier.merchant} · ${formatKRW(outlier.amount)} · 중앙값의 ${outlier.multiple}배`}
          />
        ))}
      </ul>
    </Card>
  );
}
