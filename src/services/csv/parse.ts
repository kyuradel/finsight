import Papa from 'papaparse';

/** 컬럼의 의미를 해석하지 않은 표. headers는 원본 표기를 그대로 담는다. */
export type RawTable = { headers: string[]; rows: string[][] };

/** PRD "처리 한계". 상한을 올리려면 ADR-015를 함께 재검토한다. */
export const MAX_ROWS = 2000;

function countFilled(row: string[]): number {
  return row.filter((cell) => cell.trim() !== '').length;
}

/**
 * 헤더 행을 자동 탐색한다: 비어있지 않은 셀이 2개 이상이고, 이후 행 중 열 개수가 같은
 * 행이 있는 첫 행. 그 앞의 안내문 행들은 버린다.
 */
function findHeaderIndex(rows: string[][]): number {
  // 길이별 잔여 개수를 들고 가며 "이후 행"을 O(n)으로 본다.
  const remaining = new Map<number, number>();
  for (const row of rows) {
    remaining.set(row.length, (remaining.get(row.length) ?? 0) + 1);
  }

  for (let i = 0; i < rows.length; i += 1) {
    const length = rows[i].length;
    remaining.set(length, (remaining.get(length) ?? 0) - 1);

    if (countFilled(rows[i]) >= 2 && (remaining.get(length) ?? 0) > 0) {
      return i;
    }
  }

  return -1;
}

export function parseCsv(text: string): RawTable {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });

  const headerIndex = findHeaderIndex(parsed.data);
  if (headerIndex === -1) {
    throw new Error('NO_HEADER');
  }

  const headers = parsed.data[headerIndex];
  const rows = parsed.data
    .slice(headerIndex + 1)
    // 헤더보다 열이 적은 꼬리 행(합계, 안내문)은 버린다.
    .filter((row) => row.length >= headers.length)
    .map((row) => row.slice(0, headers.length));

  // 상한을 두지 않으면 거부 시점이 '파싱 중 크래시'가 된다.
  if (rows.length > MAX_ROWS) {
    throw new Error('TOO_MANY_ROWS');
  }

  return { headers, rows };
}
