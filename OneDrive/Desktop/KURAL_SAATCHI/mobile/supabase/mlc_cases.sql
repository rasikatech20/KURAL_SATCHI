-- Emergency medico-legal cases (MLC): quick opening and a police intimation tracker.
-- Run in the Supabase SQL Editor. Safe to run multiple times.
-- This is an internal record only. Nothing here contacts the police.

begin;

-- 1. Patients: unidentified patients and the emergency room.
alter table public.patients
  add column if not exists location text not null default 'icu';

alter table public.patients drop constraint if exists patients_location_check;
alter table public.patients add constraint patients_location_check
  check (location in ('emergency', 'icu', 'ward', 'recovery_room'));

alter table public.patients drop constraint if exists patients_gender_check;
alter table public.patients add constraint patients_gender_check
  check (gender in ('Male', 'Female', 'Other', 'Unknown'));

-- 2. Tables.
create table if not exists public.mlc_counters (
  year integer primary key,
  last_no integer not null
);

create table if not exists public.mlc_cases (
  id uuid primary key default gen_random_uuid(),
  mlc_no text not null unique,
  -- "restrict" stops an MLC patient from being deleted.
  patient_id uuid not null unique references public.patients(id) on delete restrict,
  doctor_id uuid not null,
  request_key text not null,
  case_type text not null
    check (case_type in ('road_accident', 'assault', 'poisoning', 'burns', 'fall', 'other')),
  condition text not null check (condition in ('critical', 'stable')),
  emergency_consent boolean not null default false,
  opened_at timestamptz not null default now(),
  intimation_status text not null default 'pending'
    check (intimation_status in ('pending', 'sent', 'acknowledged')),
  sent_at timestamptz,
  sent_by uuid,
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  police_station text not null default '',
  police_reference text not null default '',
  unique (doctor_id, request_key),
  check (condition = 'critical' or not emergency_consent)
);

-- 3. Access: doctors read their own cases; all writes go through the functions below.
alter table public.mlc_counters enable row level security;
alter table public.mlc_cases enable row level security;
revoke all on public.mlc_counters from public, anon, authenticated;
revoke all on public.mlc_cases from public, anon, authenticated;
grant select on public.mlc_cases to authenticated;

drop policy if exists "Doctors can read their MLC cases" on public.mlc_cases;
create policy "Doctors can read their MLC cases"
on public.mlc_cases for select
to authenticated
using (doctor_id = auth.uid());

-- 4. Guard: opening details never change, and the tracker only moves forward.
create or replace function public.mlc_cases_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'MLC cases can never be deleted';
  end if;

  if (new.id, new.mlc_no, new.patient_id, new.doctor_id, new.request_key, new.case_type,
      new.condition, new.emergency_consent, new.opened_at)
     is distinct from
     (old.id, old.mlc_no, old.patient_id, old.doctor_id, old.request_key, old.case_type,
      old.condition, old.emergency_consent, old.opened_at) then
    raise exception 'MLC opening details cannot be changed';
  end if;

  if old.intimation_status = 'pending' and new.intimation_status = 'sent' then
    if new.sent_at is null or new.sent_by is null or new.acknowledged_at is not null then
      raise exception 'Sent status needs its own time and user';
    end if;
  elsif old.intimation_status = 'sent' and new.intimation_status = 'acknowledged' then
    if new.acknowledged_at is null or new.acknowledged_by is null
       or new.sent_at is distinct from old.sent_at
       or new.sent_by is distinct from old.sent_by then
      raise exception 'Acknowledged status needs its own time and user';
    end if;
  else
    raise exception 'Police intimation can only move from pending to sent to acknowledged';
  end if;

  return new;
end;
$$;

drop trigger if exists mlc_cases_guarded on public.mlc_cases;
create trigger mlc_cases_guarded
before update or delete on public.mlc_cases
for each row execute function public.mlc_cases_guard();

-- 5. Open a case: patient and MLC are created together, or not at all.
create or replace function public.open_mlc_case(
  p_request_key text,
  p_case_type text,
  p_condition text,
  p_emergency_consent boolean
)
returns public.mlc_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_year integer := extract(year from v_today)::integer;
  v_no integer;
  v_mlc_no text;
  v_patient_id uuid;
  v_case public.mlc_cases;
begin
  if v_doctor is null then
    raise exception 'You must be signed in to open an MLC';
  end if;
  if coalesce(p_request_key, '') = '' then
    raise exception 'Missing request key';
  end if;

  -- Retrying the same screen returns the case already opened.
  select * into v_case from public.mlc_cases
  where doctor_id = v_doctor and request_key = p_request_key;
  if found then
    return v_case;
  end if;

  insert into public.mlc_counters as c (year, last_no) values (v_year, 1)
  on conflict (year) do update set last_no = c.last_no + 1
  returning c.last_no into v_no;

  v_mlc_no := 'MLC-' || v_year || '-' || lpad(v_no::text, greatest(4, length(v_no::text)), '0');

  insert into public.patients
    (doctor_id, patient_code, name, gender, age, admission_date, bed_no, location, status)
  values
    (v_doctor, v_mlc_no, 'Unknown patient', 'Unknown', 0, v_today, 'ER', 'emergency', 'current')
  returning id into v_patient_id;

  insert into public.mlc_cases
    (mlc_no, patient_id, doctor_id, request_key, case_type, condition, emergency_consent)
  values
    (v_mlc_no, v_patient_id, v_doctor, p_request_key, p_case_type, p_condition,
     coalesce(p_emergency_consent, false))
  returning * into v_case;

  return v_case;
end;
$$;

-- 6. Move the police intimation tracker one step forward.
create or replace function public.advance_mlc_intimation(
  p_case_id uuid,
  p_status text,
  p_police_station text default '',
  p_police_reference text default ''
)
returns public.mlc_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doctor uuid := auth.uid();
  v_case public.mlc_cases;
begin
  if p_status = 'sent' then
    update public.mlc_cases
    set intimation_status = 'sent', sent_at = now(), sent_by = v_doctor
    where id = p_case_id and doctor_id = v_doctor and intimation_status = 'pending'
    returning * into v_case;
  elsif p_status = 'acknowledged' then
    update public.mlc_cases
    set intimation_status = 'acknowledged', acknowledged_at = now(), acknowledged_by = v_doctor,
        police_station = left(trim(coalesce(p_police_station, '')), 120),
        police_reference = left(trim(coalesce(p_police_reference, '')), 120)
    where id = p_case_id and doctor_id = v_doctor and intimation_status = 'sent'
    returning * into v_case;
  else
    raise exception 'Unknown police intimation status';
  end if;

  if v_case.id is null then
    raise exception 'This status was already updated. Please reload the patient folder';
  end if;
  return v_case;
end;
$$;

revoke all on function public.open_mlc_case(text, text, text, boolean) from public, anon;
revoke all on function public.advance_mlc_intimation(uuid, text, text, text) from public, anon;
grant execute on function public.open_mlc_case(text, text, text, boolean) to authenticated;
grant execute on function public.advance_mlc_intimation(uuid, text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
