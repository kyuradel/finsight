# Step 0: project-setup

## 읽어야 할 파일

먼저 아래 파일들을 읽고 프로젝트의 아키텍처와 설계 의도를 파악하라:

- `/CLAUDE.md`
- `/docs/USER_FLOWS.md` — 이 step이 만드는 화면이 등장하는 시나리오와 실패 경로
- `/docs/PRD.md`
- `/docs/ARCHITECTURE.md`
- `/docs/ADR.md`
- `/docs/UI_GUIDE.md`

이 step은 빈 저장소에서 시작한다. 저장소 루트에는 `CLAUDE.md`, `docs/`, `scripts/`, `phases/`, `.gitignore`, `.gitattributes`만 있고 Node 프로젝트는 아직 없다.

## 작업

### 1. Next.js 프로젝트 스캐폴딩

저장소 루트에 Next.js 15 App Router 프로젝트를 만든다. 비대화형으로 실행해야 한다:

```bash
npx --yes create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --no-turbopack --yes
```

디렉토리가 비어있지 않다는 이유로 거부되면, 수동으로 `package.json`을 만들고 `next@15 react react-dom typescript @types/react @types/node tailwindcss eslint eslint-config-next`를 설치한 뒤 App Router 구조를 직접 만든다. 어느 쪽이든 결과는 동일해야 한다.

`tsconfig.json`에 `"strict": true`가 켜져 있어야 한다.

### 2. 디렉토리 뼈대

`docs/ARCHITECTURE.md`의 디렉토리 구조를 따라 빈 디렉토리를 만든다. 이번 step에서 실제 파일이 들어가는 곳은 `src/lib`, `src/components`, `src/types`뿐이다. 나머지(`src/services`, `src/app/api`, 라우트 그룹)는 이후 step에서 채워진다 — **지금 placeholder 파일이나 빈 라우트를 만들지 마라.**

### 3. 테마 토큰 (`src/app/globals.css`)

`docs/UI_GUIDE.md`의 "색상" 절에 있는 표면/잉크, 카테고리 8색, 증감 시맨틱 색을 **전부** CSS 커스텀 프로퍼티로 정의한다. 값은 문서에 적힌 hex 그대로 쓴다 — 검증기를 통과한 값이므로 조정하지 마라.

다크 값은 **두 스코프 모두**에 선언한다:

```css
:root { /* 라이트 값 */ }

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { /* 다크 값 */ }
}

:root[data-theme="dark"] { /* 다크 값 */ }
```

`body`에는 명시적 배경색(`var(--page)`)과 글자색을 준다. Tailwind에서 이 변수들을 토큰으로 쓸 수 있게 연결한다(설치된 Tailwind 버전의 방식에 맞춰라 — v4면 `@theme inline`, v3면 `tailwind.config.ts`의 `theme.extend.colors`).

### 4. 테마 토글

- `src/components/ThemeToggle.tsx` — Client Component. `document.documentElement.dataset.theme`을 `'light' | 'dark'`로 바꾸고 `localStorage`에 저장한다. localStorage 읽기/쓰기는 try/catch로 감싼다.
- `src/app/layout.tsx` — `<head>`에 인라인 스크립트를 넣어 하이드레이션 전에 저장된 테마를 `data-theme`으로 적용한다. 초기 플래시가 없어야 한다. 저장된 값이 없으면 속성을 설정하지 않는다(= OS 설정을 따름).

서체는 `system-ui, -apple-system, "Segoe UI", sans-serif`로 고정한다. **next/font로 웹폰트를 불러오지 마라.**

### 5. 금액 포매터 (TDD로 작성)

`src/lib/format.ts`:

```ts
// 금액은 문자열로 받는다 (DB numeric 대응). 부동소수점 연산 금지.
export function formatKRW(amount: string): string
// 원 단위 정수 표기. 예: "12345" → "12,345원", "-3000" → "-3,000원", "0" → "0원"
// 소수점이 있으면 반올림하지 않고 버린다(카드 명세서는 원 단위).

export function formatCompactKRW(amount: string): string
// 타일/축 눈금용 축약. 예: "1234567" → "123만원", "12345" → "1.2만원", "9000" → "9,000원"
```

**테스트를 먼저 쓴다.** `src/lib/format.test.ts`에 위 예시를 포함한 케이스(0, 음수, 큰 값, 소수점, 자리수 경계)를 작성하고 실패를 확인한 뒤 구현하라.

### 6. Vitest 설정

- `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom` 설치
- `vitest.config.ts` — `environment: 'jsdom'`, `@` 별칭을 `src`로, setup 파일 등록
- `package.json`에 `"test": "vitest run"` 추가

## Acceptance Criteria

```bash
npm run lint
npm run build
npm test
```

세 커맨드 모두 에러 없이 통과해야 한다. `npm test`는 `src/lib/format.test.ts`가 실제로 실행되어 통과해야 한다(테스트 0건 통과로 넘어가면 실패로 간주).

## 검증 절차

1. 위 AC 커맨드를 실행한다.
2. 아키텍처 체크리스트를 확인한다:
   - ARCHITECTURE.md 디렉토리 구조를 따르는가?
   - ADR 기술 스택을 벗어나지 않았는가?
   - CLAUDE.md CRITICAL 규칙을 위반하지 않았는가?
   - UI_GUIDE.md 색상 값이 문서와 글자 단위로 일치하는가?
3. 결과에 따라 `phases/0-foundation/index.json`의 해당 step을 업데이트한다:
   - 성공 → `"status": "completed"`, `"summary": "산출물 한 줄 요약"`
   - 수정 3회 시도 후에도 실패 → `"status": "error"`, `"error_message": "구체적 에러 내용"`
   - 사용자 개입 필요 → `"status": "blocked"`, `"blocked_reason": "구체적 사유"` 후 즉시 중단

## 금지사항

- 랜딩 페이지나 대시보드 화면을 만들지 마라. 이유: 각각 `3-billing-deploy/step2`, `2-dashboard/step0`의 작업이고, 지금 만들면 UI_GUIDE 검토 없이 중복 구현된다.
- Supabase / Anthropic / Polar SDK를 설치하지 마라. 이유: 각 연동 step에서 설치하며, 지금 넣으면 쓰이지 않는 의존성이 남는다.
- 차트 라이브러리를 설치하지 마라. 이유: ADR-012에 따라 차트는 HTML/SVG로 직접 만든다.
- UI_GUIDE.md의 "AI 슬롭 안티패턴" 표에 있는 것을 쓰지 마라 (backdrop-filter, gradient-text, 글로우 애니메이션, 보라 계열 브랜드 색, gradient orb).
- `src/app/page.tsx`의 create-next-app 기본 랜딩을 그대로 두지 마라. 테마 토글과 `formatKRW` 출력 한 줄만 있는 최소 확인용 화면으로 교체하라. 이유: 기본 랜딩에는 외부 이미지·폰트 참조가 들어있다.
- 색상 hex 값을 "더 예쁘게" 조정하지 마라. 이유: 색각 이상 분리도 검증기를 통과한 값이고, 바꾸면 접근성 보장이 깨진다.
