-- ADR-016: 업로드한 CSV 원본 파일을 저장하지 않는다. 대신 재매핑에 필요한 범위에서
-- 원본 행의 원시 문자열을 남긴다 — 수동 재매핑(S7)의 입력은 파일이 아니라 이 값들이다.
--
-- nullable인 이유: 이 컬럼들은 CSV에서 온 행에만 의미가 있다. 원시 값이 없는 행을
-- not null로 막으면 적재 경로가 아닌 곳에서 거래를 만들 수 없게 된다.

alter table public.transactions
  add column raw_date text,
  add column raw_merchant text,
  add column raw_amount text;
