'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { mappingLine } from '@/lib/column-mapping';
import { nextAction, type StatementStatus } from '@/lib/statement-status';
import type { ColumnMapping } from '@/services/anthropic/types';
import type { Plan } from '@/types/db';

/**
 * 진행 화면. 상태의 정본은 statements.status이고 이 컴포넌트는 그것을 읽어 표시할 뿐이다 —
 * 클라이언트 state에 진행을 쥐고 있으면 새로고침 한 번에 전부 사라진다.
 *
 * 실패 문장도 statements.error를 그대로 쓴다. 프론트에서 문구를 새로 만들면 같은 실패가
 * 화면마다 다르게 표현된다.
 */

export type StatementProgress = {
  status: StatementStatus;
  error: string | null;
  counts: { inserted: number; skipped: number; categorized: number };
  mapping: ColumnMapping | null;
  headers: string[] | null;
};

const POLL_MS = 2000;

/** 2분. 무한 폴링을 돌리면 탭을 열어둔 사용자가 서버를 계속 때린다. */
const POLL_LIMIT_MS = 2 * 60 * 1000;

const STEP_LABELS = ['파싱', '매핑', '분류', '인사이트'] as const;

/** 상태가 네 단계 중 어디인지. ready는 전부 지난 것으로 본다. */
function stepIndex(status: StatementStatus): number {
  switch (status) {
    case 'parsing':
    case 'parse_failed':
      return 0;
    case 'mapping':
    case 'mapping_failed':
    case 'no_valid_rows':
      return 1;
    case 'mapped':
    case 'categorizing':
    case 'categorized':
    case 'categorize_failed':
      return 2;
    default:
      return 3;
  }
}

export default function AnalysisProgress({
  statementId,
  plan,
  initial,
  pending = false,
}: {
  statementId: string;
  plan: Plan;
  initial?: StatementProgress;
  /** 이 탭에서 보낸 분석 요청이 아직 응답하지 않았다. */
  pending?: boolean;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<StatementProgress | null>(initial ?? null);
  const [polling, setPolling] = useState(true);
  const [stalled, setStalled] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/statements/${statementId}/status`);
    if (!response.ok) return;

    const body = (await response.json()) as StatementProgress;
    setProgress(body);

    // 기다릴 일이 없는 상태가 되면 폴링을 멈춘다.
    if (nextAction(body.status) !== 'wait') {
      setPolling(false);
    }
  }, [statementId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!polling) return;

    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - startedAt >= POLL_LIMIT_MS) {
        setPolling(false);
        setStalled(true);
        return;
      }
      void load();
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [polling, load]);

  const status = progress?.status;
  const done = status !== undefined && nextAction(status) === 'none';

  useEffect(() => {
    if (done) {
      router.push(`/dashboard?statement=${statementId}`);
    }
  }, [done, router, statementId]);

  // 분석 요청을 보낸 직후에는 상태가 아직 'mapped'다. 그 사이에 재시도 버튼을 띄우면
  // 사용자가 방금 시작된 분석을 한 번 더 시작시킨다.
  const action = status === undefined ? 'wait' : nextAction(status);
  const resolvedAction = pending && action === 'retry_analyze' ? 'wait' : action;

  const steps = plan === 'pro' ? STEP_LABELS : STEP_LABELS.slice(0, 3);
  const current = status === undefined ? 0 : stepIndex(status);
  const percent = Math.round((Math.min(current + 1, steps.length) / steps.length) * 100);

  function recheck() {
    setStalled(false);
    setPolling(true);
    void load();
  }

  function retry() {
    setStalled(false);
    setPolling(true);
    void fetch('/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ statementId }),
    }).then(() => load());
  }

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
      <ol className="flex flex-wrap gap-3 text-sm">
        {steps.map((label, index) => (
          <li
            key={label}
            aria-current={index === current ? 'step' : undefined}
            className={index <= current ? 'text-ink-primary' : 'text-ink-muted'}
          >
            {label}
          </li>
        ))}
      </ol>

      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 w-full bg-grid"
      >
        <div
          className="h-1 bg-ink-primary transition-[width] duration-150"
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* 매핑 결과는 표시만 한다. 흐름을 멈추고 확인받지 않는다 — 틀렸다고 본 사용자만
          수정 경로로 들어간다. */}
      {progress?.mapping && progress.headers && (
        <p className="text-sm text-ink-secondary">
          {mappingLine(progress.headers, progress.mapping)}
        </p>
      )}

      {progress && progress.counts.inserted > 0 && (
        <p className="text-sm tabular-nums text-ink-secondary">
          {progress.counts.inserted}건을 불러왔고 {progress.counts.skipped}건은 건너뛰었습니다.
          {progress.counts.categorized > 0 && ` 분류 ${progress.counts.categorized}건.`}
        </p>
      )}

      {progress?.error && (
        <p className="text-sm leading-relaxed text-[#d03b3b]">{progress.error}</p>
      )}

      {resolvedAction === 'wait' &&
        (stalled ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-ink-secondary">
              분석이 아직 끝나지 않았습니다.
            </p>
            <button
              type="button"
              onClick={recheck}
              className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
            >
              다시 확인
            </button>
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-ink-secondary">
            분석하고 있습니다. 이 창을 닫아도 계속 진행됩니다.
          </p>
        ))}

      {resolvedAction === 'retry_analyze' && (
        <button
          type="button"
          onClick={retry}
          className="rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
        >
          분석 다시 시도
        </button>
      )}

      {resolvedAction === 'fix_mapping' && (
        <Link
          href="/upload"
          className="inline-block rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
        >
          컬럼 다시 지정하기
        </Link>
      )}

      {resolvedAction === 'reupload' && (
        <Link
          href="/upload"
          className="inline-block rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
        >
          다시 업로드
        </Link>
      )}

      {resolvedAction === 'none' && (
        <Link
          href={`/dashboard?statement=${statementId}`}
          className="inline-block rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
        >
          대시보드로 이동
        </Link>
      )}
    </div>
  );
}
