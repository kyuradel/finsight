// 카테고리 목록의 정본은 docs/UI_GUIDE.md "카테고리 색상 (고정 슬롯)" 표다.
// 여기 순서가 그 표의 슬롯 순서와 1:1로 대응한다.
//
// 추가하거나 이름을 바꾸지 마라. 9번째 색을 만드는 순간 팔레트의 색각 이상 검증이 깨진다.
// 새 카테고리가 필요해 보이면 '기타'로 접는다. 분류할 수 없는 가맹점도 '기타'다.

export const CATEGORIES = [
  '식비',
  '카페·간식',
  '교통',
  '쇼핑',
  '주거·통신',
  '의료·건강',
  '문화·여가',
  '기타',
] as const;

export type Category = (typeof CATEGORIES)[number];

/** 분류할 수 없을 때의 값. 실패를 숨기는 값이 아니라 "모름"의 표기다. */
export const FALLBACK_CATEGORY: Category = '기타';

/** LLM 응답과 DB 값은 전부 이 문을 지난다. 열거형 밖의 문자열을 받아들이지 마라. */
export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}
