// 업로드 상한. 요금제 제한이 아니라 비용 남용 방어다 — PRD는 업로드 횟수를 제한하지 않는다.
// 명세서는 월 1회 발행이므로 정상 사용자는 이 선에 닿지 않는다.

export const DAILY_UPLOAD_LIMIT = 20;

export const RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** 경계를 이 함수에 가둔다. 호출부에서 숫자를 직접 비교하지 마라. */
export function isOverDailyLimit(countInLast24h: number): boolean {
  return countInLast24h > DAILY_UPLOAD_LIMIT;
}
