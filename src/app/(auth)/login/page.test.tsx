import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import LoginPage from './page';

// Supabase는 목으로 대체한다 — 테스트가 실제 스택이나 네트워크에 닿지 않아야 한다.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
  }),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signInWithOAuth: vi.fn() } }),
}));

async function renderLogin(searchParams: Record<string, string> = {}) {
  render(await LoginPage({ searchParams: Promise.resolve(searchParams) }));
}

afterEach(() => {
  // vitest globals가 꺼져 있어 RTL 자동 cleanup이 걸리지 않는다. 직접 정리한다.
  cleanup();
  vi.unstubAllEnvs();
});

describe('로그인 화면', () => {
  it('Google 로그인은 플래그와 무관하게 항상 있다', async () => {
    await renderLogin();
    expect(screen.getByRole('button', { name: 'Google로 계속하기' })).toBeInTheDocument();
  });

  it('dev 플래그가 꺼져 있으면 비밀번호 폼이 렌더되지 않는다', async () => {
    await renderLogin();
    expect(screen.queryByLabelText('이메일')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('비밀번호')).not.toBeInTheDocument();
  });

  it('dev 플래그가 켜져 있으면 비밀번호 폼이 렌더된다', async () => {
    vi.stubEnv('ENABLE_DEV_LOGIN', 'true');
    await renderLogin();
    expect(screen.getByLabelText('이메일')).toBeInTheDocument();
    expect(screen.getByLabelText('비밀번호')).toBeInTheDocument();
  });

  it("플래그 변형('TRUE')은 폼을 켜지 않는다", async () => {
    vi.stubEnv('ENABLE_DEV_LOGIN', 'TRUE');
    await renderLogin();
    expect(screen.queryByLabelText('이메일')).not.toBeInTheDocument();
  });

  it('next가 있으면 복귀 안내와 파일을 다시 선택해야 한다는 사실을 알린다', async () => {
    await renderLogin({ next: '/upload' });
    expect(screen.getByText(/\/upload/)).toBeInTheDocument();
    expect(screen.getByText(/다시 선택/)).toBeInTheDocument();
  });

  it('외부 URL이 next로 들어오면 안내에 노출하지 않는다', async () => {
    await renderLogin({ next: 'https://evil.com' });
    expect(screen.queryByText(/evil\.com/)).not.toBeInTheDocument();
  });
});
