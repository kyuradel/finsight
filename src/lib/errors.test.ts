import { describe, expect, it } from 'vitest';

import { APP_ERROR_CODES, userMessage } from '@/lib/errors';

const HANGUL = /[가-힣]/;

describe('userMessage', () => {
  it('모든 코드가 한국어 문장을 돌려준다', () => {
    for (const code of APP_ERROR_CODES) {
      const message = userMessage(code);

      expect(message).not.toBe('');
      expect(message).toMatch(HANGUL);
    }
  });

  it('모든 문장이 사용자가 할 수 있는 일로 끝난다', () => {
    for (const code of APP_ERROR_CODES) {
      // 무엇이 잘못됐는지만 알려주고 끝나면 사용자는 다음 행동을 알 수 없다.
      expect(userMessage(code)).toMatch(/주세요\.$|있습니다\.$/);
    }
  });

  it('건수를 받으면 문장에 넣는다', () => {
    expect(userMessage('TOO_MANY_ROWS', { count: 2500 })).toContain('2500');
  });

  it('건수가 없어도 문장이 깨지지 않는다', () => {
    const message = userMessage('TOO_MANY_ROWS');

    expect(message).not.toContain('{');
    expect(message).toMatch(HANGUL);
  });

  it('재시도 가능 시각을 받으면 문장에 넣는다', () => {
    expect(userMessage('RATE_LIMITED', { when: '12월 31일 오후 3:00' })).toContain('오후 3:00');
  });

  it('알 수 없는 코드는 UNKNOWN 문장으로 떨어진다', () => {
    expect(userMessage('NOT_A_CODE' as never)).toBe(userMessage('UNKNOWN'));
  });
});
