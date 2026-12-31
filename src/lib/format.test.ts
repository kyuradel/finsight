import { describe, expect, it } from 'vitest';

import { formatCompactKRW, formatKRW } from '@/lib/format';

describe('formatKRW', () => {
  it('천 단위 구분자를 넣고 원을 붙인다', () => {
    expect(formatKRW('12345')).toBe('12,345원');
  });

  it('0원을 그대로 표기한다', () => {
    expect(formatKRW('0')).toBe('0원');
  });

  it('음수(환불·취소)는 부호를 유지한다', () => {
    expect(formatKRW('-3000')).toBe('-3,000원');
  });

  it('구분자 경계에서 자리수가 밀리지 않는다', () => {
    expect(formatKRW('999')).toBe('999원');
    expect(formatKRW('1000')).toBe('1,000원');
  });

  it('큰 값도 3자리마다 끊는다', () => {
    expect(formatKRW('1234567890')).toBe('1,234,567,890원');
  });

  it('소수점은 반올림하지 않고 버린다', () => {
    expect(formatKRW('12345.9')).toBe('12,345원');
    expect(formatKRW('-12345.9')).toBe('-12,345원');
    expect(formatKRW('0.9')).toBe('0원');
  });

  it('소수를 버려 0이 되면 음수 부호를 남기지 않는다', () => {
    expect(formatKRW('-0.5')).toBe('0원');
  });

  it('앞자리 0을 떼고 표기한다', () => {
    expect(formatKRW('007')).toBe('7원');
  });

  it('숫자가 아닌 문자열은 거부한다', () => {
    expect(() => formatKRW('1,234')).toThrow();
  });
});

describe('formatCompactKRW', () => {
  it('1만원 미만은 원 단위로 그대로 쓴다', () => {
    expect(formatCompactKRW('0')).toBe('0원');
    expect(formatCompactKRW('9000')).toBe('9,000원');
    expect(formatCompactKRW('9999')).toBe('9,999원');
  });

  it('1만원 경계에서 만 단위로 바뀐다', () => {
    expect(formatCompactKRW('10000')).toBe('1만원');
  });

  it('10만원 미만은 소수 첫째 자리까지 쓴다', () => {
    expect(formatCompactKRW('12345')).toBe('1.2만원');
    expect(formatCompactKRW('99999')).toBe('9.9만원');
  });

  it('10만원부터는 소수를 떼고 정수 만 단위로 쓴다', () => {
    expect(formatCompactKRW('100000')).toBe('10만원');
    expect(formatCompactKRW('1234567')).toBe('123만원');
  });

  it('만 단위 정수부에도 천 단위 구분자를 넣는다', () => {
    expect(formatCompactKRW('99999999')).toBe('9,999만원');
  });

  it('음수도 같은 규칙으로 축약한다', () => {
    expect(formatCompactKRW('-12345')).toBe('-1.2만원');
    expect(formatCompactKRW('-1234567')).toBe('-123만원');
  });

  it('소수점이 섞여 있어도 버리고 축약한다', () => {
    expect(formatCompactKRW('12345.67')).toBe('1.2만원');
  });
});
