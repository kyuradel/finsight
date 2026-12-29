import { NextResponse, type NextRequest } from 'next/server';

import { resolveLandingPath } from '@/lib/landing';
import { safeInternalPath } from '@/lib/safe-redirect';
import { createClient } from '@/lib/supabase/server';

/** OAuth 코드 교환. 실패 사유는 코드만 남긴다 — 토큰·이메일을 쿼리나 로그에 싣지 않는다. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(`${origin}/login?error=exchange_failed`);
  }

  // 세션 만료로 끊겼던 사용자는 보던 화면으로 돌려보낸다. 검증은 safe-redirect 한 곳에서만.
  const next = searchParams.get('next');
  const path = next ? safeInternalPath(next, '/dashboard') : await resolveLandingPath(supabase);

  return NextResponse.redirect(`${origin}${path}`);
}
