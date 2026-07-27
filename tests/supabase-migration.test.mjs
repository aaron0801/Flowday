import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/202607270001_flowday_cloud_schema_v1.sql", import.meta.url),
  "utf8",
);
const hardeningMigration = await readFile(
  new URL("../supabase/migrations/202607270002_harden_project_rls_event_trigger.sql", import.meta.url),
  "utf8",
);
const triggerFixMigration = await readFile(
  new URL("../supabase/migrations/202607270003_fix_private_row_trigger.sql", import.meta.url),
  "utf8",
);

const privateTables = [
  "profiles",
  "devices",
  "courses",
  "assignments",
  "assignment_blocks",
  "user_preferences",
  "school_event_states",
  "notification_rules",
  "notification_inbox",
  "deleted_entities",
];

test("Cloud Schema 1 建立全部必要資料表", () => {
  for (const table of [...privateTables, "allowed_users", "schema_versions"]) {
    assert.match(migration, new RegExp(`create table public\\.${table}\\b`));
  }
});

test("所有私人表預設拒絕 anonymous 並啟用與強制 RLS", () => {
  assert.match(migration, /alter table public\.%I enable row level security/);
  assert.match(migration, /alter table public\.%I force row level security/);
  assert.match(migration, /revoke all on public\.%I from anon/);
  assert.match(migration, /grant select, insert, update on public\.%I to authenticated/);
  assert.doesNotMatch(migration, /grant select, insert, update, delete on public\.%I/);
  assert.doesNotMatch(migration, /for delete to authenticated/);
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)/);
});

test("user_id、created_at 與 revision 由 trigger 保護", () => {
  assert.match(migration, /flowday_user_id_immutable/);
  assert.match(migration, /flowday_created_at_immutable/);
  assert.match(migration, /new\.created_at := now\(\)/);
  assert.match(migration, /new\.revision := old\.revision \+ 1/);
  assert.match(migration, /new\.user_id is distinct from auth\.uid\(\)/);
});

test("profile access_status 不能由前端 payload 設定或修改", () => {
  assert.match(migration, /new\.access_status := 'active'/);
  assert.match(migration, /flowday_access_status_immutable/);
  assert.match(migration, /- 'access_status'/);
});

test("原子 mutation RPC 會檢查 base revision 與 client mutation 去重", () => {
  assert.match(migration, /create or replace function public\.apply_entity_mutation/);
  assert.match(migration, /existing->>'revision'/);
  assert.match(migration, /status', 'conflict'/);
  assert.match(migration, /status', 'duplicate'/);
  assert.match(migration, /client_mutation_id/);
});

test("一般資料以 tombstone 保存，完整刪除只允許本人 RPC", () => {
  assert.match(migration, /deleted_at timestamptz/);
  assert.match(migration, /create table public\.deleted_entities/);
  assert.match(migration, /create or replace function public\.delete_my_flowday_data/);
  assert.match(migration, /current_user_id uuid := auth\.uid\(\)/);
  assert.match(migration, /revoke all on function public\.delete_my_flowday_data\(\) from public, anon/);
  assert.match(migration, /create or replace function public\.purge_deleted_entity/);
  assert.match(migration, /security definer[\s\S]*delete from public\.assignment_blocks/);
  assert.match(migration, /deleted_at is not null/);
});

test("原子 mutation insert 先補資料表預設值，避免 jsonb 寫入繞過 SQL default", () => {
  assert.match(migration, /default_payload := case target_table/);
  assert.match(migration, /when 'assignments' then jsonb_build_object/);
  assert.match(migration, /safe_payload := default_payload \|\|/);
});

test("Supabase RLS 自動啟用函式不暴露為公開 RPC", () => {
  assert.match(
    hardeningMigration,
    /revoke all on function public\.rls_auto_enable\(\) from public, anon, authenticated/,
  );
  assert.match(
    hardeningMigration,
    /alter function public\.flowday_table_name\(text\)[\s\S]*set search_path = pg_catalog, public/,
  );
  assert.doesNotMatch(hardeningMigration, /\b(drop|truncate|reset)\b/i);
});

test("共用 private row trigger 不會在非 profile 資料列讀取不存在欄位", () => {
  assert.match(
    triggerFixMigration,
    /if tg_table_name = 'profiles' then[\s\S]*to_jsonb\(new\)->>'access_status'/,
  );
  assert.doesNotMatch(
    triggerFixMigration,
    /tg_table_name = 'profiles' and new\.access_status/,
  );
  assert.doesNotMatch(triggerFixMigration, /\b(drop|truncate|reset)\b/i);
});
