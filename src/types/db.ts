// supabase/migrations의 스키마에 대응하는 Row 타입. 손으로 유지한다.
// `supabase gen types`로 생성하지 않는다 — 생성 파일은 로컬 스택에 묶이고 diff가 크다.
//
// 금액(numeric)은 문자열로 다룬다 (src/lib/format.ts). amount를 number로 바꾸지 마라.
//
// 주의: PostgREST는 numeric을 따옴표 없는 JSON 숫자로 내보내므로, 그냥 select하면
// 부동소수점으로 받게 된다. transactions.amount를 읽을 때는 반드시 `amount::text`로
// 캐스트해서 아래 타입과 맞춘다 — rls.integration.test.ts가 이 동작을 고정한다.

import type { StatementStatus } from '@/lib/statement-status';
import type { ColumnMapping } from '@/services/anthropic/types';
import type { Category } from '@/types/category';

export type Plan = 'free' | 'pro';

export type AnalysisKind = 'insight' | 'anomaly';

// 컬럼 매핑의 정본은 서비스 레이어, 상태값의 정본은 src/lib/statement-status.ts다.
// 같은 모양을 두 벌 두면 한쪽만 바뀐다.
export type { ColumnMapping, StatementStatus };

export type Profile = {
  id: string;
  plan: Plan;
  polar_customer_id: string | null;
  created_at: string;
};

export type Statement = {
  id: string;
  user_id: string;
  filename: string;
  status: StatementStatus;
  /** 사용자가 읽을 한국어 문장. */
  error: string | null;
  /** date-only 문자열. 파싱 전에는 null. */
  period_start: string | null;
  period_end: string | null;
  column_mapping: ColumnMapping | null;
  /** 적재 시점에 건너뛴 행 수. 새로고침 후에도 같은 안내를 보여주기 위해 저장한다. */
  skipped_rows: number;
  /** CSV 머리글. 수동 재매핑 드롭다운의 입력이다. */
  csv_headers: string[] | null;
  created_at: string;
  /** 상태 전이 시각. 동시 실행 가드의 5분 기준이다. */
  updated_at: string;
};

export type Transaction = {
  id: string;
  statement_id: string;
  user_id: string;
  /** date-only 문자열. Date로 바꾸면 UTC/KST 사이에서 하루가 밀린다. */
  txn_date: string;
  merchant: string;
  /** numeric → 문자열. 음수(환불)와 '0'은 정상 값이다. */
  amount: string;
  /** null = 미분류. 값은 8개 열거형뿐이다 (src/types/category.ts). */
  category: Category | null;
  // CSV 원본 행의 문자열 그대로. 원본 파일을 저장하지 않으므로(ADR-016) 수동 재매핑의 입력이다.
  raw_date: string | null;
  raw_merchant: string | null;
  raw_amount: string | null;
  created_at: string;
};

export type MerchantRule = {
  id: string;
  user_id: string;
  /** 정규화된 가맹점명 (src/lib/merchants.ts merchantKey). */
  merchant_key: string;
  category: Category;
  created_at: string;
};

export type Analysis = {
  id: string;
  statement_id: string;
  user_id: string;
  kind: AnalysisKind;
  payload: unknown;
  created_at: string;
};
