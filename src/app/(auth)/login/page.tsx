import { redirect } from 'next/navigation';

import GoogleSignInButton from '@/components/GoogleSignInButton';
import { isDevLoginEnabled } from '@/lib/env';
import { safeInternalPath } from '@/lib/safe-redirect';
import { createClient } from '@/lib/supabase/server';

import { devSignIn } from './actions';

// 사용자가 읽을 문장만 둔다. 원인 코드는 쿼리로만 오간다.
const ERROR_MESSAGES: Record<string, string> = {
  missing_code: '로그인이 완료되지 않았습니다. 다시 시도해 주세요.',
  exchange_failed: '로그인 처리에 실패했습니다. 다시 시도해 주세요.',
  dev_login_failed: '개발용 로그인에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.',
  dev_login_disabled: '개발용 로그인은 사용할 수 없습니다.',
};

type SearchParams = { next?: string; error?: string };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { next: nextParam, error } = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) redirect('/dashboard');

  const next = nextParam ? safeInternalPath(nextParam, '/dashboard') : null;
  const message = error ? (ERROR_MESSAGES[error] ?? '로그인에 실패했습니다.') : null;
  const devLogin = isDevLoginEnabled(process.env);

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-4 py-12">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">로그인</h1>
        <p className="text-sm leading-relaxed text-ink-secondary">
          FinSight는 Google 계정으로만 로그인합니다.
        </p>
      </div>

      {message && (
        <p className="rounded-md border border-[#d03b3b] px-4 py-3 text-sm text-[#d03b3b]">
          {message}
        </p>
      )}

      {next && (
        <p className="text-sm leading-relaxed text-ink-secondary">
          로그인하면 보고 있던 화면({next})으로 돌아갑니다. 업로드 중이었다면 파일은 복구되지
          않으니 돌아간 뒤 다시 선택해 주세요.
        </p>
      )}

      <GoogleSignInButton next={next} />

      {devLogin && (
        <section className="space-y-4 rounded-lg border border-border bg-surface p-6">
          <div className="space-y-1">
            <h2 className="text-sm font-medium text-ink-muted">개발용 로그인</h2>
            <p className="text-sm leading-relaxed text-ink-secondary">
              로컬 Supabase에는 Google 설정이 없어 비밀번호로 세션을 만듭니다. 계정이 없으면 바로
              생성됩니다. 이 폼은 프로덕션에 존재하지 않습니다.
            </p>
          </div>

          <form action={devSignIn} className="space-y-3">
            <input type="hidden" name="next" value={next ?? ''} />
            <div className="space-y-1">
              <label htmlFor="dev-email" className="block text-sm text-ink-secondary">
                이메일
              </label>
              <input
                id="dev-email"
                name="email"
                type="email"
                required
                autoComplete="off"
                className="w-full rounded-md border border-border bg-surface px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-[--ink-primary]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="dev-password" className="block text-sm text-ink-secondary">
                비밀번호
              </label>
              <input
                id="dev-password"
                name="password"
                type="password"
                required
                minLength={6}
                autoComplete="off"
                className="w-full rounded-md border border-border bg-surface px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-[--ink-primary]"
              />
            </div>
            <button
              type="submit"
              className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-page"
            >
              개발용 로그인
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
