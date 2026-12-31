import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import SignOutButton from '@/components/SignOutButton';
import ThemeToggle from '@/components/ThemeToggle';
import { PATHNAME_HEADER } from '@/lib/request-path';
import { safeInternalPath } from '@/lib/safe-redirect';
import { createClient } from '@/lib/supabase/server';

/**
 * 인증 가드는 여기 한 곳뿐이다. 미들웨어는 세션 갱신만 하고 리다이렉트하지 않는다 —
 * 보호 범위가 두 곳에 흩어지면 어느 쪽이 진짜 가드인지 알 수 없게 된다.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    // 세션 만료로 튕긴 사용자가 보던 화면으로 돌아올 수 있도록 현재 경로를 싣는다.
    const requestHeaders = await headers();
    const next = safeInternalPath(requestHeaders.get(PATHNAME_HEADER), '/dashboard');
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        {/* 네비게이션 항목은 이후 step에서 추가한다. */}
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
          <span className="text-sm font-medium">FinSight</span>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-12">{children}</main>
    </div>
  );
}
