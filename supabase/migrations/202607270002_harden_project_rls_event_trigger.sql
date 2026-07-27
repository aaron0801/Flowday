begin;

-- Supabase 官方建議的 RLS 自動啟用 event trigger 只應由 PostgreSQL
-- 的 event trigger 機制呼叫，不需要透過 exposed RPC 對外開放。
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- 固定 helper function 的解析範圍，避免可變 search_path。
alter function public.flowday_table_name(text)
  set search_path = pg_catalog, public;

commit;
