-- Injury body map for MLC cases. Run after mlc_cases.sql. Safe to run multiple times.
-- Injuries can be added, edited and removed until the list is finalised, then never again.

begin;

create table if not exists public.mlc_injuries (
  id uuid primary key default gen_random_uuid(),
  mlc_case_id uuid not null references public.mlc_cases(id) on delete restrict,
  doctor_id uuid not null default auth.uid(),
  body_view text not null check (body_view in ('front', 'back')),
  zone text not null check (length(zone) between 1 and 40),
  x numeric not null check (x between 0 and 1),
  y numeric not null check (y between 0 and 1),
  injury_type text not null check (injury_type in
    ('abrasion', 'contusion', 'laceration', 'incised', 'stab', 'burn', 'suspected_fracture', 'other')),
  length_cm numeric(5, 2) check (length_cm > 0),
  breadth_cm numeric(5, 2) check (breadth_cm > 0),
  depth_cm numeric(5, 2) check (depth_cm > 0),
  possible_cause text not null check (possible_cause in
    ('blunt', 'sharp', 'firearm', 'heat_chemical', 'other', 'reserved')),
  estimated_age text not null check (estimated_age in
    ('under_6h', '6_24h', '1_3d', 'over_3d', 'healed', 'uncertain')),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mlc_injuries_case_idx on public.mlc_injuries (mlc_case_id, created_at);

-- One row per finalised injury list.
create table if not exists public.mlc_injury_locks (
  mlc_case_id uuid primary key references public.mlc_cases(id) on delete restrict,
  doctor_id uuid not null,
  injury_count integer not null,
  finalized_at timestamptz not null default now()
);

alter table public.mlc_injuries enable row level security;
alter table public.mlc_injury_locks enable row level security;
revoke all on public.mlc_injuries from public, anon, authenticated;
revoke all on public.mlc_injury_locks from public, anon, authenticated;
grant select, insert, update, delete on public.mlc_injuries to authenticated;
grant select on public.mlc_injury_locks to authenticated;

drop policy if exists "Doctors manage injuries on their MLC cases" on public.mlc_injuries;
create policy "Doctors manage injuries on their MLC cases"
on public.mlc_injuries for all
to authenticated
using (doctor_id = auth.uid())
with check (
  doctor_id = auth.uid()
  and exists (
    select 1 from public.mlc_cases c
    where c.id = mlc_case_id and c.doctor_id = auth.uid()
  )
);

drop policy if exists "Doctors read their injury locks" on public.mlc_injury_locks;
create policy "Doctors read their injury locks"
on public.mlc_injury_locks for select
to authenticated
using (doctor_id = auth.uid());

-- Rejects every change after finalising. Locking the case row makes a save and a
-- finalise that happen together wait for each other.
create or replace function public.mlc_injuries_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case_id uuid;
begin
  if tg_op = 'INSERT' then
    v_case_id := new.mlc_case_id;
  else
    v_case_id := old.mlc_case_id;
  end if;

  perform 1 from public.mlc_cases where id = v_case_id for update;
  if exists (select 1 from public.mlc_injury_locks where mlc_case_id = v_case_id) then
    raise exception 'This injury list is finalised and cannot be changed';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.mlc_case_id is distinct from old.mlc_case_id
       or new.doctor_id is distinct from old.doctor_id
       or new.created_at is distinct from old.created_at then
      raise exception 'An injury cannot be moved to another case';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists mlc_injuries_guarded on public.mlc_injuries;
create trigger mlc_injuries_guarded
before insert or update or delete on public.mlc_injuries
for each row execute function public.mlc_injuries_guard();

create or replace function public.mlc_injury_locks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A finalised injury list cannot be reopened';
end;
$$;

drop trigger if exists mlc_injury_locks_guarded on public.mlc_injury_locks;
create trigger mlc_injury_locks_guarded
before update or delete on public.mlc_injury_locks
for each row execute function public.mlc_injury_locks_guard();

-- p_expected_count makes sure the doctor finalises the list that was on screen.
create or replace function public.finalize_mlc_injuries(p_case_id uuid, p_expected_count integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor uuid := auth.uid();
  v_count integer;
  v_at timestamptz;
begin
  perform 1 from public.mlc_cases where id = p_case_id and doctor_id = v_doctor for update;
  if not found then
    raise exception 'MLC case not found';
  end if;

  select finalized_at into v_at from public.mlc_injury_locks where mlc_case_id = p_case_id;
  if found then
    return v_at;
  end if;

  select count(*) into v_count from public.mlc_injuries where mlc_case_id = p_case_id;
  if v_count = 0 then
    raise exception 'Add at least one injury before finalising';
  end if;
  if v_count is distinct from p_expected_count then
    raise exception 'The injury list has changed. Please reload and check it again';
  end if;

  insert into public.mlc_injury_locks (mlc_case_id, doctor_id, injury_count)
  values (p_case_id, v_doctor, v_count)
  returning finalized_at into v_at;
  return v_at;
end;
$$;

revoke all on function public.finalize_mlc_injuries(uuid, integer) from public, anon;
grant execute on function public.finalize_mlc_injuries(uuid, integer) to authenticated;

commit;

notify pgrst, 'reload schema';
