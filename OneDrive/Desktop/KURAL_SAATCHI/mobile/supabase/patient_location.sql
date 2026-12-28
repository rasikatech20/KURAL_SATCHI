-- Where an admitted patient currently is. Safe to run multiple times.
-- Existing patients start as 'icu'; new patients must have a location chosen in the app.
-- Location is separate from status: only a discharge moves a patient to 'recovered'.

alter table public.patients
  add column if not exists location text not null default 'icu'
  check (location in ('icu', 'ward', 'recovery_room'));

notify pgrst, 'reload schema';
