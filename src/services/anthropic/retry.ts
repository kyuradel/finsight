// Anthropic 호출의 재시도 정책. 이 Phase의 모든 호출이 이 함수를 공유한다.
//
// SDK 기본 재시도에 맡기지 않는 이유: 전체 소요 시간을 통제할 수 없다. 분석은
// Vercel 함수 시간 제한(300초) 안에서 끝나야 하므로 무한 백오프는 타임아웃으로 바뀔 뿐이다.

const MAX_ATTEMPTS = 3; // 최초 1회 + 재시도 2회
const BASE_DELAY_MS = 400;
const TOTAL_BUDGET_MS = 20_000;

const RETRYABLE_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN']);
const RETRYABLE_NAMES = new Set(['APIConnectionError', 'APIConnectionTimeoutError']);

/**
 * 재시도 대상은 일시적 실패뿐이다. 400번대 나머지는 요청이 잘못된 것이므로 다시 보내도 같고,
 * 스키마 검증 실패(상태 코드 없는 일반 에러)도 다시 보낼 이유가 없다.
 */
function isRetryable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const { status, code, name } = error as { status?: unknown; code?: unknown; name?: unknown };

  if (typeof status === 'number') {
    return status === 429 || status === 529 || status >= 500;
  }

  return (
    (typeof code === 'string' && RETRYABLE_CODES.has(code)) ||
    (typeof name === 'string' && RETRYABLE_NAMES.has(name))
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + TOTAL_BUDGET_MS;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS - 1 || !isRetryable(error)) {
        throw error;
      }

      // 지수 백오프 + 지터. 동시에 막힌 호출들이 같은 시점에 몰려 돌아오지 않게 한다.
      const delay = BASE_DELAY_MS * 2 ** attempt * (1 + Math.random());
      if (Date.now() + delay >= deadline) {
        throw error;
      }

      await sleep(delay);
    }
  }
}
