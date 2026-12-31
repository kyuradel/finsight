import { describe, expect, it, vi } from 'vitest';

import { withRetry } from '@/services/anthropic/retry';

function apiError(status: number): Error & { status: number } {
  return Object.assign(new Error(`status ${status}`), { status });
}

describe('withRetry', () => {
  it('성공하면 그대로 돌려준다', async () => {
    const fn = vi.fn().mockResolvedValue('ok');

    await expect(withRetry(fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('429 뒤 성공하면 결과를 돌려준다', async () => {
    const fn = vi.fn().mockRejectedValueOnce(apiError(429)).mockResolvedValue('ok');

    await expect(withRetry(fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('최대 2회까지만 재시도한다', async () => {
    const fn = vi.fn().mockRejectedValue(apiError(529));

    await expect(withRetry(fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(3);
  }, 30_000);

  it.each([400, 401, 404, 422])('%d는 재시도하지 않는다', async (status) => {
    const fn = vi.fn().mockRejectedValue(apiError(status));

    await expect(withRetry(fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('상태 코드 없는 일반 에러는 재시도하지 않는다', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('INVALID_MAPPING'));

    await expect(withRetry(fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('연결 오류는 재시도한다', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))
      .mockResolvedValue('ok');

    await expect(withRetry(fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
