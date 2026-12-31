// __fixtures__ 의 CSV 3종은 카드사 명세서를 모사해 만든 합성 데이터다. 실제 명세서가 아니다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeCsv } from '@/services/csv/decode';

function fixture(name: string): Buffer {
  return readFileSync(join(process.cwd(), 'src/services/csv/__fixtures__', name));
}

describe('decodeCsv', () => {
  it('UTF-8 BOM을 떼고 디코딩한다', () => {
    const text = decodeCsv(fixture('issuer-a.csv'));

    expect(text.startsWith('이용일자')).toBe(true);
    expect(text).not.toContain('﻿');
  });

  it('EUC-KR(CP949) 파일을 한글로 디코딩한다', () => {
    const text = decodeCsv(fixture('issuer-b.csv'));

    expect(text).toContain('거래일,가맹점,승인금액,할부개월');
    expect(text).toContain('김밥천국 역삼점');
  });

  it('BOM 없는 UTF-8 파일을 CP949로 잘못 디코딩하지 않는다', () => {
    const text = decodeCsv(fixture('issuer-c.csv'));

    expect(text.startsWith('승인일시')).toBe(true);
    expect(text).toContain('컴포즈커피 선릉점');
  });

  it('BOM 없는 짧은 UTF-8 한글도 깨뜨리지 않는다', () => {
    expect(decodeCsv(Buffer.from('가맹점명', 'utf8'))).toBe('가맹점명');
  });

  it('어느 인코딩으로도 읽히지 않는 바이트는 거부한다', () => {
    // UTF-16LE BOM. UTF-8로도, CP949로도 의미 있는 텍스트가 되지 않는다.
    expect(() => decodeCsv(Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]))).toThrow();
  });
});
