import type { Metadata } from 'next';

import './globals.css';

export const metadata: Metadata = {
  title: 'FinSight',
  description: '카드 명세서를 올리면 지출을 분류하고 요약해 줍니다.',
};

// 하이드레이션 전에 저장된 테마를 적용해 초기 플래시를 막는다.
// 저장값이 없으면 속성을 설정하지 않는다 — OS 설정을 따른다.
// 키는 components/ThemeToggle.tsx의 STORAGE_KEY와 같아야 한다.
const themeScript = `try{var t=localStorage.getItem('finsight-theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
