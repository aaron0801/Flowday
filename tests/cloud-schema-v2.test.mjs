import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ENVIRONMENTS } from "../js/config/environments.js";
import {
  CLOUD_DB_SCHEMA_VERSION,
  entityTypesForCloudSchema,
} from "../js/data/schema.js";

const migrationPath = new URL(
  "../supabase/migrations/20260809091007_flowday_cloud_schema_v2.sql",
  import.meta.url,
);
const sql = await readFile(migrationPath, "utf8");

const PRIVATE_TABLES = [
  "semesters",
  "things",
  "assignment_details",
  "exam_details",
  "project_details",
  "item_blocks",
  "thing_reminders",
  "course_schedule_rules",
  "course_occurrence_exceptions",
  "inbox_items",
  "item_links",
  "item_attachments",
  "tags",
  "thing_tags",
];

test("Cloud Schema 2 只使用新增式 Migration", () => {
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|column|schema|database)\b/i);
  assert.doesNotMatch(sql, /\btruncate\b/i);
  assert.doesNotMatch(sql, /\breset\b/i);
  assert.match(sql, /Flowday Cloud Schema 2 is additive/);
});

test("統一事情模型與所有專屬資料表存在", () => {
  for (const table of PRIVATE_TABLES) {
    assert.match(sql, new RegExp(`create table public\\.${table}\\b`, "i"), table);
  }
  assert.match(sql, /create table public\.item_revision_history/i);
});

test("學期生命週期用 archived_at 正式區分草稿與封存", () => {
  const semesters = sql.match(
    /create table public\.semesters[\s\S]+?alter table public\.courses/,
  )?.[0] ?? "";
  assert.match(semesters, /is_active boolean not null default false/);
  assert.match(semesters, /archived_at timestamptz/);
  assert.match(
    semesters,
    /constraint semester_current_not_archived check \([\s\S]+not is_active or archived_at is null/,
  );
  assert.match(
    sql,
    /when 'semesters' then jsonb_build_object\('is_active', false, 'archived_at', null\)/,
  );
});

test("所有可寫私人表啟用並強制 RLS", () => {
  assert.match(sql, /alter table public\.%I enable row level security/);
  assert.match(sql, /alter table public\.%I force row level security/);
  for (const table of PRIVATE_TABLES) {
    assert.match(sql, new RegExp(`'${table}'`), table);
  }
  assert.match(sql, /item_revision_history enable row level security/);
  assert.match(sql, /item_revision_history force row level security/);
});

test("RLS Policy 同時限制 authenticated 與 auth.uid", () => {
  assert.match(sql, /for select to authenticated[\s\S]+auth\.uid\(\)/);
  assert.match(sql, /for insert to authenticated[\s\S]+with check[\s\S]+auth\.uid\(\)/);
  assert.match(
    sql,
    /for update to authenticated[\s\S]+using[\s\S]+auth\.uid\(\)[\s\S]+with check[\s\S]+auth\.uid\(\)/,
  );
  assert.match(sql, /revoke all on public\.%I from anon/);
});

test("新資料表明確授權 Data API 且一般使用者不能直接 hard delete", () => {
  assert.match(
    sql,
    /grant select, insert, update on public\.%I to authenticated/,
  );
  assert.doesNotMatch(
    sql,
    /grant\s+[^;]*\bdelete\b[^;]*on public\.%I to authenticated/i,
  );
  assert.match(
    sql,
    /revoke all on public\.item_revision_history from public, anon, authenticated/,
  );
});

test("修改歷史只允許使用者讀取且由安全 Trigger 產生", () => {
  assert.match(
    sql,
    /revoke all on public\.item_revision_history from public, anon, authenticated/,
  );
  assert.match(sql, /grant select on public\.item_revision_history to authenticated/);
  assert.match(sql, /security definer[\s\S]+flowday_capture_item_revision/i);
  assert.doesNotMatch(
    sql,
    /grant\s+(?:insert|update|delete)[^;]*item_revision_history/i,
  );
});

test("舊作業與區塊使用原 UUID 且可重複安全回填", () => {
  assert.match(sql, /select\s+assignment\.id,[\s\S]+from public\.assignments assignment/i);
  assert.match(sql, /select\s+block\.id,[\s\S]+from public\.assignment_blocks block/i);
  assert.match(sql, /on conflict \(id\) do nothing/g);
  assert.match(sql, /things_legacy_source_uidx/);
  assert.match(sql, /item_blocks_legacy_source_uidx/);
});

test("關聯 Trigger 阻止跨帳號父子資料", () => {
  assert.match(sql, /flowday_validate_v2_relationship/);
  assert.match(sql, /parent\.user_id = new\.user_id/g);
  assert.match(sql, /flowday_thing_owner_mismatch/);
  assert.match(sql, /flowday_schedule_rule_owner_mismatch/);
  assert.match(sql, /flowday_tag_owner_mismatch/);
  assert.match(sql, /flowday_dependency_owner_mismatch/);
  assert.match(sql, /flowday_matched_thing_owner_mismatch/);
  assert.match(sql, /flowday_assignment_detail_type_mismatch/);
  assert.match(sql, /flowday_exam_detail_type_mismatch/);
  assert.match(sql, /flowday_project_detail_type_mismatch/);
});

test("共用關聯 Trigger 先依資料表分支再存取專屬欄位", () => {
  const validator = sql.match(
    /create or replace function public\.flowday_validate_v2_relationship\(\)[\s\S]+?\n\$\$;\n\ncreate trigger flowday_validate_course_v2_relationship/,
  )?.[0] ?? "";
  assert.match(validator, /if tg_table_name = 'courses' then/);
  assert.match(validator, /elsif tg_table_name = 'things' then/);
  assert.match(validator, /elsif tg_table_name = 'item_blocks' then/);
  assert.doesNotMatch(validator, /if tg_table_name = '[^']+' and new\./);
  assert.doesNotMatch(validator, /if tg_table_name in \([\s\S]+?\) and not exists/);
});

test("Tombstone 子項允許在父項已刪除後同步", () => {
  assert.match(
    sql,
    /\(new\.deleted_at is not null or parent\.deleted_at is null\)/,
  );
});

test("v2 原子 Mutation RPC 使用固定 allowlist 並保護系統欄位", () => {
  assert.match(sql, /flowday_v2_table_name/);
  assert.match(sql, /apply_entity_mutation_v2/);
  assert.match(sql, /target_table is null/);
  assert.match(sql, /- 'user_id' - 'created_at' - 'updated_at' - 'revision'/);
  assert.match(
    sql,
    /revoke all on function public\.apply_entity_mutation_v2[\s\S]+from public, anon/,
  );
  assert.match(
    sql,
    /grant execute on function public\.apply_entity_mutation_v2[\s\S]+to authenticated/,
  );
});

test("v2 部分更新不會把未送出的欄位重設為建立預設值", () => {
  assert.match(
    sql,
    /case when existing is null then default_payload else '\{\}'::jsonb end/,
  );
  assert.doesNotMatch(sql, /safe_payload := default_payload \|\|/);
});

test("Security Definer 函式不繼承 PUBLIC 執行權限", () => {
  assert.match(
    sql,
    /revoke all on function public\.flowday_capture_item_revision\(\) from public, anon, authenticated/,
  );
  assert.match(
    sql,
    /revoke all on function public\.delete_my_flowday_data\(\) from public, anon/,
  );
  assert.match(
    sql,
    /grant execute on function public\.delete_my_flowday_data\(\) to authenticated/,
  );
  assert.equal(
    (sql.match(/security definer\s+set search_path = pg_catalog, public/g) ?? []).length,
    2,
  );
});

test("資料表具備時間、類型、關聯與自然鍵索引", () => {
  assert.match(sql, /things_user_type_status_idx/);
  assert.match(sql, /things_user_due_idx/);
  assert.match(sql, /things_user_start_idx/);
  assert.match(sql, /courses_semester_idx/);
  assert.match(sql, /project_details_parent_idx/);
  assert.match(sql, /project_details_dependencies_idx/);
  assert.match(sql, /item_blocks_thing_idx/);
  assert.match(sql, /schedule_rules_course_idx/);
  assert.match(sql, /schedule_rules_semester_idx/);
  assert.match(sql, /inbox_items_matched_thing_idx/);
  assert.match(sql, /thing_tags_tag_idx/);
  assert.match(sql, /notification_rules_user_rule_uidx/);
});

test("專案子任務欄位可正式同步且資料庫拒絕跨專案依賴", () => {
  assert.match(sql, /stage_id uuid references public\.things\(id\)/);
  assert.match(sql, /assignee text check \(assignee is null or char_length\(assignee\) <= 120\)/);
  assert.match(sql, /dependency_ids uuid\[\] not null default '\{\}'/);
  assert.match(sql, /due_date date/);
  assert.match(sql, /due_time time/);
  assert.match(sql, /planned_start_time time/);
  assert.match(sql, /plan_order integer check \(plan_order is null or plan_order >= 0\)/);
  assert.match(sql, /item_block_plan_fields_require_date/);
  assert.match(sql, /item_blocks_user_plan_idx/);
  assert.match(sql, /item_block_due_time_requires_date/);
  assert.match(sql, /item_blocks_user_due_idx/);
  assert.match(sql, /item_block_no_self_dependency/);
  assert.match(sql, /item_blocks_stage_idx/);
  assert.match(sql, /item_blocks_dependencies_idx/);
  assert.match(sql, /detail\.parent_thing_id = new\.thing_id/);
  assert.match(sql, /dependency\.thing_id = new\.thing_id/g);
  assert.match(sql, /flowday_task_stage_owner_mismatch/);
  assert.match(sql, /flowday_task_dependency_owner_mismatch/);
  assert.match(sql, /flowday_task_dependency_cycle/);
  assert.match(sql, /flowday_task_dependency_in_use/);
  assert.match(sql, /flowday_project_stage_in_use/);
  assert.match(
    sql,
    /'completed', false, 'dependency_ids', array\[\]::uuid\[\], 'sort_order', 0/,
  );
});

test("Schema 1 舊客戶端新增課程不會被 v2 欄位的 NOT NULL 阻擋", () => {
  const alterCourses = sql.match(
    /alter table public\.courses[\s\S]+?create table public\.things/,
  )?.[0] ?? "";
  assert.doesNotMatch(alterCourses, /common_links jsonb not null/i);
  assert.doesNotMatch(alterCourses, /packing_items jsonb not null/i);
  assert.doesNotMatch(alterCourses, /notes text not null/i);
});

test("完成狀態的舊作業即使缺少 completed_at 仍可安全回填", () => {
  assert.match(
    sql,
    /when assignment\.status = 'completed'[\s\S]+coalesce\(assignment\.completed_at, assignment\.updated_at\)/,
  );
});

test("共用歷史 Trigger 不直接讀取只有部分資料表才有的欄位", () => {
  assert.doesNotMatch(sql, /new\.legacy_source_id/);
  assert.match(sql, /to_jsonb\(new\)->>'legacy_source_id'/);
});

test("Schema 版本升為 2 並要求 PostgREST 安全重載", () => {
  assert.match(sql, /'flowday-cloud',\s*2/);
  assert.match(sql, /notify pgrst, 'reload schema'/);
});

test("前端同步引擎與環境設定都使用 Cloud Schema 2", () => {
  assert.equal(CLOUD_DB_SCHEMA_VERSION, 2);
  assert.equal(ENVIRONMENTS.local.cloudDbSchema, 2);
  assert.equal(ENVIRONMENTS.staging.cloudDbSchema, 2);
  assert.equal(ENVIRONMENTS.production.cloudDbSchema, 2);
  for (const table of PRIVATE_TABLES) {
    assert.ok(entityTypesForCloudSchema().includes(table), table);
  }
});

test("Migration 不包含 Secret 或 service role", () => {
  assert.doesNotMatch(sql, /sb_secret_|service_role|database password|client_secret/i);
});
