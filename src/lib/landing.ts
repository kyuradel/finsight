import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 로그인 직후 착지 경로. 정본은 docs/USER_FLOWS.md 2절 진입 상태 표다.
 *
 * 명세서가 0건이면 빈 대시보드가 아니라 업로드 화면으로 보낸다 — 할 일이 하나뿐일 때
 * 빈 화면을 보여주면 다음 행동을 한 단계 더 생각하게 만든다.
 *
 * OAuth 콜백과 개발용 로그인이 함께 쓴다. 조회가 실패하면 대시보드로 보낸다:
 * 착지 경로 하나 때문에 로그인 자체를 실패시킬 이유가 없다.
 */
export async function resolveLandingPath(supabase: SupabaseClient): Promise<string> {
  const { count, error } = await supabase
    .from('statements')
    .select('id', { count: 'exact', head: true });

  if (error) return '/dashboard';

  return count === 0 ? '/upload' : '/dashboard';
}
