import { describe, expect, it } from 'vitest';

import {
  amountMultiple,
  compareAmounts,
  exceedsMultiple,
  medianAmount,
  sumAmounts,
  wonAmount,
} from '@/lib/money';

describe('sumAmounts', () => {
  it('빈 배열은 0이다', () => {
    expect(sumAmounts([])).toBe('0');
  });

  it('정수 문자열을 더한다', () => {
    expect(sumAmounts(['5600', '12800', '3200'])).toBe('21600');
  });

  it('환불(음수)을 빼고, 0원은 합계를 바꾸지 않는다', () => {
    expect(sumAmounts(['12000', '-12000', '0'])).toBe('0');
  });

  it('합계가 음수가 될 수 있다', () => {
    expect(sumAmounts(['4990', '-12000'])).toBe('-7010');
  });

  it('부동소수점 정밀도를 넘는 금액도 정확히 더한다', () => {
    // Number로 더하면 9007199254740994가 나오지 않는다.
    expect(sumAmounts(['9007199254740993', '1'])).toBe('9007199254740994');
  });

  it('소수부는 format.ts와 같은 규칙으로 버린다', () => {
    expect(sumAmounts(['0.5', '0.5'])).toBe('0');
    expect(sumAmounts(['1500.7'])).toBe('1500');
  });

  it('금액이 아닌 값은 거부한다', () => {
    expect(() => sumAmounts(['오천원'])).toThrow();
  });
});

describe('wonAmount', () => {
  it('원 단위 정수 문자열로 정규화한다', () => {
    expect(wonAmount('5600.00')).toBe('5600');
    expect(wonAmount(' -4990 ')).toBe('-4990');
  });
});

describe('compareAmounts', () => {
  it('오름차순 비교자다', () => {
    expect(compareAmounts('1000', '2000')).toBe(-1);
    expect(compareAmounts('2000', '1000')).toBe(1);
    expect(compareAmounts('1000', '1000.4')).toBe(0);
  });

  it('부동소수점 정밀도를 넘는 금액도 올바로 비교한다', () => {
    // Number로 바꾸면 둘 다 9007199254740992가 되어 0이 나온다.
    expect(compareAmounts('9007199254740993', '9007199254740992')).toBe(1);
  });
});

describe('medianAmount', () => {
  it('빈 배열은 0이다', () => {
    expect(medianAmount([])).toBe('0');
  });

  it('홀수 개면 가운데 값이다', () => {
    expect(medianAmount(['3000', '1000', '2000'])).toBe('2000');
  });

  it('짝수 개면 가운데 두 값의 평균을 버림한다', () => {
    expect(medianAmount(['1000', '2000', '3000', '4001'])).toBe('2500');
  });

  // 고액 한 건이 평균을 끌어올려 자기 자신을 정상 범위로 만드는 것을 막는다 (ADR-017).
  it('고액 한 건에 끌려가지 않는다', () => {
    expect(medianAmount(['1000', '1000', '1000', '1000', '9000000'])).toBe('1000');
  });
});

describe('exceedsMultiple', () => {
  it('배수를 넘을 때만 참이다', () => {
    expect(exceedsMultiple('50001', '10000', 5)).toBe(true);
    expect(exceedsMultiple('50000', '10000', 5)).toBe(false);
  });
});

describe('amountMultiple', () => {
  it('소수 첫째 자리까지의 배수 문자열이다', () => {
    expect(amountMultiple('72000', '10000')).toBe('7.2');
    expect(amountMultiple('80000', '10000')).toBe('8.0');
  });

  it('소수 둘째 자리는 버린다', () => {
    expect(amountMultiple('72990', '10000')).toBe('7.2');
  });
});
