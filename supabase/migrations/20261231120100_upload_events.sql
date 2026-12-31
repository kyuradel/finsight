-- 업로드 시도 기록. 24시간 상한 집계의 유일한 근거다.
--
-- statements 행을 세지 않는 이유: Free 보관 정책이 새 명세서 적재가 성공할 때마다
-- 이전 statements를 삭제하므로, Free 사용자의 행 수는 1 근처에 머물고 24시간 집계가
-- 상한에 영원히 도달하지 못한다 — 막아야 할 대상에게서만 상한이 사라진다.
-- 수동 매핑 재제출(지웠다 다시 만드는 경로)도 같은 구멍을 만든다.
-- 사용량 기록은 명세서의 생명주기와 분리되어야 한다.

create table public.upload_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 24시간 집계가 이 인덱스를 탄다.
create index upload_events_user_created_idx
  on public.upload_events (user_id, created_at desc);

alter table public.upload_events enable row level security;

create policy "upload_events: 자기 기록만 읽는다"
  on public.upload_events for select
  to authenticated
  using (auth.uid() = user_id);

-- using만으로는 삽입이 제한되지 않는다. with check 필수.
create policy "upload_events: 자기 기록만 넣는다"
  on public.upload_events for insert
  to authenticated
  with check (auth.uid() = user_id);

-- UPDATE/DELETE 정책이 없는 것은 누락이 아니라 의도다.
-- 사용자가 자기 사용량 기록을 지울 수 있으면 상한이 상한이 아니게 된다.

-- 컬럼을 늘리지 마라. 이 테이블의 목적은 "언제 몇 번 시도했는가" 하나뿐이고,
-- 파일명·크기·성공 여부는 전부 statements에 있다.
