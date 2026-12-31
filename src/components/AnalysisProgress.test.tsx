import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StatementStatus } from '@/lib/statement-status';

import AnalysisProgress, { type StatementProgress } from './AnalysisProgress';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

let current: StatementProgress;

function payload(
  status: StatementStatus,
  overrides: Partial<StatementProgress> = {},
): StatementProgress {
  return {
    status,
    error: null,
    counts: { inserted: 0, skipped: 0, categorized: 0 },
    mapping: null,
    headers: null,
    ...overrides,
  };
}

const fetchMock = vi.fn(async (input: unknown) => ({
  ok: true,
  json: async () => (String(input).includes('/status') ? current : { status: 'categorizing' }),
}));

function statusCalls(): number {
  return fetchMock.mock.calls.filter((call) => String(call[0]).includes('/status')).length;
}

async function renderProgress(
  props: Partial<Parameters<typeof AnalysisProgress>[0]> = {},
): Promise<void> {
  render(<AnalysisProgress statementId="stmt-1" plan="free" initial={current} {...props} />);
  // 마운트 직후의 상태 조회를 흘려보낸다.
  await act(async () => {});
}

beforeEach(() => {
  current = payload('categorizing');
  push.mockReset();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// 단계 표시
// ---------------------------------------------------------------------------

describe('AnalysisProgress — 단계', () => {
  it('wait 상태면 진행 바와 진행 중 안내를 보여준다', async () => {
    await renderProgress();

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/계속 진행됩니다/)).toBeInTheDocument();
  });

  it('Free에게는 인사이트 단계를 보여주지 않는다 — 일어나지 않을 일이다', async () => {
    await renderProgress({ plan: 'free' });

    expect(screen.getByText('분류')).toBeInTheDocument();
    expect(screen.queryByText('인사이트')).not.toBeInTheDocument();
  });

  it('Pro에게는 인사이트 단계까지 보여준다', async () => {
    await renderProgress({ plan: 'pro' });

    expect(screen.getByText('인사이트')).toBeInTheDocument();
  });

  it('매핑 결과를 한 줄로 보여주되 확인을 요구하지 않는다', async () => {
    current = payload('categorizing', {
      mapping: { date: 0, merchant: 1, amount: 2 },
      headers: ['이용일자', '가맹점명', '이용금액'],
    });

    await renderProgress();

    expect(screen.getByText(/금액 = "이용금액"/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /확인/ })).not.toBeInTheDocument();
  });

  it('불러온 건수와 건너뛴 건수를 보여준다', async () => {
    current = payload('categorizing', { counts: { inserted: 10, skipped: 2, categorized: 0 } });

    await renderProgress();

    expect(screen.getByText(/10건을 불러왔고 2건은 건너뛰었습니다/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// nextAction별 행동
// ---------------------------------------------------------------------------

describe('AnalysisProgress — 행동', () => {
  it('fix_mapping이면 저장된 실패 문장과 컬럼 재지정 경로를 보여준다', async () => {
    current = payload('mapping_failed', { error: '컬럼을 자동으로 찾지 못했습니다.' });

    await renderProgress();

    expect(screen.getByText('컬럼을 자동으로 찾지 못했습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '컬럼 다시 지정하기' })).toHaveAttribute(
      'href',
      '/upload',
    );
  });

  it('reupload면 다시 업로드 경로를 보여준다', async () => {
    current = payload('parse_failed', { error: '파일을 읽을 수 없습니다.' });

    await renderProgress();

    expect(screen.getByText('파일을 읽을 수 없습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '다시 업로드' })).toHaveAttribute('href', '/upload');
  });

  it('retry_analyze면 다시 시도 버튼이 분석을 다시 호출한다', async () => {
    current = payload('categorize_failed', { error: '거래를 분류하지 못했습니다.' });

    await renderProgress();
    fetchMock.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '분석 다시 시도' }));
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/analyze',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('이 탭의 분석 요청이 아직 응답하지 않았으면 mapped여도 재시도를 권하지 않는다', async () => {
    current = payload('mapped');

    await renderProgress({ pending: true });

    expect(screen.queryByRole('button', { name: '분석 다시 시도' })).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('mapped로 멈춰 있으면 기다리게 두지 않고 분석을 시작할 수단을 준다', async () => {
    current = payload('mapped');

    await renderProgress();

    expect(screen.getByRole('button', { name: '분석 다시 시도' })).toBeInTheDocument();
  });

  it('ready면 보던 명세서의 대시보드로 보낸다', async () => {
    current = payload('ready');

    await renderProgress();

    expect(push).toHaveBeenCalledWith('/dashboard?statement=stmt-1');
    expect(screen.getByRole('link', { name: '대시보드로 이동' })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 폴링
// ---------------------------------------------------------------------------

describe('AnalysisProgress — 폴링', () => {
  it('2초 간격으로 조회한다', async () => {
    vi.useFakeTimers();
    await renderProgress();
    const mounted = statusCalls();

    await act(async () => {
      vi.advanceTimersByTime(6000);
    });

    expect(statusCalls()).toBe(mounted + 3);
  });

  it('2분이 지나면 폴링을 멈추고 다시 확인으로 넘어간다', async () => {
    vi.useFakeTimers();
    await renderProgress();

    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });
    const stopped = statusCalls();

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });

    expect(statusCalls()).toBe(stopped);
    expect(screen.getByRole('button', { name: '다시 확인' })).toBeInTheDocument();
  });

  it('종료 상태가 되면 더 조회하지 않는다', async () => {
    vi.useFakeTimers();
    current = payload('ready');
    await renderProgress();
    const stopped = statusCalls();

    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });

    expect(statusCalls()).toBe(stopped);
  });

  it('다시 확인을 누르면 폴링이 다시 시작된다', async () => {
    vi.useFakeTimers();
    await renderProgress();

    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });
    const stopped = statusCalls();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '다시 확인' }));
    });
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });

    expect(statusCalls()).toBeGreaterThan(stopped + 1);
  });
});
