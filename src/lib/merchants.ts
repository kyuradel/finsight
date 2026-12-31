// 가맹점명 중복제거 (ADR-006). LLM에 보내는 양을 거래 건수에서 고유 가맹점 수로 줄이는 것이
// 유일한 목적이다 — 가맹점을 통합하는 것이 목적이 아니다.
//
// 그래서 정규화는 공백과 대소문자까지만 한다. "스타벅스 1234점"의 지점번호를 떼거나
// "스타벅스강남점"을 "스타벅스"로 줄이는 규칙은, 절감하는 호출 수보다 서로 다른 가맹점을
// 오합치시킬 위험이 크다. 오합치는 사용자에게 틀린 집계로 보인다.

/** 같은 가맹점인지 판정하는 키. merchant_rules.merchant_key도 이 값이다 (ADR-018). */
export function merchantKey(merchant: string): string {
  return merchant.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * 공백·대소문자만 다른 이름을 한 건으로 묶는다. 등장 순서와 처음 등장한 표기를 유지한다.
 * 빈 이름은 분류할 대상이 아니므로 버린다.
 */
export function uniqueMerchants(merchants: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const merchant of merchants) {
    const normalized = merchant.trim().replace(/\s+/g, ' ');
    if (normalized === '') continue;

    const key = merchantKey(normalized);
    if (seen.has(key)) continue;

    seen.add(key);
    unique.push(normalized);
  }

  return unique;
}
