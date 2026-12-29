/**
 * 미들웨어가 현재 경로를 심는 요청 헤더 이름.
 * Server Component는 pathname을 받지 못하므로 (app) 레이아웃 가드가 이 값을 읽어
 * 로그인 후 돌아올 경로를 만든다. 미들웨어와 레이아웃이 같은 이름을 써야 하므로
 * 의존성 없는 모듈에 둔다 — 미들웨어는 edge 런타임이라 next/headers를 import할 수 없다.
 */
export const PATHNAME_HEADER = 'x-finsight-pathname';
