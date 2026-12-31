import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import InsightList from './InsightList';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ status: 'ready' }) }));

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockClear();
  fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ status: 'ready' }) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
  vi.unstubAllGlobals();
});

const LINES = ['구독에 월 3만원이 나가고 있습니다.', '식비가 전체의 절반입니다.', '세 번째 문장.'];

describe('InsightList — Free', () => {
  it('문장을 렌더하지 않고 업그레이드 안내를 보여준다', () => {
    render(<InsightList statementId="stmt-1" plan="free" lines={LINES} />);

    for (const line of LINES) {
      expect(screen.queryByText(line)).toBeNull();
    }
    expect(screen.getByRole('link', { name: /업그레이드/ })).toHaveAttribute('href', '/settings');
  });

  // 가짜 문장을 흐리게 깔아두지 않는다. 생성하지 않은 결과를 있는 것처럼 보여주는 일이고,
  // 블러를 위해 실제로 생성하면 비용만 나간다.
  it('문장을 숨기는 방식으로 깔아두지 않는다', () => {
    const { container } = render(<InsightList statementId="stmt-1" plan="free" lines={LINES} />);

    expect(container.textContent).not.toContain('구독에 월 3만원');
    expect(container.querySelector('[class*="blur"]')).toBeNull();
  });

  it('무엇을 제공하는지 한 줄로 알린다', () => {
    render(<InsightList statementId="stmt-1" plan="free" lines={null} />);

    expect(screen.getByText(/Pro/)).toBeInTheDocument();
  });
});

describe('InsightList — Pro', () => {
  it('문장을 목록으로 보여준다', () => {
    render(<InsightList statementId="stmt-1" plan="pro" lines={LINES} />);

    for (const line of LINES) {
      expect(screen.getByText(line)).toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: /업그레이드/ })).toBeNull();
  });

  it('아직 생성되지 않았으면 빈 상태 한 줄을 보여준다', () => {
    render(<InsightList statementId="stmt-1" plan="pro" lines={null} />);

    expect(screen.getByText(/아직/)).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('문장이 0개여도 빈 상태로 떨어진다', () => {
    render(<InsightList statementId="stmt-1" plan="pro" lines={[]} />);

    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('InsightList — 장식', () => {
  it('AI 배지를 붙이지 않는다', () => {
    const { container } = render(<InsightList statementId="stmt-1" plan="pro" lines={LINES} />);

    expect(container.textContent).not.toMatch(/AI|Powered/i);
  });
});

// ---------------------------------------------------------------------------
// 재분석 안내 — 수정은 집계에 즉시 반영되지만 인사이트·탐지는 예전 분류 기준이다 (S9)
// ---------------------------------------------------------------------------

describe('InsightList — 재분석', () => {
  it('Pro에게는 안내 한 줄과 재분석 버튼을 상시 보여준다', () => {
    render(<InsightList statementId="stmt-1" plan="pro" lines={null} />);

    expect(screen.getByText('분류를 수정하면 다시 분석해야 반영됩니다.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 분석' })).toBeInTheDocument();
  });

  it('Free에게는 영역 자체가 잠겨 있으므로 띄우지 않는다', () => {
    render(<InsightList statementId="stmt-1" plan="free" lines={null} />);

    expect(screen.queryByText(/다시 분석/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('누르면 기존 분석 라우트를 그대로 호출하고 화면을 다시 그린다', async () => {
    render(<InsightList statementId="stmt-1" plan="pro" lines={LINES} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다시 분석' }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe('/api/analyze');
    expect(JSON.parse(init.body)).toEqual({ statementId: 'stmt-1' });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('실패하면 한 줄로 알리고 화면을 다시 그리지 않는다', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));

    render(<InsightList statementId="stmt-1" plan="pro" lines={LINES} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다시 분석' }));
    });

    expect(screen.getByRole('status')).toHaveTextContent(/다시 분석하지 못했습니다/);
    expect(refresh).not.toHaveBeenCalled();
  });
});
