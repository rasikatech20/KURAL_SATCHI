-- Patient records for Kural Satchi
-- Run this in Supabase Dashboard > SQL Editor.

create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references auth.users(id) on delete cascade,
  patient_code text not null,
  name text not null,
  gender text not null check (gender in ('Male', 'Female', 'Other')),
  age integer not null default 0,
  height_cm numeric not null default 0,
  weight_kg numeric not null default 0,
  phone text not null default '',
  caretaker_name text not null default '',
  caretaker_relation text not null default '',
  current_problem text not null default '',
  history text not null default '',
  admission_date date not null,
  bed_no text not null default '',
  status text not null default 'current' check (status in ('current', 'recovered')),
  caretaker_pin_set boolean not null default false,
  discharge_date date,
  discharge_status text not null default '',
  reports jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (doctor_id, patient_code)
);

alter table public.patients enable row level security;

-- SQL privileges are required in addition to the row-level security policies below.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.patients to authenticated;
revoke all on public.patients from anon;

create or replace function public.set_patients_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_patients_updated_at on public.patients;
create trigger set_patients_updated_at
before update on public.patients
for each row execute function public.set_patients_updated_at();

drop policy if exists "Doctors can read their patients" on public.patients;
create policy "Doctors can read their patients"
on public.patients for select
to authenticated
using (doctor_id = auth.uid());

drop policy if exists "Doctors can insert their patients" on public.patients;
create policy "Doctors can insert their patients"
on public.patients for insert
to authenticated
with check (doctor_id = auth.uid());

drop policy if exists "Doctors can update their patients" on public.patients;
create policy "Doctors can update their patients"
on public.patients for update
to authenticated
using (doctor_id = auth.uid())
with check (doctor_id = auth.uid());

drop policy if exists "Doctors can delete their patients" on public.patients;
create policy "Doctors can delete their patients"
on public.patients for delete
to authenticated
using (doctor_id = auth.uid());
