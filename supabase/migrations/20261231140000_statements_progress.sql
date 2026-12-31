-- 진행 상태를 폴링으로 이어보기 위한 컬럼들 (docs/USER_FLOWS.md 3·6절).
--
-- 셋 다 "새로고침·탭 닫음·재방문 뒤에도 진행 화면이 이어진다"를 위해 존재한다.
-- 클라이언트 state에만 두면 새로고침 한 번에 전부 사라진다.

alter table public.statements
  -- 동시 실행 가드의 기준. 진행 상태(categorizing/analyzing)로 들어간 지 5분이 지난 건은
  -- 함수 타임아웃으로 멈춘 것으로 보고 재시작을 허용한다. 이 컬럼이 없으면 멈춘 명세서가
  -- 영구히 재시도 불가가 된다. 상태를 바꾸는 쪽에서 함께 갱신한다.
  add column updated_at timestamptz not null default now(),
  -- 건너뛴 행 수. 적재 시점에만 알 수 있어서, 저장하지 않으면 새로고침한 사용자에게
  -- "N건을 불러왔고 M건은 건너뛰었습니다"를 다시 보여줄 수 없다.
  add column skipped_rows integer not null default 0,
  -- CSV 머리글 문자열. 수동 재매핑 드롭다운의 입력이다. 거래 내역이 아니라 컬럼 이름만
  -- 담는다 — 원본 파일은 저장하지 않는다는 ADR-016은 그대로다.
  add column csv_headers jsonb;
