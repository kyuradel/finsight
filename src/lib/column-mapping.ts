// 컬럼 매핑을 화면에 한 줄로 보여주기 위한 표기 helper.
// 업로드 폼과 진행 화면이 같은 문장을 보여야 하므로 한 곳에 둔다.

import type { ColumnMapping } from '@/services/anthropic/types';

export const MAPPING_ROLES: [keyof ColumnMapping, string][] = [
  ['date', '날짜'],
  ['merchant', '가맹점'],
  ['amount', '금액'],
];

export function headerLabel(headers: string[], index: number): string {
  const header = headers[index];
  return header === undefined || header.trim() === '' ? '(빈 머리글)' : header;
}

/** 예: 날짜 = "이용일자" · 가맹점 = "가맹점명" · 금액 = "이용금액" */
export function mappingLine(headers: string[], mapping: ColumnMapping): string {
  return MAPPING_ROLES.map(
    ([role, label]) => `${label} = "${headerLabel(headers, mapping[role])}"`,
  ).join(' · ');
}
