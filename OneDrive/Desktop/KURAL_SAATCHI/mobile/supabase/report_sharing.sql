-- Send verified reports to another doctor (read-only).
-- Run in the Supabase SQL Editor. Safe to run multiple times.
-- Existing policies on public.reports are not changed: a recipient never reads that
-- table directly, because each row also holds the full conversation. They read only the
-- report document through get_shared_report().

begin;

-- 1. Usernames: unique, lower-case, and permanent once set.
alter table public.doctors add column if not exists username text;

alter table public.doctors drop constraint if exists doctors_username_format;
alter table public.doctors add constraint doctors_username_format
  check (username ~ '^[a-z0-9_.]{3,30}$');

create unique index if not exists doctors_username_key on public.doctors (lower(username));

create or replace function public.doctors_username_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.username := lower(trim(new.username));
  if tg_op = 'UPDATE' and old.username is not null
     and new.username is distinct from old.username then
    raise exception 'A username cannot be changed once it is set';
  end if;
  return new;
end;
$$;

drop trigger if exists doctors_username_guarded on public.doctors;
create trigger doctors_username_guarded
before insert or update on public.doctors
for each row execute function public.doctors_username_guard();

-- 2. Tables.
create table if not exists public.report_shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.doctors(id),
  recipient_id uuid not null references public.doctors(id),
  request_key text not null,
  reason text not null check (length(trim(reason)) between 3 and 300),
  consent_confirmed boolean not null check (consent_confirmed),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (sender_id, request_key),
  check (sender_id <> recipient_id)
);

create table if not exists public.report_share_items (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.report_shares(id),
  report_id uuid not null references public.reports(id),
  unique (share_id, report_id)
);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null,
  share_id uuid,
  report_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists report_shares_recipient_idx
  on public.report_shares (recipient_id, status);

-- 3. Access. Doctors can only read; every write goes through the functions below.
alter table public.report_shares enable row level security;
alter table public.report_share_items enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.report_shares from public, anon, authenticated;
revoke all on public.report_share_items from public, anon, authenticated;
revoke all on public.audit_log from public, anon, authenticated;
grant select on public.report_shares to authenticated;
grant select on public.report_share_items to authenticated;

drop policy if exists "Sender and recipient can read a share" on public.report_shares;
create policy "Sender and recipient can read a share"
on public.report_shares for select
to authenticated
using (sender_id = auth.uid() or recipient_id = auth.uid());

-- The recipient cannot see which reports are included until they accept.
drop policy if exists "Sender or accepted recipient can read share items" on public.report_share_items;
create policy "Sender or accepted recipient can read share items"
on public.report_share_items for select
to authenticated
using (
  exists (
    select 1 from public.report_shares s
    where s.id = share_id
      and (s.sender_id = auth.uid()
           or (s.recipient_id = auth.uid() and s.status = 'accepted'))
  )
);

-- 4. Guards that apply to everyone, including the backend service role.
create or replace function public.report_shares_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Share requests can never be deleted';
  end if;
  if (new.id, new.sender_id, new.recipient_id, new.request_key, new.reason,
      new.consent_confirmed, new.created_at)
     is distinct from
     (old.id, old.sender_id, old.recipient_id, old.request_key, old.reason,
      old.consent_confirmed, old.created_at) then
    raise exception 'Share request details cannot be changed';
  end if;
  if old.status <> 'pending' or new.status = 'pending' then
    raise exception 'This share request has already been answered or cancelled';
  end if;
  return new;
end;
$$;

drop trigger if exists report_shares_guarded on public.report_shares;
create trigger report_shares_guarded
before update or delete on public.report_shares
for each row execute function public.report_shares_guard();

create or replace function public.append_only_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Rows in % cannot be changed or deleted', tg_table_name;
end;
$$;

drop trigger if exists report_share_items_guarded on public.report_share_items;
create trigger report_share_items_guarded
before update or delete on public.report_share_items
for each row execute function public.append_only_guard();

drop trigger if exists audit_log_guarded on public.audit_log;
create trigger audit_log_guarded
before update or delete on public.audit_log
for each row execute function public.append_only_guard();

-- 5. Exact username lookup. Returns only these four fields.
create or replace function public.find_doctor_by_username(p_username text)
returns table (id uuid, full_name text, specialization text, hospital text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.full_name, d.specialization, d.hospital
  from public.doctors d
  where auth.uid() is not null
    and lower(d.username) = lower(trim(p_username));
$$;

-- 6. Create a request with all its reports, or nothing at all.
create or replace function public.create_report_share(
  p_request_key text,
  p_recipient_id uuid,
  p_report_ids uuid[],
  p_reason text,
  p_consent boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_share_id uuid;
  v_ids uuid[];
  v_allowed integer;
  v_patients integer;
begin
  if v_me is null then
    raise exception 'You must be signed in to send reports';
  end if;
  if coalesce(p_request_key, '') = '' then
    raise exception 'Missing request key';
  end if;

  -- Retrying the same screen returns the request already created.
  select s.id into v_share_id from public.report_shares s
  where s.sender_id = v_me and s.request_key = p_request_key;
  if found then
    return v_share_id;
  end if;

  if p_recipient_id = v_me then
    raise exception 'You cannot send reports to yourself';
  end if;
  if not exists (
    select 1 from public.doctors d where d.id = p_recipient_id and d.username is not null
  ) then
    raise exception 'No doctor found';
  end if;
  if p_consent is not true then
    raise exception 'Confirm the clinical reason and consent first';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Enter a reason for sharing';
  end if;

  select array_agg(distinct x) into v_ids from unnest(p_report_ids) as x;
  if coalesce(cardinality(v_ids), 0) not between 1 and 50 then
    raise exception 'Select between 1 and 50 reports';
  end if;

  select count(*), count(distinct r.patient_id) into v_allowed, v_patients
  from public.reports r
  where r.id = any (v_ids) and r.doctor_id = v_me and r.status = 'verified';
  if v_allowed <> cardinality(v_ids) then
    raise exception 'You can only send your own verified reports';
  end if;
  if v_patients <> 1 then
    raise exception 'Send reports for one patient at a time';
  end if;

  insert into public.report_shares
    (sender_id, recipient_id, request_key, reason, consent_confirmed)
  values (v_me, p_recipient_id, p_request_key, trim(p_reason), true)
  returning id into v_share_id;

  insert into public.report_share_items (share_id, report_id)
  select v_share_id, x from unnest(v_ids) as x;

  insert into public.audit_log (actor_id, action, share_id)
  values (v_me, 'share_created', v_share_id);

  return v_share_id;
end;
$$;

-- 7. Recipient accepts or declines a pending request.
create or replace function public.respond_to_report_share(p_share_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_status text;
begin
  if p_accept is null then
    raise exception 'Choose accept or decline';
  end if;
  v_status := case when p_accept then 'accepted' else 'declined' end;

  update public.report_shares
  set status = v_status, responded_at = now()
  where id = p_share_id and recipient_id = v_me and status = 'pending';
  if not found then
    raise exception 'This request is no longer pending';
  end if;

  insert into public.audit_log (actor_id, action, share_id)
  values (v_me, 'share_' || v_status, p_share_id);
end;
$$;

-- 8. Sender cancels a pending request.
create or replace function public.cancel_report_share(p_share_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  update public.report_shares
  set status = 'cancelled', responded_at = now()
  where id = p_share_id and sender_id = v_me and status = 'pending';
  if not found then
    raise exception 'This request is no longer pending';
  end if;

  insert into public.audit_log (actor_id, action, share_id)
  values (v_me, 'share_cancelled', p_share_id);
end;
$$;

-- 9. Received and sent requests, with the other doctor's name and the report count.
create or replace function public.list_report_shares()
returns table (
  id uuid,
  is_sender boolean,
  other_name text,
  other_specialization text,
  other_hospital text,
  reason text,
  status text,
  report_count integer,
  created_at timestamptz,
  responded_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.sender_id = auth.uid(), d.full_name, d.specialization, d.hospital,
         s.reason, s.status,
         (select count(*)::integer from public.report_share_items i where i.share_id = s.id),
         s.created_at, s.responded_at
  from public.report_shares s
  join public.doctors d
    on d.id = case when s.sender_id = auth.uid() then s.recipient_id else s.sender_id end
  where s.sender_id = auth.uid() or s.recipient_id = auth.uid()
  order by s.created_at desc;
$$;

-- 10. Titles of the reports in a request: the sender always, the recipient after accepting.
create or replace function public.list_share_items(p_share_id uuid)
returns table (
  report_id uuid,
  report_no integer,
  template_name text,
  patient_name text,
  patient_code text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.report_no::integer, r.content -> 'template' ->> 'name', p.name, p.patient_code
  from public.report_shares s
  join public.report_share_items i on i.share_id = s.id
  join public.reports r on r.id = i.report_id
  join public.patients p on p.id = r.patient_id
  where s.id = p_share_id
    and (s.sender_id = auth.uid()
         or (s.recipient_id = auth.uid() and s.status = 'accepted'))
  order by r.report_no;
$$;

-- 11. Open one shared report. Every opening is written to the audit log.
-- The full conversation, original version and audio details are never returned.
create or replace function public.get_shared_report(p_share_id uuid, p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_result jsonb;
begin
  select jsonb_build_object(
           'report_no', r.report_no,
           'content', r.content,
           'created_at', r.created_at,
           'verified_at', r.verified_at,
           'patient_name', p.name,
           'patient_code', p.patient_code,
           'sender_name', d.full_name,
           'shared_at', s.created_at)
  into v_result
  from public.report_shares s
  join public.report_share_items i on i.share_id = s.id and i.report_id = p_report_id
  join public.reports r on r.id = i.report_id
  join public.patients p on p.id = r.patient_id
  join public.doctors d on d.id = s.sender_id
  where s.id = p_share_id and s.recipient_id = v_me and s.status = 'accepted';

  if v_result is null then
    raise exception 'This report is not available to you';
  end if;

  insert into public.audit_log (actor_id, action, share_id, report_id)
  values (v_me, 'shared_report_opened', p_share_id, p_report_id);
  return v_result;
end;
$$;

revoke all on function public.find_doctor_by_username(text) from public, anon;
revoke all on function public.create_report_share(text, uuid, uuid[], text, boolean) from public, anon;
revoke all on function public.respond_to_report_share(uuid, boolean) from public, anon;
revoke all on function public.cancel_report_share(uuid) from public, anon;
revoke all on function public.list_report_shares() from public, anon;
revoke all on function public.list_share_items(uuid) from public, anon;
revoke all on function public.get_shared_report(uuid, uuid) from public, anon;
grant execute on function public.find_doctor_by_username(text) to authenticated;
grant execute on function public.create_report_share(text, uuid, uuid[], text, boolean) to authenticated;
grant execute on function public.respond_to_report_share(uuid, boolean) to authenticated;
grant execute on function public.cancel_report_share(uuid) to authenticated;
grant execute on function public.list_report_shares() to authenticated;
grant execute on function public.list_share_items(uuid) to authenticated;
grant execute on function public.get_shared_report(uuid, uuid) to authenticated;

-- 12. Live updates. Realtime applies the select policy above to each doctor.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'report_shares'
  ) then
    alter publication supabase_realtime add table public.report_shares;
  end if;
end;
$$;

commit;

notify pgrst, 'reload schema';
