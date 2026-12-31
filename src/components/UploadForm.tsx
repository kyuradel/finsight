'use client';

import { useState } from 'react';

import AnalysisProgress, { type StatementProgress } from '@/components/AnalysisProgress';
import { MAPPING_ROLES, headerLabel, mappingLine } from '@/lib/column-mapping';
import type { ColumnMapping } from '@/services/anthropic/types';
import type { Plan } from '@/types/db';

type UploadResult = {
  statementId?: string;
  status?: string;
  mapping?: ColumnMapping;
  headers?: string[];
  inserted?: number;
  skipped?: number;
  error?: string;
};

function defaultMapping(headers: string[] | undefined): ColumnMapping | null {
  return headers && headers.length >= MAPPING_ROLES.length
    ? { date: 0, merchant: 1, amount: 2 }
    : null;
}

export default function UploadForm({ plan }: { plan: Plan }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [draft, setDraft] = useState<ColumnMapping | null>(null);
  const [analysis, setAnalysis] = useState<{
    statementId: string;
    initial: StatementProgress;
  } | null>(null);
  const [pending, setPending] = useState(false);

  /**
   * 업로드가 끝나면 사용자 조작 없이 분석으로 이어간다 (ADR-014). "분석하기" 버튼을 두면
   * 업로드만 하고 떠난 상태가 생기고, 그 상태를 처리할 화면이 또 필요해진다.
   *
   * 응답을 기다리지 않는다 — 진행 상황은 statements.status를 폴링해서 읽는다.
   */
  async function startAnalysis(statementId: string) {
    setPending(true);
    try {
      await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ statementId }),
      });
    } catch {
      // 실패 사유는 statements.error에 남는다. 폴링이 그걸 읽어 화면에 띄운다.
    } finally {
      setPending(false);
    }
  }

  async function submit(mapping: ColumnMapping | null, previousId?: string) {
    if (!file) return;

    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      if (mapping) form.set('mapping', JSON.stringify(mapping));

      const response = await fetch('/api/statements', { method: 'POST', body: form });
      const body: UploadResult = await response.json();

      setResult(body);
      // 자동 매핑이 실패해도 헤더만 있으면 수동 매핑으로 바로 이어간다.
      setDraft(body.mapping ?? defaultMapping(body.headers));

      // 새 적재에 성공한 뒤에 직전 명세서를 지운다. 순서를 뒤집으면 재제출이 실패했을 때
      // 이전 명세서도 새 명세서도 없는 상태로 떨어진다.
      if (response.ok && previousId) {
        await fetch(`/api/statements/${previousId}`, { method: 'DELETE' });
      }

      if (response.ok && body.status === 'mapped' && body.statementId) {
        setAnalysis({
          statementId: body.statementId,
          initial: {
            status: 'mapped',
            error: null,
            counts: {
              inserted: body.inserted ?? 0,
              skipped: body.skipped ?? 0,
              categorized: 0,
            },
            mapping: body.mapping ?? null,
            headers: body.headers ?? null,
          },
        });
        void startAnalysis(body.statementId);
      }
    } catch {
      setResult({ error: '업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.' });
    } finally {
      setBusy(false);
    }
  }

  // 적재에 성공하면 화면은 진행 상태로 넘어간다. 여기서부터는 statements.status가 정본이다.
  if (analysis) {
    return (
      <AnalysisProgress
        statementId={analysis.statementId}
        plan={plan}
        initial={analysis.initial}
        pending={pending}
      />
    );
  }

  const headers = result?.headers;

  return (
    <div className="space-y-4 rounded-lg border border-border bg-surface p-6">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(null);
        }}
      >
        <div className="space-y-1">
          <label htmlFor="csv" className="block text-sm text-ink-secondary">
            CSV 파일
          </label>
          <input
            id="csv"
            type="file"
            accept=".csv,text/csv"
            required
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setResult(null);
              setDraft(null);
            }}
            className="w-full rounded-md border border-border bg-surface px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-[--ink-primary]"
          />
        </div>

        <button
          type="submit"
          disabled={!file || busy}
          className="rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90 disabled:opacity-40"
        >
          {busy ? '읽는 중…' : '올리기'}
        </button>
      </form>

      {result?.error && <p className="text-sm leading-relaxed text-[#d03b3b]">{result.error}</p>}

      {result?.mapping && headers && (
        <div className="space-y-1">
          <p className="text-sm font-medium text-ink-muted">읽은 컬럼</p>
          <p className="text-sm text-ink-secondary">{mappingLine(headers, result.mapping)}</p>
        </div>
      )}

      {headers && draft && (
        <div className="space-y-3 border-t border-border pt-4">
          <p className="text-sm font-medium text-ink-muted">컬럼이 틀렸나요?</p>
          <div className="flex flex-wrap gap-3">
            {MAPPING_ROLES.map(([role, label]) => (
              <div key={role} className="space-y-1">
                <label htmlFor={`col-${role}`} className="block text-sm text-ink-secondary">
                  {label}
                </label>
                <select
                  id={`col-${role}`}
                  value={draft[role]}
                  onChange={(event) =>
                    setDraft({ ...draft, [role]: Number(event.target.value) })
                  }
                  className="rounded-md border border-border bg-surface px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-[--ink-primary]"
                >
                  {headers.map((_, index) => (
                    <option key={index} value={index}>
                      {index}: {headerLabel(headers, index)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit(draft, result?.statementId)}
            className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page disabled:opacity-40"
          >
            이 컬럼으로 다시 읽기
          </button>
        </div>
      )}
    </div>
  );
}
