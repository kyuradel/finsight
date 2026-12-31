import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DAILY_UPLOAD_LIMIT, isOverDailyLimit } from '@/lib/rate-limit';

describe('isOverDailyLimit', () => {
  it('상한 직전은 통과한다', () => {
    expect(isOverDailyLimit(DAILY_UPLOAD_LIMIT - 1)).toBe(false);
  });

  it('상한과 같으면 통과한다', () => {
    expect(isOverDailyLimit(DAILY_UPLOAD_LIMIT)).toBe(false);
  });

  it('상한을 넘으면 거부한다', () => {
    expect(isOverDailyLimit(DAILY_UPLOAD_LIMIT + 1)).toBe(true);
  });

  it('0건은 통과한다', () => {
    expect(isOverDailyLimit(0)).toBe(false);
  });
});

describe('상한 값의 출처', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/statements/route.ts'), 'utf8');

  it('업로드 라우트는 판정 함수를 쓴다', () => {
    expect(route).toContain('isOverDailyLimit');
  });

  it('업로드 라우트에 상한 숫자가 중복해 박혀 있지 않다', () => {
    expect(route).not.toMatch(/(?<![\w.-])20(?![\w.-])/);
  });
});
