'use client';

import './globals.css';

/**
 * 루트 레이아웃까지 깨졌을 때의 마지막 경계. layout.tsx가 렌더되지 않으므로
 * html/body를 직접 그린다. 여기서도 원인은 노출하지 않고 digest만 보여준다.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ko">
      <body className="antialiased">
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-12">
          <h1 className="text-2xl font-semibold">문제가 생겼습니다</h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            화면을 불러오지 못했습니다. 다시 시도해 주세요.
          </p>
          {error.digest && (
            <p className="text-sm tabular-nums text-ink-muted">오류 번호 {error.digest}</p>
          )}
          <button
            type="button"
            onClick={reset}
            className="rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
          >
            다시 시도
          </button>
        </main>
      </body>
    </html>
  );
}
