// 클라이언트 번들에 들어가도 되는 Supabase 환경변수는 URL과 anon 키뿐이다.
// NEXT_PUBLIC_ 접두사가 붙은 값은 Next가 빌드 시점에 인라인하므로 직접 참조한다.

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`MISSING_ENV:${name}`);
  }
  return value;
}

export function supabaseUrl(): string {
  return required('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabaseAnonKey(): string {
  return required('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
