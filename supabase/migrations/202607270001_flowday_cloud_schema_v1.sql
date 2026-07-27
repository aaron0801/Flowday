begin;

create extension if not exists pgcrypto with schema extensions;

create or replace function public.flowday_touch_private_row()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id is null then
      new.user_id := auth.uid();
    end if;
    if new.user_id is distinct from auth.uid() then
      raise exception 'flowday_user_id_mismatch' using errcode = '42501';
    end if;
    new.created_at := now();
    new.updated_at := new.created_at;
    new.revision := 1;
    if tg_table_name = 'profiles' then
      new.access_status := 'active';
    end if;
  else
    if new.user_id is distinct from old.user_id then
      raise exception 'flowday_user_id_immutable' using errcode = '42501';
    end if;
    if new.created_at is distinct from old.created_at then
      raise exception 'flowday_created_at_immutable' using errcode = '42501';
    end if;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
    new.revision := old.revision + 1;
    if tg_table_name = 'profiles' and new.access_status is distinct from old.access_status then
      raise exception 'flowday_access_status_immutable' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  access_status text not null default 'active' check (access_status in ('active', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  platform text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  teacher text not null default '',
  color text not null default 'blue',
  room text not null default '',
  schedule jsonb not null default '[]'::jsonb,
  pinned boolean not null default false,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id),
  title text not null,
  status text not null default 'not-started'
    check (status in ('not-started', 'in-progress', 'completed')),
  priority text not null default 'normal'
    check (priority in ('high', 'normal', 'low')),
  due_date date,
  due_time time,
  has_time boolean not null default false,
  next_action text not null default '',
  progress smallint check (progress between 0 and 100),
  source_type text not null default 'manual',
  completed_at timestamptz,
  pinned boolean not null default false,
  sort_order integer not null default 0,
  original_announcement text not null default '',
  parser_version text,
  parser_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  constraint assignment_time_requires_date check (
    (has_time = false and due_time is null)
    or (has_time = true and due_date is not null and due_time is not null)
  )
);

create table public.assignment_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id),
  block_type text not null check (
    block_type in (
      'task', 'deliverable', 'requirement', 'grading-criterion',
      'note', 'reminder', 'unknown'
    )
  ),
  content text not null,
  completed boolean not null default false,
  sort_order integer not null default 0,
  confidence text check (confidence in ('high', 'medium', 'low')),
  source_text text,
  scheduled_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.school_event_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_fingerprint text not null,
  processed_at timestamptz,
  hidden_at timestamptz,
  snoozed_until timestamptz,
  reminder_override jsonb,
  source_changed_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  unique (user_id, source_fingerprint)
);

create table public.notification_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  rule_type text not null,
  enabled boolean not null default true,
  offsets integer[] not null default '{}',
  quiet_hours jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid
);

create table public.notification_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null,
  notification_type text not null,
  title text not null,
  body text not null default '',
  scheduled_for timestamptz,
  shown_at timestamptz,
  read_at timestamptz,
  acknowledged_at timestamptz,
  snoozed_until timestamptz,
  dismissed_at timestamptz,
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  unique (user_id, fingerprint)
);

create table public.deleted_entities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  deleted_revision bigint not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check (revision > 0),
  deleted_at timestamptz,
  client_mutation_id uuid not null,
  last_modified_device_id uuid,
  unique (user_id, entity_type, entity_id)
);

create table public.allowed_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  enabled boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.schema_versions (
  id uuid primary key default gen_random_uuid(),
  schema_name text not null unique,
  version integer not null,
  applied_at timestamptz not null default now(),
  notes text
);

insert into public.schema_versions (schema_name, version, notes)
values ('flowday-cloud', 1, 'Flowday v0.3.0 initial cloud schema')
on conflict (schema_name) do update
set version = excluded.version, applied_at = now(), notes = excluded.notes;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'devices', 'courses', 'assignments', 'assignment_blocks',
    'user_preferences', 'school_event_states', 'notification_rules',
    'notification_inbox', 'deleted_entities'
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
      'create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))',
      table_name || '_select_own',
      table_name
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))',
      table_name || '_insert_own',
      table_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated '
      || 'using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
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

create index courses_user_idx on public.courses (user_id);
create index assignments_user_idx on public.assignments (user_id);
create index assignments_course_idx on public.assignments (course_id);
create index assignments_due_idx on public.assignments (user_id, due_date);
create index assignments_status_idx on public.assignments (user_id, status);
create index blocks_assignment_idx on public.assignment_blocks (assignment_id);
create index school_event_states_fingerprint_idx
  on public.school_event_states (user_id, source_fingerprint);

create or replace function public.flowday_validate_private_relationship()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_table_name = 'assignments' and new.course_id is not null
    and not exists (
      select 1 from public.courses
      where id = new.course_id and user_id = new.user_id and deleted_at is null
    )
  then
    raise exception 'flowday_course_owner_mismatch' using errcode = '42501';
  end if;
  if tg_table_name = 'assignment_blocks'
    and not exists (
      select 1 from public.assignments
      where id = new.assignment_id and user_id = new.user_id and deleted_at is null
    )
  then
    raise exception 'flowday_assignment_owner_mismatch' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger flowday_validate_assignment_relationship
before insert or update on public.assignments
for each row execute function public.flowday_validate_private_relationship();

create trigger flowday_validate_block_relationship
before insert or update on public.assignment_blocks
for each row execute function public.flowday_validate_private_relationship();

alter table public.allowed_users enable row level security;
alter table public.allowed_users force row level security;
revoke all on public.allowed_users from anon, authenticated;

alter table public.schema_versions enable row level security;
alter table public.schema_versions force row level security;
revoke all on public.schema_versions from anon;
grant select on public.schema_versions to authenticated;
create policy schema_versions_read_authenticated
  on public.schema_versions for select to authenticated using (true);

create or replace function public.flowday_table_name(entity_type text)
returns text
language sql
immutable
security invoker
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
    else null
  end
$$;

create or replace function public.apply_entity_mutation(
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
  target_table text := public.flowday_table_name(entity_type);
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
    'select to_jsonb(t) from public.%I t where user_id = $1 and client_mutation_id = $2 limit 1',
    target_table
  ) into duplicate using auth.uid(), client_mutation_id;
  if duplicate is not null then
    return jsonb_build_object('status', 'duplicate', 'entity', duplicate);
  end if;

  execute format(
    'select to_jsonb(t) from public.%I t where id = $1 and user_id = $2 for update',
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
    return jsonb_build_object('status', 'conflict', 'server_revision', null, 'server_entity', null);
  end if;

  default_payload := case target_table
    when 'profiles' then jsonb_build_object(
      'display_name', ''
    )
    when 'devices' then jsonb_build_object(
      'name', 'Flowday 裝置'
    )
    when 'courses' then jsonb_build_object(
      'teacher', '', 'color', 'blue', 'room', '', 'schedule', '[]'::jsonb,
      'pinned', false, 'sort_order', 0
    )
    when 'assignments' then jsonb_build_object(
      'status', 'not-started', 'priority', 'normal', 'has_time', false,
      'next_action', '', 'source_type', 'manual', 'pinned', false,
      'sort_order', 0, 'original_announcement', '', 'parser_metadata', '{}'::jsonb
    )
    when 'assignment_blocks' then jsonb_build_object(
      'completed', false, 'sort_order', 0
    )
    when 'user_preferences' then jsonb_build_object(
      'values', '{}'::jsonb
    )
    when 'notification_rules' then jsonb_build_object(
      'enabled', true, 'offsets', array[]::integer[], 'quiet_hours', '{}'::jsonb
    )
    when 'notification_inbox' then jsonb_build_object(
      'body', ''
    )
    else '{}'::jsonb
  end;

  safe_payload := default_payload || (coalesce(payload, '{}'::jsonb)
    - 'user_id' - 'created_at' - 'updated_at' - 'revision' - 'access_status')
    || jsonb_build_object(
      'id', entity_id,
      'user_id', auth.uid(),
      'client_mutation_id', client_mutation_id
    );
  if target_table = 'profiles' and existing is null then
    safe_payload := safe_payload || jsonb_build_object('access_status', 'active');
  end if;

  if existing is null then
    execute format(
      'insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).* returning to_jsonb(%I.*)',
      target_table, target_table, target_table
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
      and attribute.attname not in ('id', 'user_id', 'created_at', 'updated_at', 'revision');

    execute format(
      'update public.%I t set (%s) = '
      || '(select %s from jsonb_populate_record(t, $1) next_row) '
      || 'where t.id = $2 and t.user_id = $3 returning to_jsonb(t.*)',
      target_table, update_columns, update_values
    ) into result using safe_payload, entity_id, auth.uid();
  end if;

  return jsonb_build_object('status', 'applied', 'entity', result);
end;
$$;

revoke all on function public.apply_entity_mutation(text, uuid, bigint, uuid, jsonb) from public, anon;
grant execute on function public.apply_entity_mutation(text, uuid, bigint, uuid, jsonb) to authenticated;

create or replace function public.delete_my_flowday_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'flowday_auth_required' using errcode = '42501';
  end if;
  delete from public.assignment_blocks where user_id = current_user_id;
  delete from public.assignments where user_id = current_user_id;
  delete from public.courses where user_id = current_user_id;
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

create or replace function public.purge_deleted_entity(entity_type text, entity_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_table text := public.flowday_table_name(entity_type);
  target_entity_id uuid := entity_id;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'flowday_auth_required' using errcode = '42501';
  end if;
  if target_table is null then
    raise exception 'flowday_unknown_entity_type';
  end if;
  if target_table = 'assignments' then
    delete from public.assignment_blocks
    where assignment_id = target_entity_id
      and user_id = current_user_id
      and deleted_at is not null;
  end if;
  execute format(
    'delete from public.%I where id = $1 and user_id = $2 and deleted_at is not null',
    target_table
  ) using target_entity_id, current_user_id;
end;
$$;

revoke all on function public.purge_deleted_entity(text, uuid) from public, anon;
grant execute on function public.purge_deleted_entity(text, uuid) to authenticated;

commit;
