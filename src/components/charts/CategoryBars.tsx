import { CATEGORY_BG } from '@/lib/category-color';
import type { CategorySummaryRow } from '@/lib/category-summary';
import { formatKRW } from '@/lib/format';

/**
 * 카테고리별 금액 비교. 가로 막대를 쓰는 이유는 한글 카테고리명이 길어 세로 막대의
 * x축 라벨이 겹치기 때문이다. 정렬은 금액 내림차순이지만 색은 카테고리를 따른다.
 *
 * 카테고리명과 금액을 직접 라벨로 붙이는 것은 선택이 아니라 의무다 — 라이트 모드에서
 * 교통·쇼핑·주거·통신 3색이 표면 대비 3:1 미만이라, 색만으로 식별하게 두면 안 된다
 * (docs/UI_GUIDE.md 완화 규칙). 라벨을 막대 바깥에 두는 것도 같은 이유다. 막대 안의
 * 글자는 잉크 색으로 쓸 수 없어 규격("라벨은 잉크 색")과 충돌한다.
 */
export default function CategoryBars({ rows }: { rows: CategorySummaryRow[] }) {
  // 최대값을 100%로 놓고 나머지를 비례시킨다. 비중이 전부 0이면 나누지 않는다.
  const max = rows.reduce((largest, row) => Math.max(largest, row.share), 0);

  return (
    <ol className="space-y-[2px]">
      {rows.map((row) => (
        <li
          key={row.category}
          // 히트 영역은 마크보다 크게 — 행 전체가 툴팁 대상이다.
          className="grid grid-cols-[6rem_1fr_auto] items-center gap-x-3 py-1"
          title={`${row.category} ${formatKRW(row.total)} (${row.share.toFixed(1)}%)`}
        >
          <span className="text-sm text-ink-secondary">{row.category}</span>
          <span className="flex h-3 items-center">
            <span
              data-category={row.category}
              // 데이터 끝단만 4px 라운드. 기준선 쪽은 각지게 둔다.
              className={`h-3 rounded-r-[4px] ${CATEGORY_BG[row.category]}`}
              style={{ width: `${max > 0 ? (row.share / max) * 100 : 0}%` }}
            />
          </span>
          <span className="text-sm tabular-nums text-ink-secondary">{formatKRW(row.total)}</span>
        </li>
      ))}
    </ol>
  );
}
