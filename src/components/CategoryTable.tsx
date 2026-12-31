import { CATEGORY_BG } from '@/lib/category-color';
import type { CategorySummaryRow } from '@/lib/category-summary';
import { formatKRW } from '@/lib/format';

/**
 * 표 보기. 장식이 아니라 색각 이상·흑백 인쇄·대비 미달 상황에서 데이터에 닿는 유일한
 * 경로다 (S10). 그래서 차트가 음수를 길이 0으로 그려도 여기서는 실제 값을 보여준다 —
 * 차트에서 뺐다고 숫자까지 감추면 합계가 맞지 않아 보인다.
 *
 * 토글은 details/summary로 둔다. 여닫기 하나에 클라이언트 컴포넌트를 만들 이유가 없다.
 */
export default function CategoryTable({ rows }: { rows: CategorySummaryRow[] }) {
  return (
    <details className="rounded-lg border border-border bg-surface p-6">
      <summary className="cursor-pointer text-sm font-medium text-ink-muted">표로 보기</summary>
      <table className="mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-border text-ink-muted">
            <th scope="col" className="py-2 text-left font-medium">
              카테고리
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              금액
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              건수
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              비중
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.category} className="border-b border-border last:border-0">
              <th scope="row" className="py-2 text-left font-normal text-ink-secondary">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-sm ${CATEGORY_BG[row.category]}`}
                  />
                  {row.category}
                </span>
              </th>
              <td className="py-2 text-right tabular-nums text-ink-secondary">
                {formatKRW(row.total)}
              </td>
              <td className="py-2 text-right tabular-nums text-ink-secondary">{row.count}</td>
              <td className="py-2 text-right tabular-nums text-ink-secondary">
                {row.share.toFixed(1)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
