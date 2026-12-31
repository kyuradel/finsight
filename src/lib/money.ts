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

/** 원 단위 정수 표기. 같은 금액인지 묶거나 맵의 키로 쓸 때의 정본이다. */
export function wonAmount(amount: string): string {
  return toWon(amount).toString();
}

/** 오름차순 비교자(-1/0/1). Number로 바꾸면 큰 금액에서 순서가 조용히 틀어진다. */
export function compareAmounts(a: string, b: string): number {
  const left = toWon(a);
  const right = toWon(b);

  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * 중앙값. 평균을 쓰지 않는 이유는 고액 거래 한 건이 평균을 끌어올려 자기 자신을 정상
 * 범위로 만들기 때문이다 (ADR-017).
 *
 * 짝수 개면 가운데 두 값의 평균을 정수로 버린다. 빈 배열은 '0'이다 — 호출부가 그 값을
 * 보고 탐지를 포기할 수 있어야 하고, 여기서 throw 하면 "표본 없음"이 실패로 올라간다.
 */
export function medianAmount(amounts: string[]): string {
  if (amounts.length === 0) return '0';

  const sorted = amounts.map(toWon).sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
  const middle = sorted.length >> 1;

  if (sorted.length % 2 === 1) return sorted[middle].toString();
  return ((sorted[middle - 1] + sorted[middle]) / BigInt(2)).toString();
}

/** amount가 base의 threshold배를 넘는가. threshold는 정수 배수다. */
export function exceedsMultiple(amount: string, base: string, threshold: number): boolean {
  return toWon(amount) > toWon(base) * BigInt(threshold);
}

/**
 * 소수 첫째 자리까지의 배수 문자열("7.2"). 나눗셈을 BigInt 안에 가둬 금액 자체가
 * 부동소수점으로 바뀌지 않게 한다. base는 0보다 커야 한다.
 */
export function amountMultiple(amount: string, base: string): string {
  const tenths = (toWon(amount) * BigInt(10)) / toWon(base);

  return `${tenths / BigInt(10)}.${tenths % BigInt(10)}`;
}
