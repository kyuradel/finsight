import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';

// 통합 테스트(*.integration.test.ts)는 로컬 Supabase 스택을 요구하므로
// 기본 실행에서 제외한다. `npm test`는 스택 없이 통과해야 한다.
// 통합 테스트는 `npm run test:integration` (= --mode integration)으로만 돈다.
export default defineConfig(({ mode }) => {
  const integration = mode === 'integration';

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    test: integration
      ? {
          environment: 'node',
          include: ['src/**/*.integration.test.ts'],
          // vitest는 .env.local을 자동으로 읽지 않는다.
          env: loadEnv(mode, process.cwd(), ''),
        }
      : {
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          exclude: [...configDefaults.exclude, '**/*.integration.test.*'],
        },
  };
});
