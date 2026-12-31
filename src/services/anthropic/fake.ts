import { validateColumnMapping } from './mapping';
import type { AnthropicService, ColumnMapping } from './types';

// 키 없이 전 구간을 돌리기 위한 구현 (ADR-011). 네트워크를 타지 않고 헤더 이름만 본다.
// 실패 방식은 real과 같다 — 찾지 못하면 throw 한다.

const KEYWORDS: Record<keyof ColumnMapping, string[]> = {
  date: ['일자', '거래일', '승인일', '이용일', '결제일', '일시', '날짜', 'date'],
  merchant: ['가맹점', '이용하신곳', '이용처', '사용처', '상호', '적요', 'merchant'],
  amount: ['금액', '승인액', '결제액', 'amount'],
};

function findIndex(headers: string[], keywords: string[], taken: Set<number>): number {
  return headers.findIndex(
    (header, index) => !taken.has(index) && keywords.some((keyword) => header.includes(keyword)),
  );
}

export function createFakeAnthropicService(): AnthropicService {
  return {
    async mapColumns(headers: string[]): Promise<ColumnMapping> {
      const taken = new Set<number>();
      const found: Record<string, number> = {};

      for (const [role, keywords] of Object.entries(KEYWORDS)) {
        const index = findIndex(headers, keywords, taken);
        if (index === -1) {
          throw new Error('MAPPING_FAILED');
        }
        taken.add(index);
        found[role] = index;
      }

      return validateColumnMapping(found, headers.length);
    },
  };
}
