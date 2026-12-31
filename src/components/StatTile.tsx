import { CATEGORY_BG } from '@/lib/category-color';
import type { Category } from '@/types/category';

/**
 * 단일 수치 타일. 막대 1개짜리 차트로 만들지 않는다 — 숫자 자체가 차트다.
 *
 * 값에는 잉크 색만 쓴다. 카테고리를 가리켜야 하면 숫자에 색을 입히지 말고 옆에 작은
 * 색 마크를 둔다.
 *
 * 증감(델타)을 받지 않는다. 비교 대상인 전월 데이터가 아직 없으므로(월별 추이는 Phase 1)
 * 여기서 만들어낼 수 있는 증감은 없다.
 */
export default function StatTile({
  label,
  value,
  hint,
  hero = false,
  markCategory,
}: {
  label: string;
  value: string;
  hint?: string;
  /** 대시보드 머리의 대표 숫자. 서체는 그대로 시스템 sans다. */
  hero?: boolean;
  markCategory?: Category;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-6">
      <p className="text-sm font-medium text-ink-muted">{label}</p>
      <p
        className={
          hero ? 'text-5xl font-semibold tracking-tight' : 'text-2xl font-semibold'
        }
      >
        {markCategory && (
          <span
            aria-hidden="true"
            className={`mr-2 inline-block h-2 w-2 rounded-sm align-middle ${CATEGORY_BG[markCategory]}`}
          />
        )}
        {value}
      </p>
      {hint && <p className="text-sm tabular-nums text-ink-secondary">{hint}</p>}
    </div>
  );
}
