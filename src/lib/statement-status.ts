// 명세서 진행 단계와 그 상태에서 사용자가 할 수 있는 일.
//
// 정본은 docs/USER_FLOWS.md 3절 상태 기계다. 화면과 라우트는 상태 문자열을 직접
// 비교하지 말고 이 함수들을 쓴다 — 분기 조건이 여러 파일에 흩어지면 상태 하나를
// 추가할 때 전부 틀어진다.

export const STATEMENT_STATUSES = [
  'parsing',
  'mapping',
  'mapped',
  'categorizing',
  'categorized',
  'analyzing',
  'ready',
  'parse_failed',
  'mapping_failed',
  'no_valid_rows',
  'categorize_failed',
  'insight_failed',
] as const;

export type StatementStatus = (typeof STATEMENT_STATUSES)[number];

/** 종료 상태는 'ready'와 'parse_failed' 둘뿐이다. 나머지는 전부 복구 경로가 있는 중간 상태다. */
export function isTerminal(status: StatementStatus): boolean {
  return status === 'ready' || status === 'parse_failed';
}

export function isFailure(status: StatementStatus): boolean {
  return status.endsWith('_failed') || status === 'no_valid_rows';
}

/**
 * 분석(POST /api/analyze)이 이미 돌고 있는 상태인지. 동시 실행 가드가 이 판정을 쓴다 —
 * 라우트가 상태 문자열을 직접 비교하면 상태를 하나 추가할 때 가드가 조용히 빗나간다.
 */
export function isAnalysisRunning(status: StatementStatus): boolean {
  return status === 'categorizing' || status === 'analyzing';
}

export type NextAction = 'wait' | 'retry_analyze' | 'fix_mapping' | 'reupload' | 'none';

/** 화면 하단의 행동은 이 값으로 분기한다. */
export function nextAction(status: StatementStatus): NextAction {
  switch (status) {
    case 'ready':
      return 'none';
    case 'parse_failed':
      return 'reupload';
    case 'mapping_failed':
    case 'no_valid_rows':
      return 'fix_mapping';
    // 적재는 끝났고 분석만 시작되지 않은 상태다. 업로드 응답을 받은 직후 탭을 닫으면
    // 여기서 멈추는데, 'wait'로 두면 아무것도 돌아가지 않는데 영원히 진행 바를 본다.
    case 'mapped':
    case 'categorize_failed':
    case 'insight_failed':
      return 'retry_analyze';
    default:
      return 'wait';
  }
}
