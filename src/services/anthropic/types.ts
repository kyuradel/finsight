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

export interface AnthropicService {
  /** 헤더와 샘플 행만 보고 컬럼을 식별한다. 식별하지 못하면 throw 한다. */
  mapColumns(headers: string[], sampleRows: string[][]): Promise<ColumnMapping>;
}
