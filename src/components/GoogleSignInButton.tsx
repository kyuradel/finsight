'use client';

import { useState } from 'react';

import { createClient } from '@/lib/supabase/client';

/** 프로덕션의 유일한 로그인 수단 (ADR-010). */
export default function GoogleSignInButton({ next }: { next: string | null }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setPending(true);
    setFailed(false);

    const callback = new URL('/callback', window.location.origin);
    if (next) callback.searchParams.set('next', next);

    const { error } = await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callback.toString() },
    });

    // 성공하면 브라우저가 Google로 떠나므로 여기 아래는 실패했을 때만 실행된다.
    if (error) {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={signIn}
        disabled={pending}
        className="rounded-md bg-ink-primary px-4 py-3 text-sm text-surface transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
      >
        {pending ? '이동 중…' : 'Google로 계속하기'}
      </button>
      {failed && (
        <p className="text-sm text-ink-secondary">
          로그인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      )}
    </div>
  );
}
