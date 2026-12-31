// __fixtures__ 의 CSV 3종은 카드사 명세서를 모사해 만든 합성 데이터다. 실제 명세서가 아니다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createFakeAnthropicService } from '@/services/anthropic/fake';
import { decodeCsv } from '@/services/csv/decode';
import { parseCsv } from '@/services/csv/parse';

const fake = createFakeAnthropicService();

function headersOf(name: string): string[] {
  const path = join(process.cwd(), 'src/services/csv/__fixtures__', name);
  return parseCsv(decodeCsv(readFileSync(path))).headers;
}

describe('fake mapColumns — fixture 헤더', () => {
  it.each([
    ['issuer-a.csv', ['이용일자', '가맹점명', '이용금액']],
    ['issuer-b.csv', ['거래일', '가맹점', '승인금액', '할부개월']],
    ['issuer-c.csv', ['승인일시', '이용하신곳', '금액(원)', '구분']],
  ])('%s의 세 컬럼을 찾는다', async (file, expected) => {
    const headers = headersOf(file);
    expect(headers).toEqual(expected);

    await expect(fake.mapColumns(headers, [])).resolves.toEqual({
      date: 0,
      merchant: 1,
      amount: 2,
    });
  });

  it('컬럼 순서가 달라도 인덱스로 찾는다', async () => {
    const mapping = await fake.mapColumns(['구분', '이용금액', '가맹점명', '이용일자'], []);

    expect(mapping).toEqual({ date: 3, merchant: 2, amount: 1 });
  });
});

describe('fake mapColumns — 매핑 불가', () => {
  it('세 역할 중 하나라도 못 찾으면 throw 한다', async () => {
    await expect(fake.mapColumns(['이용일자', '가맹점명', '구분'], [])).rejects.toThrow();
  });

  it('헤더가 없으면 throw 한다', async () => {
    await expect(fake.mapColumns([], [])).rejects.toThrow();
  });

  it('한 컬럼이 두 역할에 걸리면 throw 한다', async () => {
    // '거래일금액' 하나로 날짜와 금액을 동시에 채우려 들면 같은 인덱스가 두 번 나온다.
    await expect(fake.mapColumns(['거래일금액', '가맹점명'], [])).rejects.toThrow();
  });
});
