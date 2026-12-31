'use server';

import { redirect } from 'next/navigation';

import { isDevLoginEnabled } from '@/lib/env';
import { resolveLandingPath } from '@/lib/landing';
import { safeInternalPath } from '@/lib/safe-redirect';
import { createClient } from '@/lib/supabase/server';

function backToLogin(next: string | null, error: string): never {
  const params = new URLSearchParams({ error });
  if (next) params.set('next', next);
  redirect(`/login?${params.toString()}`);
}

/**
 * 개발용 비밀번호 로그인 (ARCHITECTURE.md "개발용 로그인 문").
 * 로컬 Supabase는 Google provider에 실제 client ID를 요구하므로 키가 들어올 때까지의 우회로다.
 * 프로덕션에는 존재하지 않는다 — 플래그가 꺼져 있으면 폼이 렌더되지 않고,
 * 폼을 위조해 호출해도 아래 게이트가 거부한다.
 */
export async function devSignIn(formData: FormData) {
  const nextRaw = formData.get('next');
  const next = typeof nextRaw === 'string' && nextRaw ? nextRaw : null;

  // 화면에서 숨기는 것은 차단 수단이 아니다. 서버가 다시 확인한다.
  if (!isDevLoginEnabled(process.env)) {
    backToLogin(next, 'dev_login_disabled');
  }

  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // 계정이 없으면 그 자리에서 만든다. 로컬 전용이므로 service role이 아니라 signUp을 쓴다.
    const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
    if (signUpError || !data.session) {
      backToLogin(next, 'dev_login_failed');
    }
  }

  redirect(next ? safeInternalPath(next, '/dashboard') : await resolveLandingPath(supabase));
}
