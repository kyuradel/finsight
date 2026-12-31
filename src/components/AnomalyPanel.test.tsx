import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import AnomalyPanel, { type AnomalyView } from './AnomalyPanel';

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
});

const FINDINGS: AnomalyView = {
  duplicates: [
    {
      merchant: '배달의민족',
      amount: '23000',
      transactionIds: ['d1', 'd2'],
      dates: ['2026-11-03', '2026-11-05'],
    },
  ],
  outliers: [{ id: 'big', merchant: '가구점', amount: '880000', multiple: '8.0' }],
  descriptions: [
    '배달의민족에서 23,000원이 2일 사이에 2번 결제되었습니다.',
    '가구점 880,000원은 이 명세서 중앙값의 8.0배입니다.',
  ],
};

const EMPTY: AnomalyView = { duplicates: [], outliers: [], descriptions: [] };

describe('AnomalyPanel — Free', () => {
  it('탐지 결과를 렌더하지 않고 업그레이드 안내를 보여준다', () => {
    render(<AnomalyPanel plan="free" findings={FINDINGS} />);

    expect(screen.queryByText(/배달의민족/)).toBeNull();
    expect(screen.queryByText(/880,000원/)).toBeNull();
    expect(screen.getByRole('link', { name: /업그레이드/ })).toHaveAttribute('href', '/settings');
  });

  // 가짜 결과를 흐리게 깔아두지 않는다. InsightList와 같은 이유다.
  it('결과를 숨기는 방식으로 깔아두지 않는다', () => {
    const { container } = render(<AnomalyPanel plan="free" findings={FINDINGS} />);

    expect(container.textContent).not.toContain('가구점');
    expect(container.querySelector('[class*="blur"]')).toBeNull();
  });
});

describe('AnomalyPanel — Pro 결과 없음', () => {
  it('0건이면 발견되지 않았다고 알린다 — 카드를 숨기지 않는다', () => {
    render(<AnomalyPanel plan="pro" findings={EMPTY} />);

    expect(screen.getByText('이상 거래가 발견되지 않았습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('아직 분석되지 않았어도 같은 안내를 보여준다', () => {
    render(<AnomalyPanel plan="pro" findings={null} />);

    expect(screen.getByText('이상 거래가 발견되지 않았습니다.')).toBeInTheDocument();
  });
});

describe('AnomalyPanel — Pro 결과 있음', () => {
  it('중복 결제 묶음을 라벨·설명·거래와 함께 보여준다', () => {
    render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(screen.getByText('중복 결제 의심')).toBeInTheDocument();
    expect(screen.getByText(FINDINGS.descriptions[0])).toBeInTheDocument();
    expect(screen.getByText('배달의민족 · 23,000원 · 2건')).toBeInTheDocument();
    expect(screen.getByText('2026-11-03, 2026-11-05')).toBeInTheDocument();
  });

  it('금액 이상치를 라벨·설명·배수와 함께 보여준다', () => {
    render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(screen.getByText('금액 이상치')).toBeInTheDocument();
    expect(screen.getByText(FINDINGS.descriptions[1])).toBeInTheDocument();
    expect(screen.getByText('가구점 · 880,000원 · 중앙값의 8.0배')).toBeInTheDocument();
  });

  it('설명이 비어도 탐지 결과 자체는 사라지지 않는다', () => {
    render(<AnomalyPanel plan="pro" findings={{ ...FINDINGS, descriptions: [] }} />);

    expect(screen.getByText('중복 결제 의심')).toBeInTheDocument();
    expect(screen.getByText('배달의민족 · 23,000원 · 2건')).toBeInTheDocument();
  });
});

describe('AnomalyPanel — 경고 표시', () => {
  // 경고색은 라이트 모드에서 표면 대비 1.79:1이라 글자색으로 쓰면 읽히지 않는다.
  it('경고색을 텍스트 색으로 쓰지 않는다', () => {
    const { container } = render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(container.querySelector('[class*="text-warn"]')).toBeNull();
  });

  // 색 단독으로 의미를 전달하지 않는다. 마크 옆에 라벨이 항상 붙는다.
  it('마크에 색을 쓰고 라벨을 함께 붙인다', () => {
    const { container } = render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(container.querySelector('[class*="warn"]')).not.toBeNull();
    expect(container.querySelectorAll('svg')).toHaveLength(2);
    expect(screen.getByText('중복 결제 의심')).toBeInTheDocument();
    expect(screen.getByText('금액 이상치')).toBeInTheDocument();
  });

  it('카테고리 슬롯 색을 경고 표시에 쓰지 않는다', () => {
    const { container } = render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(container.querySelector('[class*="cat-"]')).toBeNull();
  });

  it('AI 배지를 붙이지 않는다', () => {
    const { container } = render(<AnomalyPanel plan="pro" findings={FINDINGS} />);

    expect(container.textContent).not.toMatch(/AI|Powered/i);
  });
});
