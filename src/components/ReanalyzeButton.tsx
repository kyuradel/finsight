'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * 카테고리를 고치면 집계와 차트는 즉시 바뀌지만 인사이트·이상 거래는 예전 분류를 기준으로
 * 만들어진 상태다 (USER_FLOWS S9).
 *
 * 수정할 때마다 자동으로 재생성하지 않는다 — Opus 호출이 사용자 조작 횟수에 비례하면
 * 비용이 통제되지 않는다. 대신 버튼을 상시 둔다. 수정이 실제로 있었는지 추적하지 않는
 * 이유도 같다: 타임스탬프 비교를 더해서 얻는 것이 안내 문구의 노출 여부 하나뿐이고,
 * POST /api/analyze는 멱등이라 눌러도 손해가 없다.
 */

const FAILED = '다시 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.';

export default function ReanalyzeButton({ statementId }: { statementId: string }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run() {
    setRunning(true);
    setFailed(false);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ statementId }),
      });
      if (!response.ok) throw new Error('ANALYZE_FAILED');
    } catch {
      setFailed(true);
      setRunning(false);
      return;
    }

    setRunning(false);
    router.refresh();
  }

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <p className="text-sm leading-relaxed text-ink-secondary">
        분류를 수정하면 다시 분석해야 반영됩니다.
      </p>
      <button
        type="button"
        disabled={running}
        onClick={() => void run()}
        className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page disabled:opacity-60"
      >
        {running ? '다시 분석하는 중' : '다시 분석'}
      </button>
      {failed && (
        <p role="status" className="text-sm leading-relaxed text-[#d03b3b]">
          {FAILED}
        </p>
      )}
    </div>
  );
}
