import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { CategorySummaryRow } from '@/lib/category-summary';
import type { Category } from '@/types/category';

import CategoryShareBar from './CategoryShareBar';

function row(category: Category, total: string, share: number): CategorySummaryRow {
  return { category, total, count: 1, share };
}

/** 세그먼트 마크. 색 클래스와 폭을 여기서 읽는다. */
function mark(category: Category): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-category="${category}"]`);
  if (!found) throw new Error(`no segment for ${category}`);

  return found;
}

/** 끝단 라운드는 위치를 따르므로, 색 클래스만 떼어 비교한다. */
function color(category: Category): string | undefined {
  return [...mark(category).classList].find((name) => name.startsWith('bg-cat-'));
}

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
});

describe('CategoryShareBar — 색은 순위를 따르지 않는다', () => {
  const rows = [row('식비', '50000', 50), row('쇼핑', '30000', 30), row('교통', '20000', 20)];

  it('정렬 순서가 바뀌어도 카테고리에 적용된 색이 같다', () => {
    render(<CategoryShareBar rows={rows} />);
    const first = { 식비: color('식비'), 쇼핑: color('쇼핑'), 교통: color('교통') };
    cleanup();

    render(<CategoryShareBar rows={[...rows].reverse()} />);

    expect(color('식비')).toBe(first.식비);
    expect(color('쇼핑')).toBe(first.쇼핑);
    expect(color('교통')).toBe(first.교통);
  });

  it('카테고리마다 고정 슬롯 색을 쓴다', () => {
    render(<CategoryShareBar rows={rows} />);

    expect(color('식비')).toBe('bg-cat-food');
    expect(color('쇼핑')).toBe('bg-cat-shopping');
    expect(color('교통')).toBe('bg-cat-transit');
  });
});

describe('CategoryShareBar — 음수와 0', () => {
  it('음수 카테고리는 길이 0이라 세그먼트를 만들지 않고, 폭은 모두 0 이상이다', () => {
    render(
      <CategoryShareBar rows={[row('식비', '100000', 100), row('쇼핑', '-70000', 0)]} />,
    );

    expect(document.querySelector('[data-category="쇼핑"]')).toBeNull();
    for (const segment of document.querySelectorAll<HTMLElement>('[data-share]')) {
      expect(Number(segment.dataset.share)).toBeGreaterThanOrEqual(0);
    }
  });

  it('비중 합이 100%를 넘지 않는다', () => {
    render(
      <CategoryShareBar
        rows={[row('식비', '50000', 33.33), row('쇼핑', '50000', 33.33), row('교통', '50000', 33.33)]}
      />,
    );

    const total = [...document.querySelectorAll<HTMLElement>('[data-share]')].reduce(
      (sum, segment) => sum + Number(segment.dataset.share),
      0,
    );

    expect(total).toBeLessThanOrEqual(100);
  });
});

describe('CategoryShareBar — 범례와 툴팁', () => {
  it('음수 카테고리까지 범례에 이름과 금액을 보여준다', () => {
    render(<CategoryShareBar rows={[row('식비', '100000', 100), row('쇼핑', '-70000', 0)]} />);

    expect(screen.getByText('쇼핑')).toBeInTheDocument();
    expect(screen.getByText('-70,000원')).toBeInTheDocument();
  });

  it('세그먼트에 카테고리명·금액·비중 툴팁을 단다', () => {
    render(<CategoryShareBar rows={[row('식비', '50000', 50)]} />);

    expect(screen.getByTitle('식비 50,000원 (50.0%)')).toBeInTheDocument();
  });
});
