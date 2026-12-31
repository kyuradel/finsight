import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TransactionList, { type TransactionRow } from './TransactionList';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ updated: 1 }) })));
});

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다.
  cleanup();
  vi.unstubAllGlobals();
});

function txn(
  id: string,
  merchant: string,
  category: TransactionRow['category'],
  txnDate = '2026-11-03',
): TransactionRow {
  return { id, txn_date: txnDate, merchant, amount: '5600', category };
}

function merchantColumn(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelectorAll('td')[1]?.textContent ?? '');
}

function renderList(transactions: TransactionRow[]) {
  return render(<TransactionList transactions={transactions} statementId="stmt-1" />);
}

describe('TransactionList — 미분류', () => {
  // 분류 LLM이 완전히 실패했을 때의 탈출구다. 재시도만이 유일한 길이 되지 않게 한다.
  it('미분류 거래를 상단에 모으고 건수를 표기한다', () => {
    renderList([
      txn('t1', '스타벅스', '식비'),
      txn('t2', '정체불명', null),
      txn('t3', '김밥천국', '식비'),
      txn('t4', '이름없음', null),
    ]);

    expect(merchantColumn()).toEqual(['정체불명', '이름없음', '스타벅스', '김밥천국']);
    expect(screen.getByText(/미분류 2건/)).toBeInTheDocument();
  });

  it('미분류가 없으면 건수를 띄우지 않는다', () => {
    renderList([txn('t1', '스타벅스', '식비')]);

    expect(screen.queryByText(/미분류/)).toBeNull();
  });

  it('미분류 거래도 카테고리 칩으로 고칠 수 있다', () => {
    renderList([txn('t1', '정체불명', null)]);

    expect(screen.getByRole('button', { name: /카테고리 변경: 미분류/ })).toBeInTheDocument();
  });
});

describe('TransactionList — 수정 범위', () => {
  it('같은 가맹점 건수를 세어 범위 질문에 넘긴다', () => {
    renderList([
      txn('t1', 'GS25 역삼점', '식비'),
      // 공백·대소문자만 다른 이름은 같은 가맹점이다 (lib/merchants.ts).
      txn('t2', 'gs25  역삼점', '식비'),
      txn('t3', '김밥천국', '식비'),
    ]);

    fireEvent.click(screen.getAllByRole('button', { name: /카테고리 변경/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: '카페·간식' }));

    expect(screen.getByText(/GS25 역삼점 거래 2건/)).toBeInTheDocument();
  });

  it('1건뿐인 가맹점은 범위를 묻지 않는다', () => {
    renderList([txn('t1', '김밥천국', '식비'), txn('t2', '스타벅스', '식비')]);

    fireEvent.click(screen.getAllByRole('button', { name: /카테고리 변경/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: '카페·간식' }));

    expect(screen.queryByRole('radio')).toBeNull();
  });
});
