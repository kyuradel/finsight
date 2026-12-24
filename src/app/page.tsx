import ThemeToggle from '@/components/ThemeToggle';
import { formatKRW } from '@/lib/format';

// 랜딩은 3-billing-deploy/step2에서 만든다. 여기는 토큰·토글 확인용 최소 화면이다.
export default function Home() {
  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-12">
      <p className="text-5xl font-semibold tracking-tight">{formatKRW('1234567')}</p>
      <ThemeToggle />
    </main>
  );
}
