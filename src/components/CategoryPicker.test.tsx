import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATEGORIES } from '@/types/category';

import CategoryPicker from './CategoryPicker';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ updated: 1 }) }));

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockClear();
  fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ updated: 1 }) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
  vi.unstubAllGlobals();
});

function renderPicker(overrides: Partial<Parameters<typeof CategoryPicker>[0]> = {}) {
  return render(
    <CategoryPicker
      statementId="stmt-1"
      transactionId="t1"
      merchant="스타벅스 강남점"
      category="식비"
      merchantCount={12}
      {...overrides}
    />,
  );
}

function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: /카테고리 변경/ }));
}

async function choose(category: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: category }));
  });
}

function requestBody(): Record<string, unknown> {
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];

  return JSON.parse(init.body) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 선택지
// ---------------------------------------------------------------------------

describe('CategoryPicker — 카테고리 선택', () => {
  it('칩을 누르면 8개 카테고리가 열린다', () => {
    renderPicker();

    expect(screen.queryByRole('button', { name: '카페·간식' })).toBeNull();

    openPicker();

    for (const category of CATEGORIES) {
      expect(screen.getByRole('button', { name: category })).toBeInTheDocument();
    }
  });

  // 색은 항목을 따르지 순위를 따르지 않는다 — 고정 슬롯 클래스를 쓴다 (lib/category-color).
  it('각 항목에 고정 슬롯 색 마크를 함께 보여준다', () => {
    const { container } = renderPicker();
    openPicker();

    expect(container.querySelectorAll('[class*="bg-cat-"]').length).toBeGreaterThanOrEqual(
      CATEGORIES.length,
    );
  });

  it('미분류 거래도 같은 UI로 분류할 수 있다', async () => {
    renderPicker({ category: null, merchantCount: 1 });

    expect(screen.getByRole('button', { name: /미분류/ })).toBeInTheDocument();

    openPicker();
    await choose('기타');

    expect(requestBody()).toMatchObject({ category: '기타' });
  });
});

// ---------------------------------------------------------------------------
// 범위 질문 — 선택지가 하나인 질문을 하지 않는다
// ---------------------------------------------------------------------------

describe('CategoryPicker — 적용 범위', () => {
  it('거래가 1건뿐이면 묻지 않고 바로 적용한다', async () => {
    renderPicker({ merchantCount: 1 });
    openPicker();
    await choose('카페·간식');

    expect(screen.queryByRole('radio')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestBody()).toEqual({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '카페·간식',
      scope: 'transaction',
    });
  });

  it('2건 이상이면 건수와 함께 범위를 묻는다', async () => {
    renderPicker();
    openPicker();
    await choose('카페·간식');

    expect(screen.getByText(/스타벅스 강남점.*12건/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // ADR-006과 같은 논리 — 사용자가 고치려는 것은 보통 "이 가게의 분류"다.
  it('기본 선택은 가맹점 전체다', async () => {
    renderPicker();
    openPicker();
    await choose('카페·간식');

    expect(screen.getByRole('radio', { name: /모두/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /이 거래만/ })).not.toBeChecked();
  });

  it('기본 선택대로 적용하면 가맹점 전체로 보낸다', async () => {
    renderPicker();
    openPicker();
    await choose('카페·간식');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '적용' }));
    });

    expect(requestBody()).toEqual({
      statementId: 'stmt-1',
      transactionId: 't1',
      category: '카페·간식',
      scope: 'merchant',
    });
  });

  it('이 거래만을 고르면 거래 1건으로 보낸다', async () => {
    renderPicker();
    openPicker();
    await choose('카페·간식');

    fireEvent.click(screen.getByRole('radio', { name: /이 거래만/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '적용' }));
    });

    expect(requestBody()).toMatchObject({ scope: 'transaction' });
  });

  it('취소하면 아무것도 보내지 않는다', async () => {
    renderPicker();
    openPicker();
    await choose('카페·간식');

    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 반영과 실패
// ---------------------------------------------------------------------------

describe('CategoryPicker — 반영', () => {
  // 집계를 클라이언트에서 다시 계산하지 않는다. 서버 컴포넌트를 다시 그리게 해야
  // 차트·표·타일이 한 벌의 숫자를 보여준다.
  it('적용 후 서버 컴포넌트를 다시 그리게 한다', async () => {
    renderPicker({ merchantCount: 1 });
    openPicker();
    await choose('카페·간식');

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('적용하면 선택한 카테고리를 바로 보여준다', async () => {
    renderPicker({ merchantCount: 1 });
    openPicker();
    await choose('카페·간식');

    expect(screen.getByRole('button', { name: /카테고리 변경/ })).toHaveTextContent('카페·간식');
  });

  it('실패하면 원래 카테고리로 되돌리고 한 줄로 알린다', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));

    renderPicker({ merchantCount: 1 });
    openPicker();
    await choose('카페·간식');

    expect(screen.getByRole('button', { name: /카테고리 변경/ })).toHaveTextContent('식비');
    expect(screen.getByRole('status')).toHaveTextContent(/바꾸지 못했습니다/);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('네트워크가 끊겨도 같은 안내로 떨어진다', async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error('offline');
    });

    renderPicker({ merchantCount: 1 });
    openPicker();
    await choose('카페·간식');

    expect(screen.getByRole('button', { name: /카테고리 변경/ })).toHaveTextContent('식비');
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
