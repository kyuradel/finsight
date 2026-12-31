// upload_events RLS 통합 테스트 — 로컬 Supabase 스택이 떠 있어야 한다.
// `npm run test:integration`으로만 실행된다.
//
// 여기서 service role 키를 쓰는 이유는 사용자 생성/정리와 "정말 막혔는지" 확인뿐이다.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

const admin = createClient(url, serviceKey, noSession);

const password = 'rls-integration-test-password';

type Actor = { id: string; db: SupabaseClient };

async function createActor(label: string): Promise<Actor> {
  const email = `upload-${label}-${Date.now()}@finsight.test`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createError) throw createError;

  const signIn = createClient(url, anonKey, noSession);
  const { data: session, error: signInError } = await signIn.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) throw signInError;

  const db = createClient(url, anonKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${session.session!.access_token}` } },
  });

  return { id: created.user.id, db };
}

describe('upload_events RLS', () => {
  let a: Actor;
  let b: Actor;

  beforeAll(async () => {
    a = await createActor('a');
    b = await createActor('b');

    const { error } = await a.db.from('upload_events').insert({ user_id: a.id });
    if (error) throw error;
  }, 30_000);

  afterAll(async () => {
    for (const actor of [a, b]) {
      if (actor) await admin.auth.admin.deleteUser(actor.id);
    }
  });

  it('A는 자기 기록을 읽는다', async () => {
    const { data, error } = await a.db.from('upload_events').select('id');

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it('B는 A의 기록을 0건으로 읽는다', async () => {
    const { data, error } = await b.db.from('upload_events').select('id');

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('B는 A의 user_id로 기록을 넣을 수 없다 (with check)', async () => {
    const { error } = await b.db.from('upload_events').insert({ user_id: a.id });

    expect(error).not.toBeNull();
  });

  // 사용자가 자기 사용량 기록을 지우거나 고칠 수 있으면 상한이 무력화된다.
  it('A는 자기 기록을 지울 수 없다 (DELETE 정책 없음)', async () => {
    await a.db.from('upload_events').delete().eq('user_id', a.id);

    const { count } = await admin
      .from('upload_events')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', a.id);
    expect(count).toBe(1);
  });

  it('A는 자기 기록의 시각을 되돌릴 수 없다 (UPDATE 정책 없음)', async () => {
    const past = '2020-01-01T00:00:00Z';
    await a.db.from('upload_events').update({ created_at: past }).eq('user_id', a.id);

    const { data } = await admin
      .from('upload_events')
      .select('created_at')
      .eq('user_id', a.id)
      .single();
    expect(data!.created_at).not.toBe(past);
  });
});
