import type { AnomalyFindings } from '@/lib/anomaly';
import type { Category } from '@/types/category';

/**
 * CSV에서 날짜·가맹점·금액 컬럼이 몇 번째 열인지. 0-based 인덱스다.
 *
 * 헤더명이 아니라 인덱스를 쓰는 이유: 국내 카드사 CSV에는 같은 이름의 컬럼이 두 번
 * 나오거나(`금액`이 둘) 헤더 셀이 비어 있는 경우가 있다. 이름을 키로 쓰면 그 순간
 * 어느 컬럼인지 결정할 수 없고, 조용히 엉뚱한 열을 읽는다. 인덱스는 항상 하나를 가리킨다.
 */
export type ColumnMapping = {
  date: number;
  merchant: number;
  amount: number;
};

/**
 * 분류 결과. 맵만 돌려주지 않는 이유: 분류에 실패한 가맹점도 '기타'로 담기므로,
 * 맵만 보면 "모르겠다"와 "호출이 실패했다"가 구분되지 않는다. 100개가 조용히 '기타'가
 * 되면 사용자에게는 분류 품질 문제로 보이고 실패한 사실은 어디에도 남지 않는다.
 */
export type MerchantClassification = {
  /** 입력의 모든 가맹점명이 반드시 키로 존재한다. */
  categories: Record<string, Category>;
  /** 재시도까지 실패해 '기타'로 둔 가맹점 수. 0이면 전부 모델이 판정한 값이다. */
  unclassified: number;
};

/**
 * 인사이트 입력. 거래 배열을 받을 자리가 없는 것이 설계다 — 집계와 상위 가맹점까지만
 * 외부로 나간다. 거래 단위로 보내면 토큰이 건수에 비례하고, 명세서 전체가 그대로
 * 외부 모델에 전달된다.
 */
export type InsightInput = {
  byCategory: { category: Category; total: string; count: number }[];
  /** 원 단위 정수 문자열. 금액은 어디서도 number로 바꾸지 않는다. */
  totalAmount: string;
  transactionCount: number;
  /** date-only 문자열. 모르면 빈 문자열이다. */
  periodStart: string;
  periodEnd: string;
  /** 상위 가맹점. 구현이 상한(20개)까지만 전송한다. */
  topMerchants: { merchant: string; total: string; count: number }[];
};

export interface AnthropicService {
  /** 헤더와 샘플 행만 보고 컬럼을 식별한다. 식별하지 못하면 throw 한다. */
  mapColumns(headers: string[], sampleRows: string[][]): Promise<ColumnMapping>;

  /** 고유 가맹점명만 받는다 (ADR-006). 거래 배열을 넘기지 마라. */
  classifyMerchants(merchants: string[]): Promise<MerchantClassification>;

  /** 한국어 문장 3~5개. 쓸 문장을 하나도 못 받으면 throw 한다. */
  generateInsights(input: InsightInput): Promise<string[]>;

  /**
   * 이미 끝난 탐지 결과에 설명 한 줄씩을 붙인다 (ADR-017: 판정은 코드가 한다).
   * 거래 배열을 받을 자리가 없는 것이 설계다 — 탐지된 항목만 외부로 나간다.
   *
   * 반환 순서와 개수는 `[...duplicates, ...outliers]`와 같다. 입력이 비면 빈 배열이다.
   */
  describeAnomalies(input: AnomalyFindings): Promise<string[]>;
}
