import { defaultDescriptions, type AnomalyFindings } from '@/lib/anomaly';
import { formatKRW } from '@/lib/format';
import { FALLBACK_CATEGORY, type Category } from '@/types/category';

import { validateColumnMapping } from './mapping';
import type {
  AnthropicService,
  ColumnMapping,
  InsightInput,
  MerchantClassification,
} from './types';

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

// ---------------------------------------------------------------------------
// 분류 사전
// ---------------------------------------------------------------------------

// 앞에 있는 항목이 먼저 매칭된다. 좁은 이름을 넓은 이름보다 위에 둔다.
// 이 사전은 개발용 더미다 — 분류 품질을 여기서 끌어올리려 하지 마라. 실제 분류는 real이 한다.
const MERCHANT_KEYWORDS: [string, Category][] = [
  ['스타벅스', '카페·간식'],
  ['메가커피', '카페·간식'],
  ['컴포즈', '카페·간식'],
  ['투썸', '카페·간식'],
  ['이디야', '카페·간식'],
  ['파리바게뜨', '카페·간식'],
  ['뚜레쥬르', '카페·간식'],
  ['커피', '카페·간식'],
  ['카페', '카페·간식'],

  ['김밥', '식비'],
  ['배달의민족', '식비'],
  ['요기요', '식비'],
  ['쿠팡이츠', '식비'],
  ['버거킹', '식비'],
  ['맥도날드', '식비'],
  ['롯데리아', '식비'],
  ['식당', '식비'],
  ['치킨', '식비'],
  ['피자', '식비'],

  ['서울교통공사', '교통'],
  ['카카오t', '교통'],
  ['택시', '교통'],
  ['지하철', '교통'],
  ['버스', '교통'],
  ['주유', '교통'],
  ['칼텍스', '교통'],
  ['고속도로', '교통'],
  ['철도', '교통'],

  ['이마트', '쇼핑'],
  ['gs25', '쇼핑'],
  ['cu ', '쇼핑'],
  ['세븐일레븐', '쇼핑'],
  ['편의점', '쇼핑'],
  ['올리브영', '쇼핑'],
  ['다이소', '쇼핑'],
  ['무신사', '쇼핑'],
  ['쿠팡', '쇼핑'],
  ['백화점', '쇼핑'],
  ['마트', '쇼핑'],
  ['스토어', '쇼핑'],

  ['통신요금', '주거·통신'],
  ['관리비', '주거·통신'],
  ['전기요금', '주거·통신'],
  ['도시가스', '주거·통신'],
  ['수도요금', '주거·통신'],
  ['월세', '주거·통신'],

  ['병원', '의료·건강'],
  ['약국', '의료·건강'],
  ['의원', '의료·건강'],
  ['치과', '의료·건강'],
  ['한의원', '의료·건강'],
  ['진료', '의료·건강'],

  ['교보문고', '문화·여가'],
  ['서점', '문화·여가'],
  ['시네마', '문화·여가'],
  ['cgv', '문화·여가'],
  ['메가박스', '문화·여가'],
  ['넷플릭스', '문화·여가'],
  ['영화', '문화·여가'],
  ['공연', '문화·여가'],
  ['헬스', '문화·여가'],
];

function classify(merchant: string): Category {
  const haystack = `${merchant.toLowerCase()} `;
  const found = MERCHANT_KEYWORDS.find(([keyword]) => haystack.includes(keyword));

  return found ? found[1] : FALLBACK_CATEGORY;
}

// ---------------------------------------------------------------------------
// 인사이트 템플릿
// ---------------------------------------------------------------------------

// 네트워크를 타지 않고 입력 집계만으로 조립한다. 문장을 그럴듯하게 다듬으려 하지 마라 —
// 실제 문장은 real(Opus)이 쓰고, 여기는 화면과 저장 경로가 도는지 보기 위한 더미다.

/** 금액 문자열 비교. Number로 바꾸면 큰 금액에서 순서가 조용히 틀어진다. */
function largestTotal<T extends { total: string }>(rows: T[]): T | null {
  return rows.reduce<T | null>(
    (best, row) => (best === null || BigInt(row.total) > BigInt(best.total) ? row : best),
    null,
  );
}

function mostFrequent<T extends { count: number }>(rows: T[]): T | null {
  return rows.reduce<T | null>((best, row) => (best === null || row.count > best.count ? row : best), null);
}

function buildInsightLines(input: InsightInput): string[] {
  const period =
    input.periodStart && input.periodEnd ? `${input.periodStart}~${input.periodEnd} 동안 ` : '';
  const topCategory = largestTotal(input.byCategory);
  const topMerchant = mostFrequent(input.topMerchants);

  return [
    `${period}거래 ${input.transactionCount}건에 ${formatKRW(input.totalAmount)}을 썼습니다.`,
    topCategory
      ? `가장 많이 쓴 분야는 ${topCategory.category}으로 ${formatKRW(topCategory.total)}, ${topCategory.count}건입니다.`
      : '분류된 카테고리가 없어 분야별 비교는 할 수 없습니다.',
    topMerchant
      ? `가장 자주 이용한 곳은 ${topMerchant.merchant}이고 ${topMerchant.count}건입니다.`
      : '반복해서 이용한 가맹점은 눈에 띄지 않습니다.',
  ];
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

    async classifyMerchants(merchants: string[]): Promise<MerchantClassification> {
      const categories: Record<string, Category> = {};
      for (const merchant of merchants) {
        categories[merchant] = classify(merchant);
      }

      // fake는 네트워크를 타지 않으므로 호출이 실패할 일이 없다. 항상 0이다.
      return { categories, unclassified: 0 };
    },

    async generateInsights(input: InsightInput): Promise<string[]> {
      return buildInsightLines(input);
    },

    // 탐지 결과를 그대로 템플릿에 끼운다. real이 실패했을 때 쓰는 문장과 같은 함수다 —
    // 같은 자리를 메우는 문장이 두 벌이 되면 한쪽만 바뀐다.
    async describeAnomalies(input: AnomalyFindings): Promise<string[]> {
      return defaultDescriptions(input);
    },
  };
}
