import type { NextConfig } from "next";

import { assertProductionEnv } from "./src/lib/env";

// 프로덕션 빌드에 개발용 로그인이 켜진 채로 들어가면 빌드를 실패시킨다.
// 런타임 가드만 두면 켜 둔 사실을 배포 후에야 알게 된다.
assertProductionEnv(process.env);

const nextConfig: NextConfig = {
  // iconv-lite는 번들링하지 않고 Node가 직접 require 하게 둔다. 번들로 끌어들이면
  // 스트림 클래스 상속이 깨져 라우트 모듈 평가 단계("Class extends value undefined")에서 터진다.
  serverExternalPackages: ["iconv-lite"],
};

export default nextConfig;
