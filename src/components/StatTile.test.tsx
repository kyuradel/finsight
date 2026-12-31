import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import StatTile from './StatTile';

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
});

describe('StatTile', () => {
  it('라벨과 값을 보여준다', () => {
    render(<StatTile label="총 지출" value="1,234,567원" hero />);

    expect(screen.getByText('총 지출')).toBeInTheDocument();
    expect(screen.getByText('1,234,567원')).toBeInTheDocument();
  });

  it('카테고리를 가리킬 때도 숫자에 색을 입히지 않고 마크만 둔다', () => {
    const { container } = render(
      <StatTile label="최다 지출 카테고리" value="식비" hint="420,000원" markCategory="식비" />,
    );

    expect(container.querySelector('.bg-cat-food')).toBeInTheDocument();
    // 값 문단 자체에는 카테고리 색이 걸리지 않는다.
    expect(screen.getByText('420,000원')).toBeInTheDocument();
    expect(container.querySelector('p.text-cat-food')).toBeNull();
  });

  // 전월 비교 데이터가 없으므로 증감을 표시할 수단 자체를 두지 않는다.
  it('델타(증감)를 렌더하지 않는다', () => {
    const { container } = render(<StatTile label="총 지출" value="1,234,567원" hero />);

    expect(container.textContent).not.toMatch(/[+−↑↓]|전월|지난달|%/);
    expect(container.querySelector('[class*="delta"]')).toBeNull();
  });
});
