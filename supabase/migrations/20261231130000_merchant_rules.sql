-- 사용자별 가맹점 → 카테고리 규칙 (ADR-018).
--
-- 쓰는 쪽은 카테고리 수정 화면(2-dashboard)이고, 읽는 쪽은 POST /api/analyze다.
-- 분류 직전에 이 표를 먼저 맞춰보므로 LLM에 보낼 고유 가맹점 수가 한 번 더 줄어든다.
--
-- 명세서에 매달리지 않는다. 규칙은 "다음 명세서에도 적용되는 것"이 존재 이유이므로,
-- statement_id를 달아 CASCADE로 지워지게 만들면 기능 자체가 사라진다.

-- 카테고리 목록의 정본은 docs/UI_GUIDE.md의 색상 슬롯 표이고, 코드 쪽 정본은
-- src/types/category.ts다. 여기 체크 제약은 그 8개를 DB에서 한 번 더 막는 것이다 —
-- 자유 텍스트로 두면 색상 슬롯 매핑이 조용히 빗나간 값에 걸려 무너진다.
create table public.merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 정규화된 가맹점명 (src/lib/merchants.ts merchantKey).
  merchant_key text not null,
  category text not null check (
    category in ('식비', '카페·간식', '교통', '쇼핑', '주거·통신', '의료·건강', '문화·여가', '기타')
  ),
  created_at timestamptz not null default now(),
  -- 같은 가맹점에 규칙이 둘이면 어느 쪽이 이기는지가 정의되지 않는다.
  unique (user_id, merchant_key)
);

-- 분류 직전 조회가 유니크 제약의 인덱스를 그대로 탄다. 별도 인덱스를 더 만들지 않는다.

alter table public.merchant_rules enable row level security;

create policy "merchant_rules: 자기 규칙만 읽는다"
  on public.merchant_rules for select
  to authenticated
  using (auth.uid() = user_id);

-- using만으로는 삽입이 제한되지 않는다. with check 필수.
create policy "merchant_rules: 자기 규칙만 넣는다"
  on public.merchant_rules for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "merchant_rules: 자기 규칙만 고친다"
  on public.merchant_rules for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 잘못 저장한 규칙이 계속 따라다니면 안 되므로 삭제는 사용자에게 열어둔다 (ADR-018).
create policy "merchant_rules: 자기 규칙만 지운다"
  on public.merchant_rules for delete
  to authenticated
  using (auth.uid() = user_id);

-- transactions.category도 같은 8개로 제한한다. null은 미분류이므로 허용한다.
alter table public.transactions
  add constraint transactions_category_check check (
    category is null
    or category in ('식비', '카페·간식', '교통', '쇼핑', '주거·통신', '의료·건강', '문화·여가', '기타')
  );
