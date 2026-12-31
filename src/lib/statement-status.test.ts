import { describe, expect, it } from 'vitest';

import {
  STATEMENT_STATUSES,
  isAnalysisRunning,
  isFailure,
  isTerminal,
  nextAction,
  type StatementStatus,
} from '@/lib/statement-status';

// 정본은 docs/USER_FLOWS.md 3절 상태 기계다. 상태를 추가하면 여기가 먼저 깨져야 한다.

describe('STATEMENT_STATUSES', () => {
  it('상태 기계의 12개 상태를 모두 담는다', () => {
    expect([...STATEMENT_STATUSES]).toEqual([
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
    ]);
  });

  it('중복이 없다', () => {
    expect(new Set(STATEMENT_STATUSES).size).toBe(STATEMENT_STATUSES.length);
  });
});

describe('isTerminal', () => {
  it('종료 상태는 정확히 둘이다', () => {
    expect(STATEMENT_STATUSES.filter(isTerminal)).toEqual(['ready', 'parse_failed']);
  });

  it('나머지는 전부 사용자가 다음 행동을 취할 수 있는 중간 상태다', () => {
    for (const status of STATEMENT_STATUSES) {
      if (isTerminal(status)) continue;
      expect(nextAction(status)).not.toBe('none');
    }
  });
});

describe('isFailure', () => {
  it('실패 상태 다섯 개를 가려낸다', () => {
    expect(STATEMENT_STATUSES.filter(isFailure)).toEqual([
      'parse_failed',
      'mapping_failed',
      'no_valid_rows',
      'categorize_failed',
      'insight_failed',
    ]);
  });

  it('ready는 종료 상태이지만 실패가 아니다', () => {
    expect(isTerminal('ready')).toBe(true);
    expect(isFailure('ready')).toBe(false);
  });
});

describe('isAnalysisRunning', () => {
  it('분석이 실제로 돌고 있는 두 상태만 가려낸다', () => {
    expect(STATEMENT_STATUSES.filter(isAnalysisRunning)).toEqual(['categorizing', 'analyzing']);
  });
});

describe('nextAction', () => {
  const EXPECTED: Record<StatementStatus, ReturnType<typeof nextAction>> = {
    parsing: 'wait',
    mapping: 'wait',
    // 'wait'가 아니다. 적재만 끝나고 분석 호출 전에 탭을 닫으면 이 상태로 남는데,
    // 기다리게 두면 아무것도 돌아가지 않는데 영원히 진행 바를 보게 된다.
    mapped: 'retry_analyze',
    categorizing: 'wait',
    categorized: 'wait',
    analyzing: 'wait',
    ready: 'none',
    parse_failed: 'reupload',
    mapping_failed: 'fix_mapping',
    no_valid_rows: 'fix_mapping',
    categorize_failed: 'retry_analyze',
    insight_failed: 'retry_analyze',
  };

  it('모든 상태가 정의된 행동을 가진다', () => {
    for (const status of STATEMENT_STATUSES) {
      expect(nextAction(status)).toBe(EXPECTED[status]);
    }
  });

  it('기다리라고 말하는 상태는 실제로 서버가 돌고 있는 상태뿐이다', () => {
    const waiting = STATEMENT_STATUSES.filter((status) => nextAction(status) === 'wait');

    expect(waiting).toEqual(['parsing', 'mapping', 'categorizing', 'categorized', 'analyzing']);
  });
});
