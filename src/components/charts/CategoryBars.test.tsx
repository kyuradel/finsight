import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { CategorySummaryRow } from '@/lib/category-summary';
import type { Category } from '@/types/category';

import CategoryBars from './CategoryBars';

function row(category: Category, total: string, share: number): CategorySummaryRow {
  return { category, total, count: 1, share };
}

function bar(category: Category): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-category="${category}"]`);
  if (!found) throw new Error(`no bar for ${category}`);

  return found;
}

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
});

describe('CategoryBars — 직접 라벨 (완화 규칙)', () => {
  it('모든 막대에 카테고리명과 금액 라벨이 붙는다', () => {
    const rows = [
      row('교통', '30000', 30),
      row('쇼핑', '20000', 20),
      row('주거·통신', '10000', 10),
    ];

    render(<CategoryBars rows={rows} />);

    for (const entry of rows) {
      expect(screen.getByText(entry.category)).toBeInTheDocument();
    }
    expect(screen.getByText('30,000원')).toBeInTheDocument();
    expect(screen.getByText('20,000원')).toBeInTheDocument();
    expect(screen.getByText('10,000원')).toBeInTheDocument();
  });

  it('라벨을 잘라내지 않는다 — overflow hidden을 쓰지 않는다', () => {
    render(<CategoryBars rows={[row('주거·통신', '10000', 10)]} />);

    const label = screen.getByText('주거·통신');
    expect(label.className).not.toContain('overflow-hidden');
    expect(label.className).not.toContain('truncate');
  });
});

describe('CategoryBars — 색은 순위를 따르지 않는다', () => {
  it('카테고리마다 고정 슬롯 색을 쓴다', () => {
    render(<CategoryBars rows={[row('교통', '30000', 30), row('식비', '20000', 20)]} />);

    // 1등이라고 슬롯 1색을 칠하지 않는다.
    expect(bar('교통').className).toContain('bg-cat-transit');
    expect(bar('식비').className).toContain('bg-cat-food');
  });
});

describe('CategoryBars — 음수와 0', () => {
  it('음수 카테고리도 라벨과 실제 금액은 남기고 막대 폭만 0으로 그린다', () => {
    render(<CategoryBars rows={[row('식비', '100000', 100), row('쇼핑', '-70000', 0)]} />);

    expect(screen.getByText('-70,000원')).toBeInTheDocument();
    expect(bar('쇼핑').style.width).toBe('0%');
  });

  it('어떤 막대도 음수 폭을 갖지 않는다', () => {
    render(<CategoryBars rows={[row('식비', '100000', 100), row('쇼핑', '-70000', 0)]} />);

    for (const mark of document.querySelectorAll<HTMLElement>('[data-category]')) {
      expect(Number.parseFloat(mark.style.width)).toBeGreaterThanOrEqual(0);
    }
  });

  it('비중이 전부 0이어도 NaN 폭이 나오지 않는다', () => {
    render(<CategoryBars rows={[row('식비', '0', 0), row('교통', '0', 0)]} />);

    expect(bar('식비').style.width).toBe('0%');
    expect(bar('교통').style.width).toBe('0%');
  });
});

describe('CategoryBars — 툴팁', () => {
  it('막대마다 카테고리명·금액·비중 툴팁을 단다', () => {
    render(<CategoryBars rows={[row('식비', '50000', 50)]} />);

    expect(screen.getByTitle('식비 50,000원 (50.0%)')).toBeInTheDocument();
  });
});
