import { CATEGORY_BG } from '@/lib/category-color';
import type { CategorySummaryRow } from '@/lib/category-summary';
import { formatKRW } from '@/lib/format';

/**
 * 카테고리 비중을 한 줄로 보여주는 가로 스택 바 (part-to-whole).
 * 도넛·파이를 쓰지 않는 이유는 8개 카테고리의 근접한 값을 비교할 수 없기 때문이다.
 *
 * 차트 라이브러리를 쓰지 않는다 (ADR-012). 세그먼트 간 2px 표면 간격, 바 양 끝단만
 * 4px 라운드 같은 마크 규격을 맞추는 코드가 직접 구현보다 길어진다.
 */

export default function CategoryShareBar({ rows }: { rows: CategorySummaryRow[] }) {
  // 비중 0(환불이 더 많거나 0원)은 길이 0이다. 세그먼트로 남기면 간격만 쌓여 바가 끊겨 보인다.
  const segments = rows.filter((row) => row.share > 0);

  return (
    <div className="space-y-4">
      {/* 세그먼트 사이는 표면색 2px로 띄운다. 테두리를 그려 분리하지 않는다. */}
      <div className="flex h-7 items-stretch gap-[2px]">
        {segments.map((row, index) => (
          <div
            key={row.category}
            // 히트 영역은 마크(12px)보다 크게 잡는다 — 바 전체 높이가 툴팁 대상이다.
            className="flex items-center"
            // 폭은 flex 분배로 준다. 퍼센트 폭에 간격을 더하면 합이 컨테이너를 넘친다.
            style={{ flexGrow: row.share, flexBasis: 0 }}
            data-share={row.share}
            title={`${row.category} ${formatKRW(row.total)} (${row.share.toFixed(1)}%)`}
          >
            <div
              data-category={row.category}
              className={[
                'h-3 w-full',
                CATEGORY_BG[row.category],
                // 데이터 끝단만 라운드. 내부 세그먼트는 각지게 둔다.
                index === 0 ? 'rounded-l-[4px]' : '',
                index === segments.length - 1 ? 'rounded-r-[4px]' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          </div>
        ))}
      </div>

      {/* 시리즈가 2개 이상이므로 범례는 항상 둔다. 색은 마크로만, 텍스트는 잉크 색이다. */}
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {rows.map((row) => (
          <li key={row.category} className="flex items-center gap-2 text-sm text-ink-secondary">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-sm ${CATEGORY_BG[row.category]}`}
            />
            <span>{row.category}</span>
            <span className="tabular-nums">{formatKRW(row.total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
