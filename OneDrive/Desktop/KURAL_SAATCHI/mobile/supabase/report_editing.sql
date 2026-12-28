-- Report editing & finalisation schema and immutability trigger.
-- Safe to run multiple times; does not modify existing rows.

ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS finalized_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS original_content jsonb NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL;

CREATE OR REPLACE FUNCTION public.enforce_report_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Reject verifying a report before it has been finalised.
  IF NEW.status = 'verified' AND NEW.finalized_at IS NULL THEN
    RAISE EXCEPTION 'Finalise the report first.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Once finalised or verified, report content, transcript, and finalized_at are immutable.
  IF OLD.finalized_at IS NOT NULL OR OLD.status = 'verified' THEN
    IF NEW.content IS DISTINCT FROM OLD.content
       OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
       OR NEW.original_content IS DISTINCT FROM OLD.original_content
       OR NEW.transcript IS DISTINCT FROM OLD.transcript
       OR NEW.transcript_sha256 IS DISTINCT FROM OLD.transcript_sha256
       OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at THEN
      RAISE EXCEPTION 'Finalised or verified reports cannot be edited.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_report_immutability ON public.reports;

CREATE TRIGGER trg_enforce_report_immutability
  BEFORE UPDATE ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_report_immutability();
-- Existing guard (trigger reports_guarded): same rules as before, except that
-- content and content_sha256 may change while the report is still a draft.
CREATE OR REPLACE FUNCTION public.reports_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'Reports can never be deleted';
  end if;
  if old.status = 'verified' then
    raise exception 'Verified reports are locked';
  end if;
  if new.status = 'verified' and (new.verified_at is null or new.verified_by is null) then
    raise exception 'A verified report needs verified_at and verified_by';
  end if;
  if new.transcript is distinct from old.transcript
     or new.transcript_sha256 is distinct from old.transcript_sha256
     or new.audio_sha256 is distinct from old.audio_sha256
     or new.template_id is distinct from old.template_id
     or new.patient_id is distinct from old.patient_id then
    raise exception 'Report source data cannot be edited';
  end if;
  if (new.content is distinct from old.content
      or new.content_sha256 is distinct from old.content_sha256)
     and (old.finalized_at is not null or new.finalized_at is not null) then
    raise exception 'Finalised reports cannot be edited';
  end if;
  return new;
end;
$function$;
