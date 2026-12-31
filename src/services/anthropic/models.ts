// ADR-004: 작업별 모델 분리. 호출부에 모델명을 문자열로 박지 않는다.
// 모델 ID에 날짜 접미사를 붙이지 않는다.

/** 헤더 매핑·가맹점 분류 — 좁은 라벨링 작업이라 상위 모델의 이득이 거의 없다. */
export const MAPPING_MODEL = 'claude-haiku-4-5';

/** 가맹점 분류. 호출량이 가장 많은 작업이라 모델 선택이 원가를 지배한다. */
export const CLASSIFY_MODEL = 'claude-haiku-4-5';
