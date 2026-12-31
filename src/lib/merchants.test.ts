import { describe, expect, it } from 'vitest';

import { merchantKey, uniqueMerchants } from '@/lib/merchants';

describe('uniqueMerchants — 정규화', () => {
  it('앞뒤 공백을 떼고 연속 공백을 한 칸으로 줄인다', () => {
    expect(uniqueMerchants(['  스타벅스   강남점 '])).toEqual(['스타벅스 강남점']);
  });

  it('공백만 다른 이름을 한 건으로 묶는다', () => {
    expect(uniqueMerchants(['스타벅스  강남점', '스타벅스 강남점'])).toEqual(['스타벅스 강남점']);
  });

  it('탭·개행도 공백으로 본다', () => {
    expect(uniqueMerchants(['이마트\t성수점', '이마트 성수점'])).toEqual(['이마트 성수점']);
  });

  it('빈 문자열과 공백뿐인 값은 버린다', () => {
    expect(uniqueMerchants(['', '   ', '김밥천국'])).toEqual(['김밥천국']);
  });
});

describe('uniqueMerchants — 중복 제거', () => {
  it('대소문자만 다른 이름을 한 건으로 묶는다', () => {
    expect(uniqueMerchants(['CU 테헤란로점', 'cu 테헤란로점', 'Cu 테헤란로점'])).toEqual([
      'CU 테헤란로점',
    ]);
  });

  it('처음 등장한 표기를 돌려준다', () => {
    expect(uniqueMerchants(['gs25 역삼점', 'GS25 역삼점'])).toEqual(['gs25 역삼점']);
  });

  it('등장 순서를 유지한다', () => {
    expect(uniqueMerchants(['배달의민족', '스타벅스', '배달의민족', '김밥천국'])).toEqual([
      '배달의민족',
      '스타벅스',
      '김밥천국',
    ]);
  });

  it('거래 건수가 아니라 고유 가맹점 수만큼 남는다', () => {
    const rows = Array.from({ length: 1000 }, (_, index) => `가맹점${index % 50}`);

    expect(uniqueMerchants(rows)).toHaveLength(50);
  });
});

describe('uniqueMerchants — 합치지 않는 것', () => {
  it('지점번호를 떼지 않는다', () => {
    expect(uniqueMerchants(['스타벅스 1234점', '스타벅스 5678점'])).toHaveLength(2);
  });

  it('지점명이 다르면 다른 가맹점이다', () => {
    expect(uniqueMerchants(['스타벅스 강남점', '스타벅스강남점', '스타벅스'])).toHaveLength(3);
  });

  it('한글 이름을 그대로 둔다', () => {
    expect(uniqueMerchants(['이마트24 강남, 2호점'])).toEqual(['이마트24 강남, 2호점']);
  });
});

describe('merchantKey', () => {
  it('공백 정규화와 소문자화를 함께 적용한다', () => {
    expect(merchantKey('  GS25   역삼점 ')).toBe('gs25 역삼점');
  });

  it('같은 가맹점의 여러 표기가 같은 키가 된다', () => {
    expect(merchantKey('CU 테헤란로점')).toBe(merchantKey('cu  테헤란로점'));
  });
});
