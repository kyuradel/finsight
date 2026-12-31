// RLS 통합 테스트 — 로컬 Supabase 스택이 떠 있어야 한다.
// `npm run test:integration`으로만 실행된다. `npm test`(단위)에서는 제외된다.
//
// 여기서 service role 키를 쓰는 이유는 사용자 생성/정리와 "정말 막혔는지" 확인뿐이다.
// 애플리케이션 코드에 service role 경로를 만들지 않는다 (CLAUDE.md).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

const admin = createClient(url, serviceKey, noSession);

const password = 'rls-integration-test-password';

type Actor = { id: string; email: string; db: SupabaseClient };

async function createActor(label: string): Promise<Actor> {
  const email = `rls-${label}-${Date.now()}@finsight.test`;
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

  // 사용자 세션 토큰으로 고정된 클라이언트 — 이후 요청은 전부 이 사용자 권한으로 나간다.
  const db = createClient(url, anonKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${session.session!.access_token}` } },
  });

  return { id: created.user.id, email, db };
}

describe('RLS 행 격리', () => {
  let a: Actor;
  let b: Actor;
  let statementId: string;

  beforeAll(async () => {
    a = await createActor('a');
    b = await createActor('b');

    const { data, error } = await a.db
      .from('statements')
      .insert({ user_id: a.id, filename: 'a.csv' })
      .select('id')
      .single();
    if (error) throw error;
    statementId = data.id;

    const { error: txnError } = await a.db.from('transactions').insert({
      statement_id: statementId,
      user_id: a.id,
      txn_date: '2026-11-03',
      merchant: '스타벅스 강남점',
      amount: '4500',
    });
    if (txnError) throw txnError;
  }, 30_000);

  afterAll(async () => {
    for (const actor of [a, b]) {
      if (actor) await admin.auth.admin.deleteUser(actor.id);
    }
  });

  it('A는 자기 statement를 읽는다', async () => {
    const { data, error } = await a.db.from('statements').select('id').eq('id', statementId);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it('B는 A의 statement를 0건으로 읽는다', async () => {
    const { data, error } = await b.db.from('statements').select('id').eq('id', statementId);

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('B는 A의 transaction을 0건으로 읽는다', async () => {
    const { data, error } = await b.db.from('transactions').select('id');

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  // PostgREST는 numeric을 따옴표 없는 JSON 숫자로 내보내고, JSON.parse가 그걸
  // 부동소수점으로 바꾼다. 금액을 문자열로 다루려면 조회 시점에 ::text로 캐스트해야 한다.
  it('amount를 그냥 select하면 부동소수점 숫자로 돌아온다 (쓰지 말 것)', async () => {
    const { data, error } = await a.db.from('transactions').select('amount').single();

    expect(error).toBeNull();
    expect(typeof data!.amount).toBe('number');
  });

  it('amount::text로 select하면 문자열로 돌아온다 (이쪽을 쓴다)', async () => {
    const { data, error } = await a.db.from('transactions').select('amount::text').single();

    expect(error).toBeNull();
    expect(data!.amount).toBe('4500');
  });

  it('B는 A의 statement에 transaction을 넣을 수 없다', async () => {
    const { error } = await b.db.from('transactions').insert({
      statement_id: statementId,
      user_id: b.id,
      txn_date: '2026-11-03',
      merchant: '침입',
      amount: '1',
    });

    expect(error).not.toBeNull();
  });

  it('B는 A의 user_id를 담은 statement를 넣을 수 없다 (with check)', async () => {
    const { error } = await b.db
      .from('statements')
      .insert({ user_id: a.id, filename: 'spoofed.csv' });

    expect(error).not.toBeNull();
  });

  it('A는 자기 statement의 user_id를 B에게 넘길 수 없다 (update with check)', async () => {
    const { error } = await a.db
      .from('statements')
      .update({ user_id: b.id })
      .eq('id', statementId);

    expect(error).not.toBeNull();
  });

  it('B는 A의 statement를 지울 수 없다', async () => {
    const { error } = await b.db.from('statements').delete().eq('id', statementId);
    expect(error).toBeNull(); // RLS는 보이지 않는 행을 "없는 행"으로 취급한다

    const { count } = await admin
      .from('statements')
      .select('id', { count: 'exact', head: true })
      .eq('id', statementId);
    expect(count).toBe(1);
  });
});

describe('profiles 권한 상승 차단', () => {
  let a: Actor;
  let b: Actor;

  beforeAll(async () => {
    a = await createActor('p-a');
    b = await createActor('p-b');
  }, 30_000);

  afterAll(async () => {
    for (const actor of [a, b]) {
      if (actor) await admin.auth.admin.deleteUser(actor.id);
    }
  });

  it('가입 트리거가 plan=free 행을 만든다', async () => {
    const { data, error } = await a.db.from('profiles').select('id, plan').single();

    expect(error).toBeNull();
    expect(data).toEqual({ id: a.id, plan: 'free' });
  });

  it('A는 자기 plan을 pro로 바꿀 수 없다', async () => {
    await a.db.from('profiles').update({ plan: 'pro' }).eq('id', a.id);

    // UPDATE 정책이 없으면 에러 없이 0건이 갱신된다. 실제 값으로 확인한다.
    const { data } = await admin.from('profiles').select('plan').eq('id', a.id).single();
    expect(data!.plan).toBe('free');
  });

  it('A는 profiles 행을 새로 넣을 수 없다', async () => {
    const { error } = await a.db.from('profiles').insert({ id: b.id, plan: 'pro' });

    expect(error).not.toBeNull();
  });

  it('A는 자기 profiles 행을 지울 수 없다', async () => {
    await a.db.from('profiles').delete().eq('id', a.id);

    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('id', a.id);
    expect(count).toBe(1);
  });

  it('A는 B의 profiles 행을 0건으로 읽는다', async () => {
    const { data, error } = await a.db.from('profiles').select('id').eq('id', b.id);

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});
