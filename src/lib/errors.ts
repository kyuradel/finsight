// 사용자에게 보여줄 실패 사유를 한 곳에 모은다.
//
// statements.error에는 여기서 만든 문장만 저장하고, 화면은 그 값을 그대로 출력한다.
// 원본 예외 메시지·스택·SQL 오류·API 응답 본문을 넣지 않는다 — 내부 구조가 노출되고
// 가맹점명 같은 값이 섞여 들어간다. 프론트에서 문구를 새로 만들지도 않는다.
//
// 서버 로그에는 코드와 statementId만 남긴다 (CLAUDE.md CRITICAL).

export const APP_ERROR_CODES = [
  'FILE_NOT_CSV',
  'FILE_TOO_LARGE',
  'DECODE_FAILED',
  'NO_HEADER',
  'TOO_MANY_ROWS',
  'MAPPING_FAILED',
  'NO_VALID_ROWS',
  'CLASSIFY_FAILED',
  'INSIGHT_FAILED',
  'RATE_LIMITED',
  'TIMEOUT',
  'UNKNOWN',
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

type Context = Record<string, string | number>;

/**
 * 한국어 한 문장. 무엇이 잘못됐고 무엇을 하면 되는지를 함께 담는다.
 * ctx가 없어도 문장이 성립해야 한다 — 호출부가 건수를 못 구하는 경로가 있다.
 */
export function userMessage(code: AppErrorCode, ctx?: Context): string {
  switch (code) {
    case 'FILE_NOT_CSV':
      return 'CSV 파일만 올릴 수 있습니다.';
    case 'FILE_TOO_LARGE':
      return '파일이 5MB를 넘습니다. 기간을 나눠 다시 받아 주세요.';
    case 'DECODE_FAILED':
      return '파일을 읽을 수 없습니다. 카드사에서 CSV 형식으로 다시 내려받아 주세요.';
    case 'NO_HEADER':
      return '표의 머리글을 찾지 못했습니다. 카드사에서 CSV 형식으로 다시 내려받아 주세요.';
    case 'TOO_MANY_ROWS':
      return ctx?.count === undefined
        ? '거래가 너무 많습니다. 기간을 나눠 다시 올려주세요.'
        : `거래가 ${ctx.count}건으로 너무 많습니다. 기간을 나눠 다시 올려주세요.`;
    case 'MAPPING_FAILED':
      return '컬럼을 자동으로 찾지 못했습니다. 날짜·가맹점·금액 컬럼을 직접 지정해 주세요.';
    case 'NO_VALID_ROWS':
      return '읽을 수 있는 거래가 없습니다. 컬럼 지정이 맞는지 확인해 주세요.';
    case 'CLASSIFY_FAILED':
      // 거래 원본은 이미 저장되어 있다 (USER_FLOWS 3절). 그 사실을 문장에 담아야
      // 사용자가 다시 업로드하지 않고 재시도를 누른다.
      return '거래를 분류하지 못했습니다. 거래 내역은 그대로 있으니 다시 시도해 주세요.';
    case 'INSIGHT_FAILED':
      return '인사이트를 만들지 못했습니다. 분류 결과는 그대로 볼 수 있습니다.';
    case 'RATE_LIMITED':
      return ctx?.when === undefined
        ? '하루 업로드 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
        : `하루 업로드 한도에 도달했습니다. ${ctx.when} 이후에 다시 시도할 수 있습니다.`;
    case 'TIMEOUT':
      return '분석이 제한 시간을 넘겼습니다. 다시 시도해 주세요.';
    default:
      return '문제가 생겨 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }
}
