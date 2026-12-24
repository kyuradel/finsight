// 금액은 DB의 numeric에 대응해 문자열로 받는다.
// 모든 계산은 문자열 자리수 조작으로만 한다 — 부동소수점 연산 금지.

const DECIMAL = /^(-?)(\d+)(?:\.\d+)?$/;

/** 부호와 원 단위 정수부(앞자리 0 제거)로 쪼갠다. 소수부는 반올림 없이 버린다. */
function toWon(amount: string): { sign: string; digits: string } {
  const parsed = DECIMAL.exec(amount.trim());
  if (!parsed) {
    throw new Error('INVALID_AMOUNT');
  }

  const digits = parsed[2].replace(/^0+(?=\d)/, '');
  // 소수를 버려 0이 된 음수(-0.5 등)는 부호를 남기지 않는다.
  return { sign: digits === '0' ? '' : parsed[1], digits };
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+$)/g, ',');
}

/** 원 단위 정수 표기. "12345" → "12,345원" */
export function formatKRW(amount: string): string {
  const { sign, digits } = toWon(amount);
  return `${sign}${group(digits)}원`;
}

/** 타일·축 눈금용 축약. "1234567" → "123만원", "12345" → "1.2만원", "9000" → "9,000원" */
export function formatCompactKRW(amount: string): string {
  const { sign, digits } = toWon(amount);

  // 1만원 미만은 축약하지 않는다.
  if (digits.length <= 4) {
    return `${sign}${group(digits)}원`;
  }

  const man = digits.slice(0, -4);
  if (man.length > 1) {
    return `${sign}${group(man)}만원`;
  }

  // 10만원 미만일 때만 소수 첫째 자리를 보인다. 0이면 떼고 쓴다.
  const tenth = digits[digits.length - 4];
  return tenth === '0' ? `${sign}${man}만원` : `${sign}${man}.${tenth}만원`;
}
