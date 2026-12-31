import { describe, expect, it } from 'vitest';

import { sumAmounts } from '@/lib/money';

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
