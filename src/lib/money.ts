// 금액 합산. DB의 numeric을 문자열로 받아 문자열로 돌려준다.
//
// Number로 더하지 않는 이유는 src/lib/format.ts와 같다 — 금액이 커지면 배정밀도의
// 정수 한계를 넘어 조용히 틀린 합계가 나온다. BigInt는 부동소수점이 아니라 임의 정밀도
// 정수이므로 이 규칙을 지키면서 자리수 조작을 손으로 짜지 않아도 된다.

const DECIMAL = /^(-?\d+)(?:\.\d+)?$/;

/** format.ts와 같은 규칙: 원 단위 정수부만 쓰고 소수부는 반올림 없이 버린다. */
function toWon(amount: string): bigint {
  const parsed = DECIMAL.exec(amount.trim());
  if (!parsed) {
    throw new Error('INVALID_AMOUNT');
  }

  return BigInt(parsed[1]);
}

/**
 * 합계도 문자열이다. 음수와 0은 정상 결과다 (환불이 더 많은 카테고리).
 *
 * 리터럴(`0n`) 대신 `BigInt(0)`을 쓰는 것은 tsconfig의 target이 ES2017이기 때문이다.
 */
export function sumAmounts(amounts: string[]): string {
  return amounts.reduce((total, amount) => total + toWon(amount), BigInt(0)).toString();
}
