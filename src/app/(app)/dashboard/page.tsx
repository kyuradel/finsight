import type { Plan } from '@/types/db';
import { createClient } from '@/lib/supabase/server';

// 실제 대시보드는 2-dashboard/step0에서 만든다. 여기는 세션이 붙었는지 확인하는 자리표시다.
export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // (app)/layout.tsx 가드가 이미 막는다. 타입을 좁히기 위한 분기다.
  if (!user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('plan')
    .eq('id', user.id)
    .single();

  // 요금제 판정의 근거는 profiles.plan뿐이다. 값이 없으면 free로 본다.
  const plan: Plan = profile?.plan === 'pro' ? 'pro' : 'free';

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">대시보드</h1>
      <dl className="space-y-3">
        <div className="space-y-1">
          <dt className="text-sm font-medium text-ink-muted">로그인 계정</dt>
          <dd className="text-sm text-ink-secondary">{user.email}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm font-medium text-ink-muted">요금제</dt>
          <dd className="text-sm text-ink-secondary">{plan}</dd>
        </div>
      </dl>
    </section>
  );
}
