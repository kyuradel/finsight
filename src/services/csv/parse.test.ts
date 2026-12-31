// __fixtures__ 의 CSV 3종은 카드사 명세서를 모사해 만든 합성 데이터다. 실제 명세서가 아니다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeCsv } from '@/services/csv/decode';
import { MAX_ROWS, parseCsv } from '@/services/csv/parse';

function load(name: string) {
  return parseCsv(decodeCsv(readFileSync(join(process.cwd(), 'src/services/csv/__fixtures__', name))));
}

describe('parseCsv — fixture', () => {
  it('issuer-a: 헤더가 1행인 표를 그대로 읽는다', () => {
    const table = load('issuer-a.csv');

    expect(table.headers).toEqual(['이용일자', '가맹점명', '이용금액']);
    expect(table.rows).toHaveLength(12);
    expect(table.rows[0]).toEqual(['2026-01-03', '스타벅스 강남점', '5600']);
  });

  it('issuer-b: 헤더 앞 안내문 3행과 꼬리 합계 행을 버린다', () => {
    const table = load('issuer-b.csv');

    expect(table.headers).toEqual(['거래일', '가맹점', '승인금액', '할부개월']);
    expect(table.rows).toHaveLength(11);
    expect(table.rows[0][0]).toBe('20260201');
    expect(table.rows.some((row) => row[0] === '합계')).toBe(false);
  });

  it('issuer-c: 괄호 음수·콤마 금액을 원본 문자열 그대로 담는다', () => {
    const table = load('issuer-c.csv');

    expect(table.headers).toEqual(['승인일시', '이용하신곳', '금액(원)', '구분']);
    expect(table.rows).toHaveLength(12);
    expect(table.rows[2][2]).toBe('(12,000)');
    expect(table.rows[1][2]).toBe('15,400원');
  });

  it('따옴표 안의 콤마가 가맹점명 한 셀로 유지된다', () => {
    expect(load('issuer-a.csv').rows[1][1]).toBe('이마트24 강남, 2호점');
    expect(load('issuer-b.csv').rows[1][1]).toBe('파리바게뜨 삼성점, 본관');
    expect(load('issuer-c.csv').rows[1][1]).toBe('다이소 역삼, 1호점');
  });

  it('금액 0인 행을 버리지 않는다', () => {
    const zero = load('issuer-a.csv').rows.find((row) => row[1] === '쿠팡 포인트충전');

    expect(zero?.[2]).toBe('0');
  });
});

describe('parseCsv — 구조', () => {
  it('중복 헤더와 빈 헤더 셀을 원본 표기 그대로 둔다', () => {
    const table = parseCsv('금액,금액,,구분\n100,200,300,승인\n');

    expect(table.headers).toEqual(['금액', '금액', '', '구분']);
    expect(table.rows).toEqual([['100', '200', '300', '승인']]);
  });

  it('빈 파일을 거부한다', () => {
    expect(() => parseCsv('')).toThrow();
  });

  it('열이 하나도 식별되지 않으면 거부한다', () => {
    expect(() => parseCsv('안내문입니다\n또 다른 안내문입니다\n')).toThrow();
  });

  it('상한까지는 받아들인다', () => {
    const rows = Array.from({ length: MAX_ROWS }, (_, i) => `2026-01-01,가맹점${i},1000`);

    expect(parseCsv(`일자,가맹점,금액\n${rows.join('\n')}\n`).rows).toHaveLength(MAX_ROWS);
  });

  it('상한을 넘는 행 수를 거부한다', () => {
    const rows = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `2026-01-01,가맹점${i},1000`);

    expect(() => parseCsv(`일자,가맹점,금액\n${rows.join('\n')}\n`)).toThrow();
  });
});
