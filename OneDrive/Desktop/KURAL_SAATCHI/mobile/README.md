# Kural Satchi

Expo mobile app for doctor account registration and profile access, using Supabase Auth, the `public.doctors` table, and Supabase Storage for profile photos.

## Local setup

1. Install the dependencies with `npm install`.
2. Add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to your local `.env` file (the legacy `EXPO_PUBLIC_SUPABASE_ANON_KEY` is also supported). Do not commit this file. These public client keys are intended for app use; protect data with Row Level Security. Never put a service-role or secret key in the app.
3. In Supabase Authentication URL Configuration, add the app callback redirect `mobile://auth/callback` to the allowed redirect URLs. For Expo Go, callback URL behavior depends on the active Expo Go development URL; use a development build with the configured `mobile` scheme for reliable email-confirmation testing.
4. Start the app with `npx expo start` and open it in Expo Go or a development build.

## Supabase data setup

Signup sends `full_name`, `hospital`, and `specialization` in the user's auth metadata. Configure a database trigger to create a `public.doctors` row on user signup, with `doctors.id` set to the new `auth.users.id` and the three profile fields copied from `raw_user_meta_data`. The app also restores this doctor row from signup metadata if the trigger is slightly delayed.

After signup, the doctor dashboard shows name, hospital, specialization, and profile photo. Doctors can open the Edit Profile screen to update all three signup details and replace the profile photo.

## Phase 2 patient workflow

Patient records are stored in the Supabase `public.patients` table and scoped to the signed-in doctor through `doctor_id` and RLS policies. The app provides current-patient and recovered-patient lists, patient folders, a new-patient intake form, a four-digit caretaker PIN setup, and discharge status. Run `supabase/patients.sql` in the Supabase SQL Editor before using the patient workflow. Recording and report persistence require separate implementation in a later phase.

Enable RLS on `public.doctors` and allow authenticated users to select and update only their own row (with policy conditions equivalent to `auth.uid() = id`). The app reads and updates `full_name`, `hospital`, `specialization`, and `avatar_url` for the currently authenticated user. Add the avatar column if needed:

```sql
alter table public.doctors
add column if not exists avatar_url text;

drop policy if exists "Doctors can read their own profile" on public.doctors;
create policy "Doctors can read their own profile"
on public.doctors for select to authenticated
using (auth.uid() = id);

drop policy if exists "Doctors can update their own profile" on public.doctors;
create policy "Doctors can update their own profile"
on public.doctors for update to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);
```

Create a **public** Supabase Storage bucket named `avatars` in Supabase Dashboard → Storage. Public means anyone with an avatar URL can view that image; only signed-in users should be allowed to upload into their own user-ID folder.

Configure these Storage policies exactly for the app's `<auth-user-id>/profile-<timestamp>.<extension>` upload path:

```sql
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "Users can upload their own avatar" on storage.objects;
create policy "Users can upload their own avatar"
 on storage.objects for insert to authenticated
 with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
 );

drop policy if exists "Users can read avatars" on storage.objects;
create policy "Users can read avatars"
 on storage.objects for select to public
 using (bucket_id = 'avatars');
```

The app stores each image at `<auth-user-id>/profile-<timestamp>.<extension>` in `avatars` and saves its public URL in `doctors.avatar_url`. Timestamped names avoid clients displaying a cached older photo after a replacement.

If email confirmation is enabled in Supabase, the user must open the confirmation link on a device with the app installed and allowed redirects configured. The app handles the callback and then routes the authenticated user to the Dashboard tab. Without email confirmation, signup can create a session immediately and opens the same tab screen. The authenticated tab bar also includes Top Templates and Favourites placeholders. Doctors can review the details collected during signup and upload or change only their profile photo from the dashboard.

## Required Supabase SQL

Run this in Supabase Dashboard → SQL Editor:

```sql
create or replace function public.handle_new_doctor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.doctors (
    id,
    full_name,
    hospital,
    specialization
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'hospital', ''),
    coalesce(new.raw_user_meta_data ->> 'specialization', '')
  )
  on conflict (id) do update
  set
    full_name = excluded.full_name,
    hospital = excluded.hospital,
    specialization = excluded.specialization;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_doctor();

alter table public.doctors enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update on table public.doctors to authenticated;

alter table public.doctors
add column if not exists avatar_url text;

drop policy if exists "Doctors can insert their own profile" on public.doctors;
create policy "Doctors can insert their own profile"
on public.doctors for insert to authenticated
with check (auth.uid() = id);

drop policy if exists "Doctors can read their own profile" on public.doctors;
create policy "Doctors can read their own profile"
on public.doctors for select to authenticated
using (auth.uid() = id);

drop policy if exists "Doctors can update their own profile" on public.doctors;
create policy "Doctors can update their own profile"
on public.doctors for update to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

insert into public.doctors (id, full_name, hospital, specialization, avatar_url)
select
  u.id,
  coalesce(u.raw_user_meta_data ->> 'full_name', ''),
  coalesce(u.raw_user_meta_data ->> 'hospital', ''),
  coalesce(u.raw_user_meta_data ->> 'specialization', ''),
  null
from auth.users u
on conflict (id) do update
set
  full_name = excluded.full_name,
  hospital = excluded.hospital,
  specialization = excluded.specialization;
```

After running the SQL, create or update existing users as follows:

- New signups create their doctor row automatically through the trigger.
- The SQL backfill creates or updates doctor rows for existing Supabase users.

## Current Editable Profile and Patient Workflow

### Editable Profile

- The profile screen shows the doctor's current avatar, name, hospital, and specialization.
- Tapping the avatar or the "Change Avatar" button opens the image picker to upload a new profile photo.
- The name, hospital, and specialization fields are editable text inputs.
- Changes are saved with the "Save" button, which updates the doctor's info in the Supabase `public.doctors` table.
- The avatar is uploaded to the Supabase Storage `avatars` bucket and the public URL is saved in the `avatar_url` column.

### Patient Workflow

- Patient data is displayed in two tabs: Current Patients and Recovered Patients.
- The Current Patients tab shows a list of patients currently under the doctor's care, with basic info and discharge status.
- The Recovered Patients tab shows a list of patients that have been discharged, with an option to add them back as current patients.
- Tapping on a patient opens their folder, showing detailed information and history.
- Doctors can add a new patient using the "Add Patient" button, which opens a form to enter patient details and set a caretaker PIN.
- The caretaker PIN is a four-digit code used to identify and manage patient caretakers.
- Doctors can discharge a patient from their folder, which moves the patient to the Recovered Patients tab and updates their status.

### Notes

- The patient workflow features are not yet implemented; this section describes the intended functionality for Phase 2.
- The editable profile features require the profile screen, image picker, and Supabase Storage integration to be functional.
- Ensure that all new features are properly tested and validated before deployment.

## Update Checklist

- [ ] Verify all links are working
- [ ] Check for any broken images
- [ ] Test the app on both iOS and Android devices
- [ ] Ensure that the profile photo upload is functioning correctly
- [ ] Confirm that the email confirmation process works
- [ ] Validate that the doctor dashboard displays all necessary information
- [ ] Ensure that the Edit Profile screen allows for updates to all fields
- [ ] Test the patient workflow, including adding and discharging patients
- [ ] Verify that the app handles network errors gracefully
- [ ] Check that the app is performant and does not have any major lag issues
- [ ] Ensure that the app is secure and does not expose any sensitive data
- [ ] Confirm that the app complies with all relevant regulations and guidelines
