// 개발용 우회로(dev 로그인)의 이중 게이트.
//
// 조건이 둘인 이유: NODE_ENV 단독이면 프리뷰 배포에서 열리고, 플래그 단독이면
// 프로덕션에서 실수로 켤 수 있다. 둘 다 만족할 때만 문이 존재한다.
// 판정은 이 두 함수에만 둔다 — 호출부에서 process.env를 직접 보지 않는다.

/** 플래그 값은 정확히 'true'만 인정한다. 'TRUE'·'1'·'yes'는 켠 것으로 보지 않는다. */
export function isDevLoginEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV !== 'production' && env.ENABLE_DEV_LOGIN === 'true';
}

/**
 * 프로덕션 빌드에서 dev 로그인이 켜져 있으면 빌드를 멈춘다 (next.config.ts에서 호출).
 * 런타임에 조용히 꺼주지 않는 이유: 켜 둔 사람은 켜진 줄 알고 배포하므로,
 * 배포 전에 실패로 드러나야 한다.
 */
export function assertProductionEnv(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' && env.ENABLE_DEV_LOGIN === 'true') {
    throw new Error(
      'ENABLE_DEV_LOGIN=true in a production build. 개발용 로그인은 프로덕션에 존재할 수 없다.',
    );
  }
}
