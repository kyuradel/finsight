import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import InsightList from './InsightList';

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
});

const LINES = ['구독에 월 3만원이 나가고 있습니다.', '식비가 전체의 절반입니다.', '세 번째 문장.'];

describe('InsightList — Free', () => {
  it('문장을 렌더하지 않고 업그레이드 안내를 보여준다', () => {
    render(<InsightList plan="free" lines={LINES} />);

    for (const line of LINES) {
      expect(screen.queryByText(line)).toBeNull();
    }
    expect(screen.getByRole('link', { name: /업그레이드/ })).toHaveAttribute('href', '/settings');
  });

  // 가짜 문장을 흐리게 깔아두지 않는다. 생성하지 않은 결과를 있는 것처럼 보여주는 일이고,
  // 블러를 위해 실제로 생성하면 비용만 나간다.
  it('문장을 숨기는 방식으로 깔아두지 않는다', () => {
    const { container } = render(<InsightList plan="free" lines={LINES} />);

    expect(container.textContent).not.toContain('구독에 월 3만원');
    expect(container.querySelector('[class*="blur"]')).toBeNull();
  });

  it('무엇을 제공하는지 한 줄로 알린다', () => {
    render(<InsightList plan="free" lines={null} />);

    expect(screen.getByText(/Pro/)).toBeInTheDocument();
  });
});

describe('InsightList — Pro', () => {
  it('문장을 목록으로 보여준다', () => {
    render(<InsightList plan="pro" lines={LINES} />);

    for (const line of LINES) {
      expect(screen.getByText(line)).toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: /업그레이드/ })).toBeNull();
  });

  it('아직 생성되지 않았으면 빈 상태 한 줄을 보여준다', () => {
    render(<InsightList plan="pro" lines={null} />);

    expect(screen.getByText(/아직/)).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('문장이 0개여도 빈 상태로 떨어진다', () => {
    render(<InsightList plan="pro" lines={[]} />);

    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('InsightList — 장식', () => {
  it('AI 배지를 붙이지 않는다', () => {
    const { container } = render(<InsightList plan="pro" lines={LINES} />);

    expect(container.textContent).not.toMatch(/AI|Powered/i);
  });
});
