import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/** POST 전용. 303으로 돌려보내야 브라우저가 /login을 GET으로 다시 요청한다. */
export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut();

  return NextResponse.redirect(new URL('/login', request.url), 303);
}
