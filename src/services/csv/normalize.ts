// 금액은 숫자 문자열로만 다룬다. number로 바꾸면 큰 금액에서 정밀도가 깨지고
// DB numeric 왕복과 어긋난다 (src/lib/format.ts와 같은 규칙).

const WRAPPED = /^\((.*)\)$/;
const NUMERIC = /^([+-]?)(\d+(?:\.\d+)?)$/;
const ZERO = /^0+(?:\.0+)?$/;

/** "15,400원" → "15400", "(12,000)" → "-12000" */
export function normalizeAmount(raw: string): string {
  const wrapped = WRAPPED.exec(raw.trim());
  const body = (wrapped ? wrapped[1] : raw).replace(/[\s,₩원]/g, '');

  const parsed = NUMERIC.exec(body);
  if (!parsed) {
    throw new Error('INVALID_AMOUNT');
  }

  const digits = parsed[2];
  const negative = wrapped !== null || parsed[1] === '-';

  return negative && !ZERO.test(digits) ? `-${digits}` : digits;
}

const SEPARATED = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/;
const COMPACT = /^(\d{4})(\d{2})(\d{2})$/;

/**
 * "2026.01.05", "20260105", "2026-01-05 13:22:10" → "2026-01-05"
 * date-only 문자열로만 다룬다. Date 객체로 바꾸면 서버(UTC)와 사용자(KST) 사이에서 하루가 밀린다.
 */
export function normalizeDate(raw: string): string {
  const datePart = raw.trim().split(/\s+/)[0];
  const parsed = SEPARATED.exec(datePart) ?? COMPACT.exec(datePart);
  if (!parsed) {
    throw new Error('INVALID_DATE');
  }

  const month = Number(parsed[2]);
  const day = Number(parsed[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error('INVALID_DATE');
  }

  return `${parsed[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
