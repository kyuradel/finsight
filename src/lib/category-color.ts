// 카테고리 → 색 마크 클래스. 색 값의 정본은 docs/UI_GUIDE.md "카테고리 색상 (고정 슬롯)"
// 표이고, 그 값은 src/app/globals.css의 CSS 변수로 들어가 있다 (라이트/다크 각각).
//
// 대응은 고정이다. 필터·정렬로 순서가 바뀌어도 색은 따라가지 않는다 — 색은 항목을 따르지
// 순위를 따르지 않는다. 그래서 배열 인덱스로 색을 고르지 않고 이 표를 쓴다.
//
// 클래스 문자열을 조립하지 마라(`bg-cat-${slug}`). Tailwind는 소스에 그대로 적힌
// 문자열만 찾으므로 조립하면 클래스가 빌드에서 사라진다.

import type { Category } from '@/types/category';

export const CATEGORY_BG: Record<Category, string> = {
  식비: 'bg-cat-food',
  '카페·간식': 'bg-cat-cafe',
  교통: 'bg-cat-transit',
  쇼핑: 'bg-cat-shopping',
  '주거·통신': 'bg-cat-housing',
  '의료·건강': 'bg-cat-health',
  '문화·여가': 'bg-cat-culture',
  기타: 'bg-cat-etc',
};
