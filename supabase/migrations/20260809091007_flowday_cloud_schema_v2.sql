begin;

-- Flowday Cloud Schema 2 is additive. Schema 1 tables remain available during
-- the compatibility window so older clients and pending mutations can finish.

create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  academic_year text,
  term text,
  start_date date,
  end_date date,
  is_active boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint semester_current_not_archived check (
    not is_active or archived_at is null
  ),
  constraint semester_date_order check (
    start_date is null or end_date is null or end_date >= start_date
  )
);

alter table public.courses
  add column if not exists semester_id uuid references public.semesters(id),
  add column if not exists credits numeric(4, 1),
  add column if not exists platform_name text,
  add column if not exists platform_url text,
  -- These remain nullable during the Schema 1 compatibility window because
  -- the v1 generic RPC inserts a complete composite record and would otherwise
  -- turn omitted v2 fields into explicit NULL constraint failures.
  add column if not exists common_links jsonb default '[]'::jsonb,
  add column if not exists packing_items jsonb default '[]'::jsonb,
  add column if not exists notes text default '';

create table public.things (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null check (
    type in (
      'assignment', 'exam', 'course-session', 'school-event', 'reminder',
      'personal-event', 'project-stage', 'draft', 'inbox-item'
    )
  ),
  status text not null default 'inbox' check (
    status in (
      'inbox', 'not-started', 'planned', 'in-progress', 'waiting',
      'completed', 'cancelled', 'archived'
    )
  ),
  start_date date,
  start_time time,
  end_date date,
  end_time time,
  all_day boolean not null default false,
  due_date date,
  due_time time,
  course_id uuid references public.courses(id),
  semester_id uuid references public.semesters(id),
  location text,
  notes text,
  priority text not null default 'normal'
    check (priority in ('critical', 'high', 'normal', 'low')),
  source text not null default 'manual',
  source_text text,
  source_image text,
  completed_at timestamptz,
  pinned boolean not null default false,
  sort_order integer not null default 0,
  version integer not null default 1 check (version > 0),
  legacy_source_type text,
  legacy_source_id uuid,
  legacy_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint thing_start_time_requires_date check (
    start_time is null or start_date is not null
  ),
  constraint thing_end_time_requires_date check (
    end_time is null or end_date is not null
  ),
  constraint thing_due_time_requires_date check (
    due_time is null or due_date is not null
  ),
  constraint thing_all_day_has_no_time check (
    all_day = false or (start_time is null and end_time is null)
  ),
  constraint thing_date_order check (
    start_date is null or end_date is null or end_date >= start_date
  ),
  constraint thing_completed_state check (
    (status = 'completed' and completed_at is not null)
    or (status <> 'completed' and completed_at is null)
  )
);

create table public.assignment_details (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null unique references public.things(id),
  assignment_type text,
  suggested_start_date date,
  actual_start_date date,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  submission_platform text,
  submission_url text,
  delivery_specification text,
  filename_rule text,
  penalty_rule text,
  is_group_assignment boolean not null default false,
  internal_due_date date,
  internal_due_time time,
  group_details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint assignment_internal_time_requires_date check (
    internal_due_time is null or internal_due_date is not null
  ),
  constraint assignment_group_details_object check (
    jsonb_typeof(group_details) = 'object'
  )
);

create table public.exam_details (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null unique references public.things(id),
  scope text,
  question_types jsonb not null default '[]'::jsonb,
  room text,
  seat text,
  open_book boolean,
  allowed_items jsonb not null default '[]'::jsonb,
  review_progress smallint check (review_progress between 0 and 100),
  grade text,
  makeup_information text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.project_details (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null unique references public.things(id),
  parent_thing_id uuid references public.things(id),
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  dependency_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint project_detail_no_self_dependency check (not (thing_id = any(dependency_ids))),
  constraint project_detail_parent_is_not_self check (
    parent_thing_id is null or parent_thing_id <> thing_id
  )
);

create table public.item_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null references public.things(id),
  stage_id uuid references public.things(id),
  block_type text not null check (
    block_type in (
      'task', 'deliverable', 'requirement', 'grading-criterion', 'note',
      'reminder', 'unknown', 'review-topic', 'packing-item'
    )
  ),
  content text not null,
  completed boolean not null default false,
  scheduled_date date,
  planned_start_time time,
  plan_order integer check (plan_order is null or plan_order >= 0),
  due_date date,
  due_time time,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  assignee text check (assignee is null or char_length(assignee) <= 120),
  dependency_ids uuid[] not null default '{}',
  sort_order integer not null default 0,
  confidence text check (confidence in ('high', 'medium', 'low')),
  source_text text,
  legacy_source_type text,
  legacy_source_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint item_block_no_self_dependency check (not (id = any(dependency_ids))),
  constraint item_block_plan_fields_require_date check (
    scheduled_date is not null or (planned_start_time is null and plan_order is null)
  ),
  constraint item_block_due_time_requires_date check (due_time is null or due_date is not null)
);

create table public.thing_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null references public.things(id),
  trigger_type text not null default 'relative'
    check (trigger_type in ('relative', 'absolute')),
  offset_minutes integer,
  scheduled_for timestamptz,
  enabled boolean not null default true,
  acknowledged_at timestamptz,
  snoozed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint thing_reminder_trigger_value check (
    (trigger_type = 'relative' and offset_minutes is not null and scheduled_for is null)
    or (trigger_type = 'absolute' and scheduled_for is not null)
  )
);

create table public.course_schedule_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id),
  semester_id uuid references public.semesters(id),
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  week_pattern text not null default 'all'
    check (week_pattern in ('all', 'odd', 'even', 'specific')),
  week_numbers integer[] not null default '{}',
  valid_from date,
  valid_until date,
  location text,
  online_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint course_rule_time_order check (end_time > start_time),
  constraint course_rule_date_order check (
    valid_from is null or valid_until is null or valid_until >= valid_from
  ),
  constraint course_rule_specific_weeks check (
    week_pattern <> 'specific' or cardinality(week_numbers) > 0
  )
);

create table public.course_occurrence_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  schedule_rule_id uuid not null references public.course_schedule_rules(id),
  occurrence_date date not null,
  exception_type text not null
    check (exception_type in ('cancelled', 'moved', 'room-change', 'online')),
  replacement_date date,
  replacement_start_time time,
  replacement_end_time time,
  replacement_location text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  unique (user_id, schedule_rule_id, occurrence_date)
);

create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null unique references public.things(id),
  input_type text not null default 'text'
    check (input_type in ('text', 'share', 'image', 'manual')),
  raw_content text not null default '',
  parse_status text not null default 'pending'
    check (parse_status in ('pending', 'parsing', 'review', 'resolved', 'failed')),
  parse_result jsonb not null default '{}'::jsonb,
  matched_thing_id uuid references public.things(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.item_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null references public.things(id),
  label text,
  url text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.item_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null references public.things(id),
  name text not null,
  media_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  storage_path text,
  external_url text,
  checksum text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.thing_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  thing_id uuid not null references public.things(id),
  tag_id uuid not null references public.tags(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  unique (user_id, thing_id, tag_id)
);

-- Server-generated, append-only history. Authenticated clients may read their
-- own rows but cannot insert, update, or delete history directly.
create table public.item_revision_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  entity_revision bigint not null,
  operation text not null check (operation in ('insert', 'update', 'delete', 'migration')),
  changed_fields text[] not null default '{}',
  change_summary jsonb not null default '{}'::jsonb,
  client_mutation_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, entity_type, entity_id, entity_revision)
);

create unique index things_legacy_source_uidx
  on public.things (user_id, legacy_source_type, legacy_source_id)
  where legacy_source_id is not null;
create unique index item_blocks_legacy_source_uidx
  on public.item_blocks (user_id, legacy_source_type, legacy_source_id)
  where legacy_source_id is not null;
create unique index tags_user_name_uidx
  on public.tags (user_id, lower(name))
  where deleted_at is null;
create unique index notification_rules_user_rule_uidx
  on public.notification_rules (user_id, rule_type)
  where deleted_at is null;

-- Stable-ID and idempotent backfill. Missing v2-only fields remain null rather
-- than being inferred from titles, notes, or dates.
insert into public.things (
  id, user_id, title, type, status, due_date, due_time, course_id, priority,
  source, source_text, completed_at, pinned, sort_order, version,
  legacy_source_type, legacy_source_id, legacy_payload,
  created_at, updated_at, revision, deleted_at, client_mutation_id,
  last_modified_device_id
)
select
  assignment.id,
  assignment.user_id,
  assignment.title,
  'assignment',
  case assignment.status
    when 'not-started' then 'not-started'
    when 'in-progress' then 'in-progress'
    when 'completed' then 'completed'
  end,
  assignment.due_date,
  case when assignment.has_time then assignment.due_time else null end,
  assignment.course_id,
  assignment.priority,
  assignment.source_type,
  nullif(assignment.original_announcement, ''),
  case
    when assignment.status = 'completed'
      then coalesce(assignment.completed_at, assignment.updated_at)
    else null
  end,
  assignment.pinned,
  assignment.sort_order,
  1,
  'assignments',
  assignment.id,
  jsonb_build_object(
    'next_action', assignment.next_action,
    'progress', assignment.progress,
    'parser_version', assignment.parser_version,
    'parser_metadata', assignment.parser_metadata
  ),
  assignment.created_at,
  assignment.updated_at,
  assignment.revision,
  assignment.deleted_at,
  assignment.client_mutation_id,
  assignment.last_modified_device_id
from public.assignments assignment
on conflict (id) do nothing;

insert into public.assignment_details (
  id, user_id, thing_id, created_at, updated_at, revision, deleted_at,
  client_mutation_id, last_modified_device_id
)
select
  assignment.id,
  assignment.user_id,
  assignment.id,
  assignment.created_at,
  assignment.updated_at,
  assignment.revision,
  assignment.deleted_at,
  assignment.client_mutation_id,
  assignment.last_modified_device_id
from public.assignments assignment
on conflict (id) do nothing;

insert into public.item_blocks (
  id, user_id, thing_id, block_type, content, completed, scheduled_date,
  sort_order, confidence, source_text, legacy_source_type, legacy_source_id,
  created_at, updated_at, revision, deleted_at, client_mutation_id,
  last_modified_device_id
)
select
  block.id,
  block.user_id,
  block.assignment_id,
  block.block_type,
  block.content,
  block.completed,
  block.scheduled_date,
  block.sort_order,
  block.confidence,
  block.source_text,
  'assignment_blocks',
  block.id,
  block.created_at,
  block.updated_at,
  block.revision,
  block.deleted_at,
  block.client_mutation_id,
  block.last_modified_device_id
from public.assignment_blocks block
where exists (
  select 1 from public.things thing
  where thing.id = block.assignment_id and thing.user_id = block.user_id
)
on conflict (id) do nothing;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'semesters', 'things', 'assignment_details', 'exam_details',
    'project_details', 'item_blocks', 'thing_reminders',
    'course_schedule_rules', 'course_occurrence_exceptions', 'inbox_items',
    'item_links', 'item_attachments', 'tags', 'thing_tags'
  ]
  loop
    execute format(
      'create trigger %I before insert or update on public.%I '
      || 'for each row execute function public.flowday_touch_private_row()',
      'flowday_touch_' || table_name,
      table_name
    );
    execute format('alter table public.%I enable row level security', table_name);
    execute format('alter table public.%I force row level security', table_name);
    execute format('revoke all on public.%I from anon', table_name);
    execute format('grant select, insert, update on public.%I to authenticated', table_name);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      || 'using (user_id = (select auth.uid()))',
      table_name || '_select_own',
      table_name
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      || 'with check (user_id = (select auth.uid()))',
      table_name || '_insert_own',
      table_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated '
      || 'using (user_id = (select auth.uid())) '
      || 'with check (user_id = (select auth.uid()))',
      table_name || '_update_own',
      table_name
    );
    execute format(
      'create unique index %I on public.%I (user_id, client_mutation_id)',
      table_name || '_user_mutation_uidx',
      table_name
    );
    execute format(
      'create index %I on public.%I (user_id, updated_at desc)',
      table_name || '_user_updated_idx',
      table_name
    );
    execute format(
      'create index %I on public.%I (user_id, deleted_at)',
      table_name || '_user_deleted_idx',
      table_name
    );
  end loop;
end;
$$;

alter table public.item_revision_history enable row level security;
alter table public.item_revision_history force row level security;
revoke all on public.item_revision_history from public, anon, authenticated;
grant select on public.item_revision_history to authenticated;
create policy item_revision_history_select_own
  on public.item_revision_history
  for select to authenticated
  using (user_id = (select auth.uid()));

create index things_user_type_status_idx
  on public.things (user_id, type, status)
  where deleted_at is null;
create index things_user_due_idx
  on public.things (user_id, due_date, due_time)
  where deleted_at is null;
create index things_user_start_idx
  on public.things (user_id, start_date, start_time)
  where deleted_at is null;
create index things_course_idx on public.things (course_id);
create index things_semester_idx on public.things (semester_id);
create index courses_semester_idx on public.courses (semester_id)
  where semester_id is not null;
create index project_details_parent_idx on public.project_details (parent_thing_id)
  where parent_thing_id is not null;
create index project_details_dependencies_idx
  on public.project_details using gin (dependency_ids);
create index item_blocks_thing_idx on public.item_blocks (thing_id, sort_order);
create index item_blocks_user_plan_idx
  on public.item_blocks (user_id, scheduled_date, plan_order)
  where deleted_at is null and scheduled_date is not null;
create index item_blocks_user_due_idx on public.item_blocks (user_id, due_date, due_time)
  where deleted_at is null and due_date is not null;
create index item_blocks_stage_idx on public.item_blocks (stage_id, sort_order)
  where stage_id is not null and deleted_at is null;
create index item_blocks_dependencies_idx on public.item_blocks using gin (dependency_ids);
create index thing_reminders_thing_idx on public.thing_reminders (thing_id);
create index schedule_rules_course_idx
  on public.course_schedule_rules (course_id, semester_id, weekday);
create index schedule_rules_semester_idx
  on public.course_schedule_rules (semester_id)
  where semester_id is not null;
create index occurrence_exceptions_rule_date_idx
  on public.course_occurrence_exceptions (schedule_rule_id, occurrence_date);
create index inbox_items_parse_status_idx
  on public.inbox_items (user_id, parse_status, updated_at desc);
create index inbox_items_matched_thing_idx
  on public.inbox_items (matched_thing_id)
  where matched_thing_id is not null;
create index item_links_thing_idx on public.item_links (thing_id, sort_order);
create index item_attachments_thing_idx on public.item_attachments (thing_id, sort_order);
create index thing_tags_thing_idx on public.thing_tags (thing_id);
create index thing_tags_tag_idx on public.thing_tags (tag_id)
  where deleted_at is null;
create index revision_history_entity_idx
  on public.item_revision_history (user_id, entity_type, entity_id, entity_revision desc);

create or replace function public.flowday_validate_v2_relationship()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- NEW is a polymorphic record. Branch on the table before touching fields
  -- that do not exist on every relation; SQL expression order is not a safety
  -- boundary for a shared trigger function.
  if tg_table_name = 'courses' then
    if new.semester_id is not null and not exists (
      select 1 from public.semesters parent
      where parent.id = new.semester_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_semester_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'things' then
    if new.course_id is not null and not exists (
      select 1 from public.courses parent
      where parent.id = new.course_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_course_owner_mismatch' using errcode = '42501';
    end if;

    if new.semester_id is not null and not exists (
      select 1 from public.semesters parent
      where parent.id = new.semester_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_semester_owner_mismatch' using errcode = '42501';
    end if;

    if tg_op = 'UPDATE'
      and old.type = 'project-stage'
      and old.deleted_at is null
      and new.deleted_at is not null
      and (
        exists (
          select 1 from public.item_blocks task
          where task.user_id = new.user_id
            and task.stage_id = new.id
            and task.deleted_at is null
        )
        or exists (
          select 1 from public.project_details dependent
          where dependent.user_id = new.user_id
            and new.id = any(dependent.dependency_ids)
            and dependent.deleted_at is null
        )
      )
    then
      raise exception 'flowday_project_stage_in_use' using errcode = '23503';
    end if;

  elsif tg_table_name = 'assignment_details' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and parent.type = 'assignment'
    ) then
      raise exception 'flowday_assignment_detail_type_mismatch' using errcode = '23514';
    end if;

  elsif tg_table_name = 'exam_details' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and parent.type = 'exam'
    ) then
      raise exception 'flowday_exam_detail_type_mismatch' using errcode = '23514';
    end if;

  elsif tg_table_name = 'project_details' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if new.deleted_at is null and not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and parent.type = 'project-stage'
    ) then
      raise exception 'flowday_project_detail_type_mismatch' using errcode = '23514';
    end if;
    if new.parent_thing_id is not null and not exists (
      select 1 from public.things parent
      where parent.id = new.parent_thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_parent_thing_owner_mismatch' using errcode = '42501';
    end if;
    if new.deleted_at is null and exists (
      select 1
      from unnest(new.dependency_ids) dependency_id
      left join public.things dependency
        on dependency.id = dependency_id
        and dependency.user_id = new.user_id
        and dependency.type = 'project-stage'
        and dependency.deleted_at is null
      left join public.project_details dependency_detail
        on dependency_detail.thing_id = dependency.id
        and dependency_detail.user_id = new.user_id
        and dependency_detail.parent_thing_id = new.parent_thing_id
        and dependency_detail.deleted_at is null
      where dependency.id is null or dependency_detail.id is null
    ) then
      raise exception 'flowday_dependency_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'item_blocks' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if new.deleted_at is null and new.stage_id is not null and not exists (
      select 1
      from public.things stage
      join public.project_details detail
        on detail.thing_id = stage.id
        and detail.user_id = new.user_id
        and detail.parent_thing_id = new.thing_id
        and detail.deleted_at is null
      where stage.id = new.stage_id
        and stage.user_id = new.user_id
        and stage.type = 'project-stage'
        and stage.deleted_at is null
    ) then
      raise exception 'flowday_task_stage_owner_mismatch' using errcode = '42501';
    end if;
    if new.deleted_at is null and exists (
      select 1
      from unnest(new.dependency_ids) dependency_id
      left join public.item_blocks dependency
        on dependency.id = dependency_id
        and dependency.user_id = new.user_id
        and dependency.thing_id = new.thing_id
        and dependency.block_type = 'task'
        and dependency.deleted_at is null
      where dependency.id is null
    ) then
      raise exception 'flowday_task_dependency_owner_mismatch' using errcode = '42501';
    end if;
    if new.deleted_at is null and cardinality(new.dependency_ids) <> (
      select count(distinct dependency_id)
      from unnest(new.dependency_ids) dependency_id
    ) then
      raise exception 'flowday_task_dependency_duplicate' using errcode = '23514';
    end if;
    if new.deleted_at is null and exists (
      with recursive dependency_chain as (
        select dependency.id, dependency.dependency_ids, array[dependency.id] path
        from public.item_blocks dependency
        where dependency.id = any(new.dependency_ids)
          and dependency.user_id = new.user_id
          and dependency.thing_id = new.thing_id
          and dependency.deleted_at is null
        union all
        select dependency.id, dependency.dependency_ids, chain.path || dependency.id
        from dependency_chain chain
        cross join lateral unnest(chain.dependency_ids) dependency_id
        join public.item_blocks dependency
          on dependency.id = dependency_id
          and dependency.user_id = new.user_id
          and dependency.thing_id = new.thing_id
          and dependency.deleted_at is null
        where not dependency.id = any(chain.path)
      )
      select 1
      from dependency_chain
      where new.id = any(dependency_ids)
    ) then
      raise exception 'flowday_task_dependency_cycle' using errcode = '23514';
    end if;
    if tg_op = 'UPDATE'
      and old.deleted_at is null
      and new.deleted_at is not null
      and exists (
        select 1
        from public.item_blocks dependent
        where dependent.user_id = new.user_id
          and dependent.thing_id = new.thing_id
          and dependent.deleted_at is null
          and new.id = any(dependent.dependency_ids)
      )
    then
      raise exception 'flowday_task_dependency_in_use' using errcode = '23503';
    end if;

  elsif tg_table_name = 'thing_reminders' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'course_schedule_rules' then
    if not exists (
      select 1 from public.courses parent
      where parent.id = new.course_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_course_owner_mismatch' using errcode = '42501';
    end if;
    if new.semester_id is not null and not exists (
      select 1 from public.semesters parent
      where parent.id = new.semester_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_semester_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'course_occurrence_exceptions' then
    if not exists (
      select 1 from public.course_schedule_rules parent
      where parent.id = new.schedule_rule_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_schedule_rule_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'inbox_items' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if new.matched_thing_id is not null and not exists (
      select 1 from public.things matched
      where matched.id = new.matched_thing_id
        and matched.user_id = new.user_id
        and matched.deleted_at is null
    ) then
      raise exception 'flowday_matched_thing_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'item_links' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'item_attachments' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;

  elsif tg_table_name = 'thing_tags' then
    if not exists (
      select 1 from public.things parent
      where parent.id = new.thing_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_thing_owner_mismatch' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.tags parent
      where parent.id = new.tag_id
        and parent.user_id = new.user_id
        and (new.deleted_at is not null or parent.deleted_at is null)
    ) then
      raise exception 'flowday_tag_owner_mismatch' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger flowday_validate_course_v2_relationship
before insert or update on public.courses
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_thing_relationship
before insert or update on public.things
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_assignment_detail_relationship
before insert or update on public.assignment_details
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_exam_detail_relationship
before insert or update on public.exam_details
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_project_detail_relationship
before insert or update on public.project_details
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_item_block_relationship
before insert or update on public.item_blocks
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_thing_reminder_relationship
before insert or update on public.thing_reminders
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_schedule_rule_relationship
before insert or update on public.course_schedule_rules
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_occurrence_exception_relationship
before insert or update on public.course_occurrence_exceptions
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_inbox_item_relationship
before insert or update on public.inbox_items
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_item_link_relationship
before insert or update on public.item_links
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_item_attachment_relationship
before insert or update on public.item_attachments
for each row execute function public.flowday_validate_v2_relationship();
create trigger flowday_validate_thing_tag_relationship
before insert or update on public.thing_tags
for each row execute function public.flowday_validate_v2_relationship();

create or replace function public.flowday_v2_table_name(entity_type text)
returns text
language sql
immutable
security invoker
set search_path = pg_catalog, public
as $$
  select case entity_type
    when 'profiles' then 'profiles'
    when 'devices' then 'devices'
    when 'courses' then 'courses'
    when 'assignments' then 'assignments'
    when 'assignment_blocks' then 'assignment_blocks'
    when 'user_preferences' then 'user_preferences'
    when 'school_event_states' then 'school_event_states'
    when 'notification_rules' then 'notification_rules'
    when 'notification_inbox' then 'notification_inbox'
    when 'semesters' then 'semesters'
    when 'things' then 'things'
    when 'assignment_details' then 'assignment_details'
    when 'exam_details' then 'exam_details'
    when 'project_details' then 'project_details'
    when 'item_blocks' then 'item_blocks'
    when 'thing_reminders' then 'thing_reminders'
    when 'course_schedule_rules' then 'course_schedule_rules'
    when 'course_occurrence_exceptions' then 'course_occurrence_exceptions'
    when 'inbox_items' then 'inbox_items'
    when 'item_links' then 'item_links'
    when 'item_attachments' then 'item_attachments'
    when 'tags' then 'tags'
    when 'thing_tags' then 'thing_tags'
    else null
  end
$$;

create or replace function public.apply_entity_mutation_v2(
  entity_type text,
  entity_id uuid,
  base_revision bigint,
  client_mutation_id uuid,
  payload jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  target_table text := public.flowday_v2_table_name(entity_type);
  existing jsonb;
  duplicate jsonb;
  result jsonb;
  default_payload jsonb;
  safe_payload jsonb;
  update_columns text;
  update_values text;
begin
  if auth.uid() is null then
    raise exception 'flowday_auth_required' using errcode = '42501';
  end if;
  if target_table is null then
    raise exception 'flowday_unknown_entity_type';
  end if;

  execute format(
    'select to_jsonb(t) from public.%I t '
    || 'where user_id = $1 and client_mutation_id = $2 limit 1',
    target_table
  ) into duplicate using auth.uid(), client_mutation_id;
  if duplicate is not null then
    return jsonb_build_object('status', 'duplicate', 'entity', duplicate);
  end if;

  execute format(
    'select to_jsonb(t) from public.%I t '
    || 'where id = $1 and user_id = $2 for update',
    target_table
  ) into existing using entity_id, auth.uid();

  if existing is not null and (existing->>'revision')::bigint <> base_revision then
    return jsonb_build_object(
      'status', 'conflict',
      'server_revision', (existing->>'revision')::bigint,
      'server_entity', existing
    );
  end if;
  if existing is null and base_revision <> 0 then
    return jsonb_build_object(
      'status', 'conflict',
      'server_revision', null,
      'server_entity', null
    );
  end if;

  default_payload := case target_table
    when 'profiles' then jsonb_build_object('display_name', '')
    when 'devices' then jsonb_build_object('name', 'Flowday 裝置')
    when 'courses' then jsonb_build_object(
      'teacher', '', 'color', 'blue', 'room', '', 'schedule', '[]'::jsonb,
      'pinned', false, 'sort_order', 0, 'common_links', '[]'::jsonb,
      'packing_items', '[]'::jsonb, 'notes', ''
    )
    when 'assignments' then jsonb_build_object(
      'status', 'not-started', 'priority', 'normal', 'has_time', false,
      'next_action', '', 'source_type', 'manual', 'pinned', false,
      'sort_order', 0, 'original_announcement', '', 'parser_metadata', '{}'::jsonb
    )
    when 'assignment_blocks' then jsonb_build_object(
      'completed', false, 'sort_order', 0
    )
    when 'user_preferences' then jsonb_build_object('values', '{}'::jsonb)
    when 'notification_rules' then jsonb_build_object(
      'enabled', true, 'offsets', array[]::integer[], 'quiet_hours', '{}'::jsonb
    )
    when 'notification_inbox' then jsonb_build_object('body', '')
    when 'semesters' then jsonb_build_object('is_active', false, 'archived_at', null)
    when 'things' then jsonb_build_object(
      'status', 'inbox', 'all_day', false, 'priority', 'normal',
      'source', 'manual', 'pinned', false, 'sort_order', 0, 'version', 1,
      'legacy_payload', '{}'::jsonb
    )
    when 'assignment_details' then jsonb_build_object(
      'is_group_assignment', false, 'group_details', '{}'::jsonb
    )
    when 'exam_details' then jsonb_build_object(
      'question_types', '[]'::jsonb, 'allowed_items', '[]'::jsonb
    )
    when 'project_details' then jsonb_build_object(
      'dependency_ids', array[]::uuid[]
    )
    when 'item_blocks' then jsonb_build_object(
      'completed', false, 'dependency_ids', array[]::uuid[], 'sort_order', 0
    )
    when 'thing_reminders' then jsonb_build_object(
      'trigger_type', 'relative', 'enabled', true
    )
    when 'course_schedule_rules' then jsonb_build_object(
      'week_pattern', 'all', 'week_numbers', array[]::integer[]
    )
    when 'inbox_items' then jsonb_build_object(
      'input_type', 'text', 'raw_content', '', 'parse_status', 'pending',
      'parse_result', '{}'::jsonb
    )
    when 'item_links' then jsonb_build_object('sort_order', 0)
    when 'item_attachments' then jsonb_build_object('sort_order', 0)
    else '{}'::jsonb
  end;

  -- Defaults belong to a newly inserted row only. Applying them during an
  -- update would silently replace fields omitted from a partial mutation.
  safe_payload := (
    case when existing is null then default_payload else '{}'::jsonb end
  ) || (
    coalesce(payload, '{}'::jsonb)
      - 'user_id' - 'created_at' - 'updated_at' - 'revision'
      - 'access_status'
  ) || jsonb_build_object(
    'id', entity_id,
    'user_id', auth.uid(),
    'client_mutation_id', client_mutation_id
  );
  if target_table = 'profiles' and existing is null then
    safe_payload := safe_payload || jsonb_build_object('access_status', 'active');
  end if;

  if existing is null then
    execute format(
      'insert into public.%I '
      || 'select (jsonb_populate_record(null::public.%I, $1)).* '
      || 'returning to_jsonb(%I.*)',
      target_table,
      target_table,
      target_table
    ) into result using safe_payload;
  else
    select
      string_agg(format('%I', attribute.attname), ', ' order by attribute.attnum),
      string_agg(format('next_row.%I', attribute.attname), ', ' order by attribute.attnum)
    into update_columns, update_values
    from pg_catalog.pg_attribute attribute
    where attribute.attrelid = format('public.%I', target_table)::regclass
      and attribute.attnum > 0
      and not attribute.attisdropped
      and attribute.attname not in (
        'id', 'user_id', 'created_at', 'updated_at', 'revision'
      );

    execute format(
      'update public.%I target set (%s) = '
      || '(select %s from jsonb_populate_record(target, $1) next_row) '
      || 'where target.id = $2 and target.user_id = $3 '
      || 'returning to_jsonb(target.*)',
      target_table,
      update_columns,
      update_values
    ) into result using safe_payload, entity_id, auth.uid();
  end if;

  return jsonb_build_object('status', 'applied', 'entity', result);
end;
$$;

revoke all on function public.apply_entity_mutation_v2(
  text, uuid, bigint, uuid, jsonb
) from public, anon;
grant execute on function public.apply_entity_mutation_v2(
  text, uuid, bigint, uuid, jsonb
) to authenticated;

create or replace function public.flowday_capture_item_revision()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  before_row jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  after_row jsonb := to_jsonb(new);
  changed text[];
  operation_name text := case
    when tg_op = 'INSERT'
      and nullif(to_jsonb(new)->>'legacy_source_id', '') is not null
      then 'migration'
    when tg_op = 'INSERT' then 'insert'
    when new.deleted_at is not null and old.deleted_at is null then 'delete'
    else 'update'
  end;
begin
  select coalesce(array_agg(key order by key), array[]::text[])
  into changed
  from (
    select key
    from jsonb_object_keys(after_row) key
    where (after_row -> key) is distinct from (before_row -> key)
      and key not in (
        'updated_at', 'revision', 'client_mutation_id',
        'source_text', 'source_image', 'notes', 'legacy_payload'
      )
  ) changed_keys;

  insert into public.item_revision_history (
    user_id, entity_type, entity_id, entity_revision, operation,
    changed_fields, change_summary, client_mutation_id
  ) values (
    new.user_id,
    tg_table_name,
    new.id,
    new.revision,
    operation_name,
    changed,
    jsonb_build_object('changed_field_count', cardinality(changed)),
    new.client_mutation_id
  )
  on conflict (user_id, entity_type, entity_id, entity_revision) do nothing;
  return new;
end;
$$;

revoke all on function public.flowday_capture_item_revision() from public, anon, authenticated;

create trigger flowday_history_things
after insert or update on public.things
for each row execute function public.flowday_capture_item_revision();
create trigger flowday_history_item_blocks
after insert or update on public.item_blocks
for each row execute function public.flowday_capture_item_revision();
create trigger flowday_history_assignment_details
after insert or update on public.assignment_details
for each row execute function public.flowday_capture_item_revision();
create trigger flowday_history_exam_details
after insert or update on public.exam_details
for each row execute function public.flowday_capture_item_revision();
create trigger flowday_history_project_details
after insert or update on public.project_details
for each row execute function public.flowday_capture_item_revision();

create or replace function public.delete_my_flowday_data()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'flowday_auth_required' using errcode = '42501';
  end if;
  delete from public.item_revision_history where user_id = current_user_id;
  delete from public.thing_tags where user_id = current_user_id;
  delete from public.tags where user_id = current_user_id;
  delete from public.item_attachments where user_id = current_user_id;
  delete from public.item_links where user_id = current_user_id;
  delete from public.inbox_items where user_id = current_user_id;
  delete from public.course_occurrence_exceptions where user_id = current_user_id;
  delete from public.course_schedule_rules where user_id = current_user_id;
  delete from public.thing_reminders where user_id = current_user_id;
  delete from public.item_blocks where user_id = current_user_id;
  delete from public.project_details where user_id = current_user_id;
  delete from public.exam_details where user_id = current_user_id;
  delete from public.assignment_details where user_id = current_user_id;
  delete from public.things where user_id = current_user_id;
  delete from public.assignment_blocks where user_id = current_user_id;
  delete from public.assignments where user_id = current_user_id;
  delete from public.courses where user_id = current_user_id;
  delete from public.semesters where user_id = current_user_id;
  delete from public.school_event_states where user_id = current_user_id;
  delete from public.notification_inbox where user_id = current_user_id;
  delete from public.notification_rules where user_id = current_user_id;
  delete from public.user_preferences where user_id = current_user_id;
  delete from public.deleted_entities where user_id = current_user_id;
  delete from public.devices where user_id = current_user_id;
  delete from public.profiles where user_id = current_user_id;
end;
$$;

revoke all on function public.delete_my_flowday_data() from public, anon;
grant execute on function public.delete_my_flowday_data() to authenticated;

insert into public.schema_versions (schema_name, version, notes)
values (
  'flowday-cloud',
  2,
  'Flowday v0.4.0 additive unified thing model'
)
on conflict (schema_name) do update
set version = excluded.version, applied_at = now(), notes = excluded.notes;

notify pgrst, 'reload schema';

commit;
