import { NextResponse } from 'next/server';

import { merchantKey } from '@/lib/merchants';
import { createClient } from '@/lib/supabase/server';
import { isCategory } from '@/types/category';

/**
 * 카테고리 수정 (USER_FLOWS H5·S8). LLM 분류는 반드시 틀리고, 틀렸을 때 고칠 수 없으면
 * 사용자는 숫자 전체를 믿지 않는다.
 *
 * 소유권을 따로 검사하지 않는다 — 세션 클라이언트로만 접근하므로 남의 거래는 보이지 않는
 * 행이고, 0건 갱신이 그대로 404가 된다. 서버에서 user_id를 한 번 더 비교하면 RLS와 두 벌의
 * 규칙이 생긴다.
 *
 * LLM을 다시 호출하지 않는다. 인사이트·탐지도 여기서 재생성하지 않는다 (S9) — 수정 한 번에
 * Opus 호출이 한 번씩 붙으면 비용이 사용자 조작 횟수에 비례한다.
 */

const MESSAGES = {
  unauthorized: '로그인이 필요합니다.',
  badRequest: '카테고리를 바꿀 수 없는 요청입니다.',
  notFound: '거래를 찾을 수 없습니다.',
} as const;

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: MESSAGES.unauthorized }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }

  const { statementId, transactionId, category, scope } = body;

  if (typeof statementId !== 'string' || statementId === '') {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }
  if (typeof transactionId !== 'string' || transactionId === '') {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }
  // 자유 문자열을 받지 않는다. 색상 슬롯 매핑이 문자열 일치에 의존하므로, 열거형 밖의
  // 값 하나가 차트의 색을 조용히 빗나가게 한다.
  if (!isCategory(category)) {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }
  if (scope !== 'transaction' && scope !== 'merchant') {
    return NextResponse.json({ error: MESSAGES.badRequest }, { status: 400 });
  }

  if (scope === 'transaction') {
    const { data } = await supabase
      .from('transactions')
      .update({ category })
      .eq('statement_id', statementId)
      .eq('id', transactionId)
      .select('id');

    if (!data || data.length === 0) {
      return NextResponse.json({ error: MESSAGES.notFound }, { status: 404 });
    }

    return NextResponse.json({ updated: data.length });
  }

  // 지금 보고 있는 명세서만 읽는다. 다른 명세서까지 번지지 않게 하는 것이 이 eq 하나다 —
  // 보이지 않는 과거 데이터가 설명 없이 바뀌면 사용자는 숫자를 믿지 못한다.
  const { data: rows } = await supabase
    .from('transactions')
    .select('id, merchant')
    .eq('statement_id', statementId);

  const siblings = (rows ?? []) as { id: string; merchant: string }[];
  const target = siblings.find((candidate) => candidate.id === transactionId);

  if (!target) {
    return NextResponse.json({ error: MESSAGES.notFound }, { status: 404 });
  }

  // 정규화는 lib/merchants.ts의 규칙을 그대로 쓴다. 두 벌이 되면 분류가 묶은 집합과
  // 수정이 묶는 집합이 달라진다.
  const key = merchantKey(target.merchant);
  const ids = siblings
    .filter((candidate) => merchantKey(candidate.merchant) === key)
    .map((candidate) => candidate.id);

  const { data: updated } = await supabase
    .from('transactions')
    .update({ category })
    .eq('statement_id', statementId)
    .in('id', ids)
    .select('id');

  // ADR-018: 이 규칙은 다음 명세서의 분류에서 LLM 호출 전에 먼저 매칭된다. 이미 적재된
  // 다른 명세서를 소급해 고치지 않는다.
  await supabase
    .from('merchant_rules')
    .upsert(
      { user_id: user.id, merchant_key: key, category },
      { onConflict: 'user_id,merchant_key' },
    );

  return NextResponse.json({ updated: updated?.length ?? 0 });
}
