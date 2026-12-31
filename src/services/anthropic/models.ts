// ADR-004: 작업별 모델 분리. 호출부에 모델명을 문자열로 박지 않는다.
// 모델 ID에 날짜 접미사를 붙이지 않는다.

/** 헤더 매핑·가맹점 분류 — 좁은 라벨링 작업이라 상위 모델의 이득이 거의 없다. */
export const MAPPING_MODEL = 'claude-haiku-4-5';

/** 가맹점 분류. 호출량이 가장 많은 작업이라 모델 선택이 원가를 지배한다. */
export const CLASSIFY_MODEL = 'claude-haiku-4-5';

/**
 * 자연어 인사이트. 품질 차가 사용자에게 바로 드러나는데 분석당 1회뿐이라 상위 모델을
 * 써도 원가 영향이 작다.
 */
export const INSIGHT_MODEL = 'claude-opus-5';

/**
 * 이상 거래 설명. 탐지 자체는 LLM을 쓰지 않는다 (ADR-017) — 이 모델은 코드가 이미 찾아낸
 * 항목에 문장을 붙이는 데에만 쓰이고, 분석당 1회뿐이다.
 */
export const ANOMALY_MODEL = 'claude-opus-5';
