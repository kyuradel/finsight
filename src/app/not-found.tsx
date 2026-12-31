import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-12">
      <h1 className="text-2xl font-semibold">페이지를 찾을 수 없습니다</h1>
      <p className="text-sm leading-relaxed text-ink-secondary">
        주소가 바뀌었거나 지워진 화면입니다.
      </p>
      <Link
        href="/dashboard"
        className="inline-block rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
      >
        대시보드로 이동
      </Link>
    </main>
  );
}
