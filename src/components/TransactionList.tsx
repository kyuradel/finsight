import CategoryPicker from '@/components/CategoryPicker';
import { formatKRW } from '@/lib/format';
import { merchantKey } from '@/lib/merchants';
import type { Transaction } from '@/types/db';

/**
 * 선택된 명세서의 거래 목록. 날짜 내림차순은 조회하는 쪽에서 정렬해 넘긴다.
 *
 * 페이지네이션을 두지 않는다. 지금 요구사항에 전체 탐색이 없어 쓰이지 않는 유연성이 된다 —
 * 최근 50건만 보이고 나머지는 "총 N건"으로 알린다.
 *
 * 분류에 실패한 거래도 숨기지 않는다. 원본은 이미 저장되어 있으므로 카테고리 자리만
 * "미분류"가 되고, 같은 칩으로 직접 분류할 수 있다 (docs/USER_FLOWS.md 3절).
 */

const VISIBLE_COUNT = 50;

export type TransactionRow = Pick<
  Transaction,
  'id' | 'txn_date' | 'merchant' | 'amount' | 'category'
>;

/** 수정 범위 질문에 쓸 건수. 분류와 같은 정규화로 묶어야 같은 집합이 된다. */
function countByMerchant(transactions: TransactionRow[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const transaction of transactions) {
    const key = merchantKey(transaction.merchant);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
}

export default function TransactionList({
  transactions,
  statementId,
}: {
  transactions: TransactionRow[];
  statementId: string;
}) {
  const counts = countByMerchant(transactions);
  const uncategorized = transactions.filter((transaction) => transaction.category === null);

  // 미분류를 위로 모은다. 50건 제한에 밀려 보이지 않으면 수동 분류 경로가 없는 것과 같다 —
  // 분류 LLM이 완전히 실패했을 때는 이것이 재시도 말고 남은 유일한 탈출구다.
  const ordered = [
    ...uncategorized,
    ...transactions.filter((transaction) => transaction.category !== null),
  ];

  return (
    <div className="space-y-4">
      {uncategorized.length > 0 && (
        <p className="text-sm tabular-nums text-ink-secondary">
          미분류 {uncategorized.length}건을 맨 위에 모았습니다.
        </p>
      )}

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
          {ordered.slice(0, VISIBLE_COUNT).map((transaction) => (
            <tr key={transaction.id} className="border-b border-border last:border-0">
              {/* date-only 문자열을 그대로 쓴다. Date로 바꾸면 UTC/KST 사이에서 하루가 밀린다. */}
              <td className="py-2 tabular-nums whitespace-nowrap text-ink-secondary">
                {transaction.txn_date}
              </td>
              <td className="py-2 pr-3 break-words text-ink-secondary">{transaction.merchant}</td>
              <td className="py-2 text-ink-secondary">
                <CategoryPicker
                  statementId={statementId}
                  transactionId={transaction.id}
                  merchant={transaction.merchant}
                  category={transaction.category}
                  merchantCount={counts.get(merchantKey(transaction.merchant)) ?? 1}
                />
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
