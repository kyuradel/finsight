'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { CATEGORY_BG } from '@/lib/category-color';
import { CATEGORIES, type Category } from '@/types/category';

/**
 * 거래 하나의 카테고리를 고치는 칩 (USER_FLOWS S8). 분류가 틀렸을 때 사용자가 할 수 있는
 * 일이 이것뿐이므로, 거래 목록에서 바로 열린다.
 *
 * 집계를 여기서 다시 계산하지 않는다. 적용 후 router.refresh()로 서버 컴포넌트를 다시
 * 그리게 할 뿐이다 — 클라이언트가 따로 더하면 같은 화면에 두 개의 진실이 생긴다.
 */

type Scope = 'transaction' | 'merchant';

const FAILED = '카테고리를 바꾸지 못했습니다. 다시 시도해 주세요.';

export default function CategoryPicker({
  statementId,
  transactionId,
  merchant,
  category,
  merchantCount,
}: {
  statementId: string;
  transactionId: string;
  merchant: string;
  category: Category | null;
  /** 같은 명세서에서 가맹점명이 같은 거래 수. 1이면 범위를 묻지 않는다. */
  merchantCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  /** 범위를 묻는 중인 카테고리. null이면 질문이 떠 있지 않다. */
  const [asking, setAsking] = useState<Category | null>(null);
  const [optimistic, setOptimistic] = useState<{ from: Category | null; to: Category } | null>(null);
  const [failed, setFailed] = useState(false);

  // 서버가 따라잡으면 props가 바뀌므로 from이 어긋나고 낙관적 값이 저절로 비켜난다.
  // 다른 행의 가맹점 전체 수정이 이 행을 바꿔도 서버 값이 이긴다.
  const shown = optimistic && optimistic.from === category ? optimistic.to : category;

  async function apply(next: Category, scope: Scope) {
    setOpen(false);
    setAsking(null);
    setFailed(false);
    setOptimistic({ from: category, to: next });

    try {
      const response = await fetch('/api/transactions/category', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ statementId, transactionId, category: next, scope }),
      });
      if (!response.ok) throw new Error('PATCH_FAILED');
    } catch {
      // 실패하면 원래 카테고리로 되돌린다. 바뀐 것처럼 보이는 숫자가 남으면 안 된다.
      setOptimistic(null);
      setFailed(true);
      return;
    }

    router.refresh();
  }

  function select(next: Category) {
    // 선택지가 하나인 질문을 하지 않는다.
    if (merchantCount <= 1) {
      void apply(next, 'transaction');
      return;
    }

    setAsking(next);
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`카테고리 변경: ${shown ?? '미분류'}`}
        onClick={() => {
          setOpen(!open);
          setAsking(null);
          setFailed(false);
        }}
        className="flex items-center gap-2 rounded-sm px-1 py-0.5 whitespace-nowrap transition-colors duration-150 hover:bg-page"
      >
        {shown ? (
          <>
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-sm ${CATEGORY_BG[shown]}`} />
            {shown}
          </>
        ) : (
          <span className="text-ink-muted">미분류</span>
        )}
      </button>

      {open && asking === null && (
        <ul className="w-44 rounded-md border border-border bg-surface p-1">
          {CATEGORIES.map((candidate) => (
            <li key={candidate}>
              <button
                type="button"
                onClick={() => select(candidate)}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left transition-colors duration-150 hover:bg-page"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-sm ${CATEGORY_BG[candidate]}`}
                />
                {candidate}
              </button>
            </li>
          ))}
        </ul>
      )}

      {asking !== null && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const scope = new FormData(event.currentTarget).get('scope');
            void apply(asking, scope === 'transaction' ? 'transaction' : 'merchant');
          }}
          className="w-64 space-y-3 rounded-md border border-border bg-surface p-4"
        >
          <p className="text-sm leading-relaxed text-ink-secondary">
            {merchant} 거래 {merchantCount}건에 모두 적용할까요?
          </p>
          {/* 기본 선택은 가맹점 전체다 (ADR-006과 같은 논리) — 사용자가 고치려는 것은
              보통 "이 가게의 분류"이지 "이 한 건"이 아니다. */}
          <label className="flex items-center gap-2 text-sm text-ink-secondary">
            <input type="radio" name="scope" value="merchant" defaultChecked />
            모두 적용 ({merchantCount}건)
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-secondary">
            <input type="radio" name="scope" value="transaction" />이 거래만
          </label>
          <div className="flex gap-3">
            <button
              type="submit"
              className="rounded-md bg-ink-primary px-4 py-2 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
            >
              적용
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(null);
                setOpen(false);
              }}
              className="rounded-md border border-border px-4 py-2 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
            >
              취소
            </button>
          </div>
        </form>
      )}

      {failed && (
        <p role="status" className="text-sm leading-relaxed text-[#d03b3b]">
          {FAILED}
        </p>
      )}
    </div>
  );
}
