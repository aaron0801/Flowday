begin;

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
    if tg_table_name = 'profiles' then
      if (to_jsonb(new)->>'access_status')
        is distinct from (to_jsonb(old)->>'access_status')
      then
        raise exception 'flowday_access_status_immutable' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

commit;
