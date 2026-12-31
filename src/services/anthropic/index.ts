import { createFakeAnthropicService } from './fake';
import { createRealAnthropicService } from './real';
import type { AnthropicService } from './types';

/**
 * 키가 없으면 조용히 fake로 전환한다 (ADR-011). 호출하는 쪽은 어느 쪽인지 알지 못한다.
 *
 * 키 누락을 여기서 에러로 만들지 않는 이유: 키 없이 전 구간이 돌아가는 것이 mock-first의
 * 핵심이다. 프로덕션에서 키가 빠지는 위험은 빌드 가드가 막는다.
 */
export function getAnthropicService(): AnthropicService {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  return apiKey ? createRealAnthropicService(apiKey) : createFakeAnthropicService();
}
