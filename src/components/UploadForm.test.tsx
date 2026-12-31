import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import UploadForm from './UploadForm';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

type UploadResponse = { ok: boolean; body: Record<string, unknown> };

let upload: UploadResponse;

const fetchMock = vi.fn(async (input: unknown) => {
  const url = String(input);

  if (url === '/api/statements') {
    return { ok: upload.ok, json: async () => upload.body };
  }
  if (url.includes('/status')) {
    return {
      ok: true,
      json: async () => ({
        status: 'categorizing',
        error: null,
        counts: { inserted: 1, skipped: 0, categorized: 0 },
        mapping: null,
        headers: null,
      }),
    };
  }
  return { ok: true, json: async () => ({ status: 'ready' }) };
});

function calledWith(url: string): boolean {
  return fetchMock.mock.calls.some((call) => String(call[0]) === url);
}

/** 파일을 고르고 올리기를 누른다. 그 뒤로는 사용자가 아무것도 누르지 않는다. */
async function uploadFile(): Promise<void> {
  render(<UploadForm plan="free" />);

  const input = screen.getByLabelText('CSV 파일');
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(['a,b,c'], 'statement.csv')] } });
  });

  // 제출은 폼에 직접 건다. jsdom은 required 파일 입력의 제약 검증 때문에 버튼 클릭으로
  // 암묵적 제출이 일어나지 않는다.
  const form = screen.getByRole('button', { name: '올리기' }).closest('form')!;
  await act(async () => {
    fireEvent.submit(form);
  });
}

beforeEach(() => {
  upload = {
    ok: true,
    body: {
      statementId: 'stmt-1',
      status: 'mapped',
      mapping: { date: 0, merchant: 1, amount: 2 },
      headers: ['이용일자', '가맹점명', '이용금액'],
      inserted: 1,
      skipped: 0,
    },
  };
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('UploadForm — 업로드와 분석을 한 동작으로 잇는다 (ADR-014)', () => {
  it('적재에 성공하면 사용자 조작 없이 분석이 시작된다', async () => {
    await uploadFile();

    expect(calledWith('/api/analyze')).toBe(true);
  });

  it('"분석하기" 버튼을 두지 않는다', async () => {
    await uploadFile();

    expect(screen.queryByRole('button', { name: /분석하기/ })).not.toBeInTheDocument();
  });

  it('적재 후에는 진행 화면으로 넘어간다', async () => {
    await uploadFile();

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('매핑에 실패하면 분석을 호출하지 않고 수동 매핑으로 전환한다', async () => {
    upload = {
      ok: false,
      body: {
        statementId: 'stmt-1',
        status: 'mapping_failed',
        headers: ['A', 'B', 'C'],
        error: '컬럼을 자동으로 찾지 못했습니다.',
      },
    };

    await uploadFile();

    expect(calledWith('/api/analyze')).toBe(false);
    expect(screen.getByLabelText('날짜')).toBeInTheDocument();
    expect(screen.getByLabelText('가맹점')).toBeInTheDocument();
    expect(screen.getByLabelText('금액')).toBeInTheDocument();
    expect(screen.getByText('컬럼을 자동으로 찾지 못했습니다.')).toBeInTheDocument();
  });

  it('유효 행이 0건이어도 분석을 호출하지 않는다', async () => {
    upload = {
      ok: false,
      body: {
        statementId: 'stmt-1',
        status: 'no_valid_rows',
        mapping: { date: 0, merchant: 1, amount: 2 },
        headers: ['A', 'B', 'C'],
        error: '읽을 수 있는 거래가 없습니다.',
      },
    };

    await uploadFile();

    expect(calledWith('/api/analyze')).toBe(false);
    expect(screen.getByText('읽을 수 있는 거래가 없습니다.')).toBeInTheDocument();
  });
});
