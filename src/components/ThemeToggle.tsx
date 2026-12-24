'use client';

import { useEffect, useState } from 'react';

// layout.tsx의 인라인 스크립트와 같은 키를 쓴다. 한쪽만 바꾸면 테마가 복원되지 않는다.
const STORAGE_KEY = 'finsight-theme';

type Theme = 'light' | 'dark';

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    // 인라인 스크립트가 이미 저장값을 반영했다. 없으면 OS 설정을 읽는다.
    const applied = document.documentElement.dataset.theme;
    if (applied === 'light' || applied === 'dark') {
      setTheme(applied);
      return;
    }
    setTheme(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }, []);

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 저장이 막혀 있어도(시크릿 모드 등) 이번 세션의 전환은 유지된다.
    }
    setTheme(next);
  }

  const label = theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환';

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      className="rounded-md border border-border px-4 py-3 text-sm text-ink-primary transition-colors duration-150 hover:bg-surface"
    >
      {label}
    </button>
  );
}
