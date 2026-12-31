-- 명세서 하나당 종류별 분석 결과는 한 행뿐이다.
--
-- 재분석은 사용자가 여러 번 누를 수 있는 동작이다(USER_FLOWS 3절의 재시도 경로, S9).
-- 호출마다 행이 쌓이면 대시보드가 어느 행을 보여줄지 모호해지고, 같은 명세서에
-- 서로 다른 인사이트가 공존하게 된다. 갱신으로 처리하되, 그 보장을 애플리케이션
-- 코드가 아니라 제약으로 둔다 — 동시에 두 요청이 들어오면 코드의 "있으면 UPDATE"는
-- 둘 다 INSERT로 빠진다.
--
-- 기존 비유니크 인덱스와 조회 패턴이 같으므로 대체한다.

drop index if exists public.analyses_statement_id_kind_idx;

create unique index analyses_statement_id_kind_key
  on public.analyses (statement_id, kind);
