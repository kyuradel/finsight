import { describe, expect, it } from 'vitest';

import { normalizeAmount, normalizeDate } from '@/services/csv/normalize';

describe('normalizeAmount', () => {
  it('콤마와 원 표기를 떼고 숫자 문자열을 돌려준다', () => {
    expect(normalizeAmount('15,400원')).toBe('15400');
    expect(normalizeAmount(' 5 600 ')).toBe('5600');
    expect(normalizeAmount('₩3,200')).toBe('3200');
  });

  it('괄호로 감싼 취소 거래를 음수로 바꾼다', () => {
    expect(normalizeAmount('(12,000)')).toBe('-12000');
    expect(normalizeAmount('(4,990원)')).toBe('-4990');
  });

  it('선행 음수 부호를 보존한다', () => {
    expect(normalizeAmount('-3,000')).toBe('-3000');
  });

  it('0원을 문자열 "0"으로 살린다', () => {
    expect(normalizeAmount('0')).toBe('0');
    expect(normalizeAmount('0원')).toBe('0');
    expect(normalizeAmount('(0)')).toBe('0');
  });

  it('소수부를 그대로 보존한다', () => {
    expect(normalizeAmount('1,234.56')).toBe('1234.56');
  });

  it('큰 금액을 number로 바꾸지 않고 자리수를 보존한다', () => {
    expect(normalizeAmount('9,007,199,254,740,993원')).toBe('9007199254740993');
  });

  it('숫자가 없거나 빈 값은 거부한다', () => {
    expect(() => normalizeAmount('')).toThrow();
    expect(() => normalizeAmount('   ')).toThrow();
    expect(() => normalizeAmount('승인')).toThrow();
    expect(() => normalizeAmount('12-34')).toThrow();
  });
});

describe('normalizeDate', () => {
  it('구분자가 다른 날짜를 date-only 문자열로 통일한다', () => {
    expect(normalizeDate('2026-01-05')).toBe('2026-01-05');
    expect(normalizeDate('2026.01.05')).toBe('2026-01-05');
    expect(normalizeDate('2026/01/05')).toBe('2026-01-05');
    expect(normalizeDate('20260105')).toBe('2026-01-05');
  });

  it('시각이 붙어 있으면 날짜만 남긴다', () => {
    expect(normalizeDate('2026-01-05 13:22:10')).toBe('2026-01-05');
  });

  it('한 자리 월·일을 두 자리로 채운다', () => {
    expect(normalizeDate('2026-1-5')).toBe('2026-01-05');
  });

  it('2자리 연도를 거부한다', () => {
    expect(() => normalizeDate('26-1-5')).toThrow();
    expect(() => normalizeDate('26.01.05')).toThrow();
  });

  it('월·일만 있는 값을 거부한다', () => {
    expect(() => normalizeDate('01-05')).toThrow();
  });

  it('범위를 벗어난 월·일을 거부한다', () => {
    expect(() => normalizeDate('2026-13-05')).toThrow();
    expect(() => normalizeDate('2026-01-32')).toThrow();
  });

  it('빈 값과 날짜가 아닌 값을 거부한다', () => {
    expect(() => normalizeDate('')).toThrow();
    expect(() => normalizeDate('승인일')).toThrow();
  });
});
