import { describe, expect, it } from 'vitest';

import { assertProductionEnv, isDevLoginEnabled } from './env';

// NodeJS.ProcessEnv는 NODE_ENV를 좁은 리터럴로 선언하므로 테스트용 캐스트가 필요하다.
function env(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

describe('isDevLoginEnabled', () => {
  it('개발 환경 + 플래그 "true"면 켜진다', () => {
    expect(isDevLoginEnabled(env({ NODE_ENV: 'development', ENABLE_DEV_LOGIN: 'true' }))).toBe(true);
  });

  it('test 환경에서도 플래그가 "true"면 켜진다', () => {
    expect(isDevLoginEnabled(env({ NODE_ENV: 'test', ENABLE_DEV_LOGIN: 'true' }))).toBe(true);
  });

  it('프로덕션이면 플래그가 켜져 있어도 꺼진다', () => {
    expect(isDevLoginEnabled(env({ NODE_ENV: 'production', ENABLE_DEV_LOGIN: 'true' }))).toBe(false);
  });

  it('플래그가 없으면 꺼진다', () => {
    expect(isDevLoginEnabled(env({ NODE_ENV: 'development' }))).toBe(false);
  });

  // 'true' 외의 변형을 받아주면 "켠 적 없는데 켜져 있는" 상태가 생긴다.
  it.each(['TRUE', 'True', '1', 'yes', 'on', ' true', ''])(
    '플래그 변형 %o 는 꺼진 것으로 본다',
    (value) => {
      expect(isDevLoginEnabled(env({ NODE_ENV: 'development', ENABLE_DEV_LOGIN: value }))).toBe(
        false,
      );
    },
  );
});

describe('assertProductionEnv', () => {
  it('프로덕션에서 dev 로그인이 켜져 있으면 throw 한다', () => {
    expect(() => assertProductionEnv(env({ NODE_ENV: 'production', ENABLE_DEV_LOGIN: 'true' }))).toThrow();
  });

  it('프로덕션이어도 플래그가 없으면 통과한다', () => {
    expect(() => assertProductionEnv(env({ NODE_ENV: 'production' }))).not.toThrow();
  });

  it('프로덕션이 아니면 플래그가 켜져 있어도 통과한다', () => {
    expect(() =>
      assertProductionEnv(env({ NODE_ENV: 'development', ENABLE_DEV_LOGIN: 'true' })),
    ).not.toThrow();
  });

  it('프로덕션 + 플래그 변형은 통과한다 — isDevLoginEnabled와 판정이 같다', () => {
    expect(() => assertProductionEnv(env({ NODE_ENV: 'production', ENABLE_DEV_LOGIN: 'TRUE' }))).not.toThrow();
  });
});
