import { describe, expect, it } from 'vitest';

import { can, type Feature, type Plan } from '@/lib/entitlements';

const FEATURES: Feature[] = ['insights', 'anomaly', 'fullHistory'];

describe('can — 요금제별 기능 판정', () => {
  it.each(FEATURES)('free는 %s를 쓸 수 없다', (feature) => {
    expect(can('free', feature)).toBe(false);
  });

  it.each(FEATURES)('pro는 %s를 쓸 수 있다', (feature) => {
    expect(can('pro', feature)).toBe(true);
  });
});

// plan은 DB 컬럼이다. 마이그레이션 실수·수동 수정·웹훅 버그로 열거형 밖의 값이 들어올 수
// 있고, 그때 유료 기능이 열리는 쪽으로 틀리면 결제 없이 Pro가 된다. 닫히는 쪽으로 틀린다.
describe('can — fail closed', () => {
  it.each(['Pro', 'PRO', 'premium', 'admin', '', 'true'])(
    '알 수 없는 plan %o은 false다',
    (plan) => {
      expect(can(plan as Plan, 'insights')).toBe(false);
    },
  );

  it('plan이 없어도 throw하지 않고 false다', () => {
    expect(can(undefined as unknown as Plan, 'insights')).toBe(false);
    expect(can(null as unknown as Plan, 'anomaly')).toBe(false);
  });

  it('알 수 없는 기능 이름도 false다', () => {
    expect(can('pro', 'exportPdf' as Feature)).toBe(false);
  });
});
