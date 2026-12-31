import iconv from 'iconv-lite';

/**
 * 업로드된 CSV 바이트를 문자열로 디코딩한다.
 * UTF-8 BOM이 있으면 떼고 UTF-8로, 없으면 UTF-8 엄격 디코딩 후 실패 시 CP949로 읽는다.
 *
 * CP949를 먼저 시도하지 않는 이유: CP949는 거의 모든 바이트열을 에러 없이 받아들이므로,
 * 먼저 시도하면 UTF-8 파일이 깨진 한글로 조용히 디코딩된다.
 */
export function decodeCsv(buffer: Buffer): string {
  const hasBom = buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const body = hasBom ? buffer.subarray(3) : buffer;

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    // BOM이 UTF-8이라고 선언했는데 깨졌다면 CP949로 되돌리지 않는다.
    if (hasBom) {
      throw new Error('DECODE_FAILED');
    }
  }

  // iconv-lite는 읽을 수 없는 바이트를 U+FFFD로 대체할 뿐 throw 하지 않는다.
  const cp949 = iconv.decode(body, 'cp949');
  if (cp949.includes('�')) {
    throw new Error('DECODE_FAILED');
  }

  return cp949;
}
