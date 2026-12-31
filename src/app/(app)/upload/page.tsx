import Link from 'next/link';

import UploadForm from '@/components/UploadForm';
import { createClient } from '@/lib/supabase/server';
import type { Plan } from '@/types/db';

// S5: CSV를 어디서 받는지 알아낸다. H1이 맞다면 여기가 최대 이탈 지점이므로 파일 선택
// 영역 옆에 경로 안내를 둔다. 카드사 웹사이트로 직접 링크하지 않는다 — 경로는 수시로
// 바뀌고 깨진 링크는 없느니만 못하다.
const ISSUER_GUIDES = [
  {
    issuer: '신한카드',
    path: '로그인 → 마이페이지 → 이용내역조회 → 기간 선택 → 엑셀 내려받기',
  },
  {
    issuer: '삼성카드',
    path: '로그인 → 이용내역 → 승인/매출내역 → 기간 선택 → 엑셀 내려받기',
  },
  {
    issuer: '현대카드',
    path: '로그인 → 이용대금명세서 → 월 선택 → 다운로드(엑셀)',
  },
  {
    issuer: 'KB국민카드',
    path: '로그인 → 이용내역조회 → 기간 선택 → 엑셀 저장',
  },
];

export default async function UploadPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from('profiles')
    .select('plan')
    .eq('id', user?.id ?? '')
    .maybeSingle();

  // 요금제 판정의 근거는 profiles.plan뿐이다. 진행 화면이 인사이트 단계를 보일지에만 쓴다 —
  // 기능 차단은 서버에서 한다.
  const plan: Plan = profile?.plan === 'pro' ? 'pro' : 'free';

  return (
    <section className="space-y-8">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">명세서 올리기</h1>
        <p className="text-sm leading-relaxed text-ink-secondary">
          카드사에서 받은 이용내역 CSV를 올리면 거래를 읽어 들입니다. 파일은 5MB, 거래 2,000건까지
          처리합니다.
        </p>
      </div>

      {/* H2: 금융 데이터를 올리기 전에 어디로 가는지 확인하고 싶어한다. */}
      <p className="text-sm leading-relaxed text-ink-secondary">
        분석을 위해 거래 날짜·가맹점명·금액이 Anthropic(미국)으로 전송됩니다. 업로드한 파일 원본은
        저장하지 않습니다.{' '}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-ink-primary">
          개인정보 처리방침
        </Link>
      </p>

      <UploadForm plan={plan} />

      <details className="rounded-lg border border-border bg-surface p-6">
        <summary className="cursor-pointer text-sm font-medium text-ink-muted">
          CSV는 어디서 받나요?
        </summary>
        <dl className="mt-4 space-y-3">
          {ISSUER_GUIDES.map(({ issuer, path }) => (
            <div key={issuer} className="space-y-1">
              <dt className="text-sm font-medium">{issuer}</dt>
              <dd className="text-sm leading-relaxed text-ink-secondary">{path}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm leading-relaxed text-ink-secondary">
          메뉴 이름과 위치는 카드사와 개편 시점에 따라 다를 수 있습니다. 엑셀로 받았다면 CSV로 다시
          저장해 올려 주세요.
        </p>
      </details>
    </section>
  );
}
