import type { NextConfig } from "next";

import { assertProductionEnv } from "./src/lib/env";

// 프로덕션 빌드에 개발용 로그인이 켜진 채로 들어가면 빌드를 실패시킨다.
// 런타임 가드만 두면 켜 둔 사실을 배포 후에야 알게 된다.
assertProductionEnv(process.env);

const nextConfig: NextConfig = {
  /* config options here */
};

export default nextConfig;
