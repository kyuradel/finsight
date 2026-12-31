import type { ColumnMapping } from './types';

const ROLES = ['date', 'merchant', 'amount'] as const;

/**
 * 모델이 돌려준 값을 ColumnMapping으로 받아들일지 판정한다. real/fake가 같은 문을 쓴다.
 *
 * 범위 밖 인덱스나 같은 열을 두 번 지목한 응답을 통과시키면 그 뒤의 모든 집계가
 * 조용히 틀린다. 느슨하게 만들지 마라.
 */
export function validateColumnMapping(value: unknown, headerCount: number): ColumnMapping {
  if (typeof value !== 'object' || value === null) {
    throw new Error('INVALID_MAPPING');
  }

  const record = value as Record<string, unknown>;
  const indexes = ROLES.map((role) => {
    const index = record[role];
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= headerCount) {
      throw new Error('INVALID_MAPPING');
    }
    return index;
  });

  if (new Set(indexes).size !== ROLES.length) {
    throw new Error('INVALID_MAPPING');
  }

  const [date, merchant, amount] = indexes;
  return { date, merchant, amount };
}
