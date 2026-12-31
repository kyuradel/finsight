'use client';

import Link from 'next/link';

/**
 * 앱 화면의 에러 경계. Next.js 기본 에러 화면이 뜨면 사용자가 할 수 있는 일이 없다.
 *
 * 원인을 노출하지 않는다 — 예외 메시지에는 내부 구조와 거래 값이 섞일 수 있다.
 * 사용자에게는 digest만 보여주고, 그걸로 로그를 찾는다.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-6">
      <h1 className="text-2xl font-semibold">문제가 생겼습니다</h1>
      <p className="text-sm leading-relaxed text-ink-secondary">
        요청을 처리하지 못했습니다. 다시 시도하거나 대시보드로 돌아가 주세요.
      </p>
      {error.digest && <p className="text-sm tabular-nums text-ink-muted">오류 번호 {error.digest}</p>}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90"
        >
          다시 시도
        </button>
        <Link
          href="/dashboard"
          className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
        >
          대시보드로 이동
        </Link>
      </div>
    </section>
  );
}
