import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * 명세서 삭제. transactions는 CASCADE로 함께 지워진다.
 *
 * 세션 클라이언트로만 접근한다 — RLS가 "자기 행만 지운다"를 강제하는 것이 이 라우트의
 * 안전장치다. 남의 행은 보이지 않는 행이므로 0건 삭제가 되고, 그걸 404로 돌려준다.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  }

  const { data, error } = await supabase.from('statements').delete().eq('id', id).select('id');

  if (error) {
    return NextResponse.json({ error: '명세서를 지우지 못했습니다.' }, { status: 500 });
  }
  if (!data || data.length === 0) {
    return NextResponse.json({ error: '명세서를 찾을 수 없습니다.' }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
