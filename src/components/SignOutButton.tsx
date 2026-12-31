'use client';

/**
 * 로그아웃은 POST로만 한다. GET으로 열어두면 링크 프리페치나 이미지 로드만으로
 * 세션이 날아간다. 스크립트 없이도 동작하도록 평범한 form 제출을 쓴다.
 */
export default function SignOutButton() {
  return (
    <form action="/api/auth/signout" method="post">
      <button
        type="submit"
        className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-surface"
      >
        로그아웃
      </button>
    </form>
  );
}
