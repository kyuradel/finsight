-- FinSight 초기 스키마
-- 정본: docs/ARCHITECTURE.md "데이터 모델", 상태값은 docs/USER_FLOWS.md 3절 상태 기계.

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  polar_customer_id text,
  created_at timestamptz not null default now()
);

create table public.statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  -- 종료 상태는 'ready'와 'parse_failed' 둘뿐이고 나머지는 중간 상태다.
  status text not null default 'parsing' check (
    status in (
      'parsing',
      'mapping',
      'mapped',
      'categorizing',
      'categorized',
      'analyzing',
      'ready',
      'parse_failed',
      'mapping_failed',
      'no_valid_rows',
      'categorize_failed',
      'insight_failed'
    )
  ),
  -- 사용자가 그대로 읽는 한국어 문장만 담는다. 스택 트레이스 금지.
  error text,
  -- 파싱 전에는 기간을 알 수 없다.
  period_start date,
  period_end date,
  column_mapping jsonb,
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.statements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- date-only. timestamptz로 두면 서버(UTC)와 사용자(KST) 사이에서 하루가 밀린다.
  txn_date date not null,
  merchant text not null,
  -- numeric. 환불(음수)과 0원 거래는 정상 데이터다.
  amount numeric not null,
  -- 분류 전/분류 실패 시 null = 미분류.
  category text,
  created_at timestamptz not null default now()
);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.statements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('insight', 'anomaly')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 인덱스 — 조회 패턴에 맞춘 것만 둔다.
-- ---------------------------------------------------------------------------

create index statements_user_id_status_idx on public.statements (user_id, status);
create index statements_user_id_created_at_idx on public.statements (user_id, created_at desc);
create index transactions_statement_id_idx on public.transactions (statement_id);
create index transactions_user_id_txn_date_idx on public.transactions (user_id, txn_date);
create index analyses_statement_id_kind_idx on public.analyses (statement_id, kind);

-- ---------------------------------------------------------------------------
-- 가입 트리거 — profiles 행 생성
-- ---------------------------------------------------------------------------

-- security definer 함수는 search_path를 고정하고 테이블을 스키마로 한정한다.
-- 고정하지 않으면 호출자가 search_path를 바꿔 동명의 가짜 테이블을 끼워넣고
-- 정의자 권한으로 실행시킬 수 있다 (Supabase 린트: function_search_path_mutable).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.statements enable row level security;
alter table public.transactions enable row level security;
alter table public.analyses enable row level security;

-- profiles: SELECT 정책만 둔다.
--
-- INSERT/UPDATE/DELETE 정책이 없는 것은 누락이 아니라 의도다. profiles.plan이
-- 요금제 판정의 유일한 근거이므로, 사용자 세션에 UPDATE를 열어주면 브라우저에서
-- anon 키로 `update profiles set plan = 'pro'`를 실행해 결제 없이 Pro가 된다.
-- 정책이 허용하는 순간 그건 공격이 아니라 정상 동작이 되어 RLS가 막아줄 수 없다.
-- 행 생성은 위의 가입 트리거(security definer)가, plan 변경은 Polar 웹훅
-- (service role)만 한다. 사용자 세션이 profiles에 쓰는 경로는 존재하지 않는다.
create policy "profiles: 자기 행만 읽는다"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

-- statements
create policy "statements: 자기 행만 읽는다"
  on public.statements for select
  to authenticated
  using (auth.uid() = user_id);

create policy "statements: 자기 행만 넣는다"
  on public.statements for insert
  to authenticated
  with check (auth.uid() = user_id);

-- using만 걸면 자기 행의 user_id를 남의 것으로 바꿔 넘길 수 있다. with check 필수.
create policy "statements: 자기 행만 고친다"
  on public.statements for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "statements: 자기 행만 지운다"
  on public.statements for delete
  to authenticated
  using (auth.uid() = user_id);

-- transactions / analyses
--
-- 소유권 조건에 부모 statement 확인을 함께 건다. user_id만 보면 자기 user_id를
-- 달고 남의 statement_id를 가리키는 행을 끼워넣을 수 있다. 그 행은 피해자에게
-- 보이지 않으면서 그의 명세서에 붙는다.
create policy "transactions: 자기 행만 읽는다"
  on public.transactions for select
  to authenticated
  using (auth.uid() = user_id);

create policy "transactions: 자기 명세서에만 넣는다"
  on public.transactions for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.statements s
      where s.id = statement_id and s.user_id = auth.uid()
    )
  );

create policy "transactions: 자기 명세서 안에서만 고친다"
  on public.transactions for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.statements s
      where s.id = statement_id and s.user_id = auth.uid()
    )
  );

create policy "transactions: 자기 행만 지운다"
  on public.transactions for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "analyses: 자기 행만 읽는다"
  on public.analyses for select
  to authenticated
  using (auth.uid() = user_id);

create policy "analyses: 자기 명세서에만 넣는다"
  on public.analyses for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.statements s
      where s.id = statement_id and s.user_id = auth.uid()
    )
  );

create policy "analyses: 자기 명세서 안에서만 고친다"
  on public.analyses for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.statements s
      where s.id = statement_id and s.user_id = auth.uid()
    )
  );

create policy "analyses: 자기 행만 지운다"
  on public.analyses for delete
  to authenticated
  using (auth.uid() = user_id);
