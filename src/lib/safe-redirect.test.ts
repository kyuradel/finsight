import { describe, expect, it } from 'vitest';

import { safeInternalPath } from './safe-redirect';

const FALLBACK = '/dashboard';

describe('safeInternalPath', () => {
  it.each(['/dashboard', '/dashboard?statement=1', '/upload', '/settings#plan', '/'])(
    '내부 경로 %o 는 그대로 통과시킨다',
    (path) => {
      expect(safeInternalPath(path, FALLBACK)).toBe(path);
    },
  );

  it.each([
    ['https://evil.com', '절대 URL'],
    ['http://evil.com', '절대 URL'],
    ['javascript:alert(1)', '스킴'],
    ['data:text/html,<script>', '스킴'],
    ['//evil.com', '프로토콜 상대 경로'],
    ['/\\evil.com', '백슬래시 변형'],
    ['%2f%2fevil.com', '퍼센트 인코딩 위장'],
    ['/%5Cevil.com', '백슬래시 퍼센트 인코딩'],
    ['/dashboard\nLocation: https://evil.com', '개행'],
    ['/dashboard\r\nSet-Cookie: a=b', '제어문자'],
    ['dashboard', '상대 경로'],
    ['', '빈 문자열'],
    [null, 'null'],
  ])('%o (%s) 는 거부하고 fallback을 돌려준다', (raw) => {
    expect(safeInternalPath(raw, FALLBACK)).toBe(FALLBACK);
  });

  it('디코딩할 수 없는 값은 거부한다', () => {
    expect(safeInternalPath('/%E0%A4%A', FALLBACK)).toBe(FALLBACK);
  });

  it('throw 하지 않는다', () => {
    expect(() => safeInternalPath('%', FALLBACK)).not.toThrow();
  });
});
