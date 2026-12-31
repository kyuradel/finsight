// 요금제 권한 판정의 단일 진실 공급원 (docs/ARCHITECTURE.md "패턴").
//
// 라우트와 서버 컴포넌트는 can()만 호출한다. `plan === 'pro'` 같은 비교를 다른 파일에
// 다시 쓰면 기능이 늘어날 때 한쪽만 바뀌고, 그 차이는 "돈을 안 낸 사람이 유료 기능을
// 쓴다"로 나타난다.
//
// UI에서 버튼을 숨기는 것은 안내이지 차단이 아니다. 차단은 서버에서 이 함수로 한다.

import type { Plan } from '@/types/db';

export type { Plan };

export type Feature = 'insights' | 'anomaly' | 'fullHistory';

/** Pro가 여는 기능. 여기 없는 이름은 Pro에게도 닫힌다. */
const PRO_FEATURES: Record<Feature, true> = {
  insights: true,
  anomaly: true,
  fullHistory: true,
};

/**
 * plan은 DB 컬럼이므로 열거형 밖의 값이 들어올 수 있다. 그때 열리는 쪽으로 틀리면
 * 결제 없이 유료 기능이 나가므로, 모르는 값은 전부 false로 닫는다.
 */
export function can(plan: Plan, feature: Feature): boolean {
  if (plan !== 'pro') return false;

  return PRO_FEATURES[feature] === true;
}
