import { createBrowserClient } from '@supabase/ssr';

import { supabaseAnonKey, supabaseUrl } from './env';

/** 브라우저용 클라이언트. anon 키만 쓴다 — RLS가 행 격리를 보장한다. */
export function createClient() {
  return createBrowserClient(supabaseUrl(), supabaseAnonKey());
}
