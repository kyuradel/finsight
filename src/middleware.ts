import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { PATHNAME_HEADER } from '@/lib/request-path';
import { supabaseAnonKey, supabaseUrl } from '@/lib/supabase/env';

// 현재 경로를 요청 헤더에 심는다 (레이아웃 가드가 복귀 경로를 만드는 데 쓴다).
// set이므로 클라이언트가 같은 이름으로 보낸 헤더는 덮어써진다 — 위조할 수 없다.
function nextResponseWithPathname(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

/**
 * 쿠키 기반 세션은 요청마다 갱신해주지 않으면 만료된다. 미들웨어는 토큰을 갱신하고
 * 갱신된 쿠키를 응답에 다시 실어주는 일만 한다.
 *
 * 여기서 인증 리다이렉트를 하지 않는 이유: 보호 범위가 미들웨어와 레이아웃 두 곳에
 * 흩어지면 어느 쪽이 진짜 가드인지 알 수 없게 된다. 가드는 (app)/layout.tsx 한 곳뿐이다.
 */
export async function middleware(request: NextRequest) {
  let response = nextResponseWithPathname(request);

  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = nextResponseWithPathname(request);
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser()가 토큰 갱신을 유발한다. 호출을 빼면 세션이 조용히 만료된다.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: [
    // 정적 자산은 세션 갱신이 필요 없다.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
