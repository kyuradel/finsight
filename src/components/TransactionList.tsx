import { CATEGORY_BG } from '@/lib/category-color';
import { formatKRW } from '@/lib/format';
import type { Transaction } from '@/types/db';

/**
 * 선택된 명세서의 거래 목록. 날짜 내림차순은 조회하는 쪽에서 정렬해 넘긴다.
 *
 * 페이지네이션을 두지 않는다. 지금 요구사항에 전체 탐색이 없어 쓰이지 않는 유연성이 된다 —
 * 최근 50건만 보이고 나머지는 "총 N건"으로 알린다.
 *
 * 분류에 실패한 거래도 숨기지 않는다. 원본은 이미 저장되어 있으므로 카테고리 자리만
 * "미분류"가 된다 (docs/USER_FLOWS.md 3절).
 */

const VISIBLE_COUNT = 50;

export type TransactionRow = Pick<
  Transaction,
  'id' | 'txn_date' | 'merchant' | 'amount' | 'category'
>;

export default function TransactionList({ transactions }: { transactions: TransactionRow[] }) {
  return (
    <div className="space-y-4">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-ink-muted">
            <th scope="col" className="py-2 text-left font-medium">
              날짜
            </th>
            <th scope="col" className="py-2 text-left font-medium">
              가맹점
            </th>
            <th scope="col" className="py-2 text-left font-medium">
              카테고리
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              금액
            </th>
          </tr>
        </thead>
        <tbody>
          {transactions.slice(0, VISIBLE_COUNT).map((transaction) => (
            <tr key={transaction.id} className="border-b border-border last:border-0">
              {/* date-only 문자열을 그대로 쓴다. Date로 바꾸면 UTC/KST 사이에서 하루가 밀린다. */}
              <td className="py-2 tabular-nums whitespace-nowrap text-ink-secondary">
                {transaction.txn_date}
              </td>
              <td className="py-2 pr-3 break-words text-ink-secondary">{transaction.merchant}</td>
              <td className="py-2 text-ink-secondary">
                {transaction.category ? (
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-sm ${CATEGORY_BG[transaction.category]}`}
                    />
                    {transaction.category}
                  </span>
                ) : (
                  <span className="text-ink-muted">미분류</span>
                )}
              </td>
              <td className="py-2 text-right tabular-nums whitespace-nowrap text-ink-secondary">
                {formatKRW(transaction.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-sm tabular-nums text-ink-muted">총 {transactions.length}건</p>
    </div>
  );
}
