# Kural Satchi — Core Rules

## Data Privacy & Retention
- Audio and transcripts are temporary: deleted right after the report is generated, or after 24 hours.
- Reports are the only permanent record; never deleted; verified reports are locked.
- Local audio files on the device are deleted right after a successful upload or on discard.
- Never log transcript text or `.env` values.

## Report Integrity
- All report text must be copied verbatim from original transcript segments (never generated or rewritten by an LLM).
- The only exception is the Doctor's note: typed by the doctor, always labelled as such, and covered by the content hash.
- Doctors edit a draft by choosing transcript lines (add, remove, move, short phrase or full sentence); the app sends segment IDs, never report text.
- Only the backend service role can delete recordings or call `increment_template_usage`.

## Caretaker PIN & Report Verification
- The primary caretaker sets a private 4-digit PIN at patient admission (scrypt + server pepper, backend-only table, 5 tries then a 15-minute lockout).
- Flow: generate -> draft (`finalized_at` is null) -> doctor edits -> "Finalise & send to caretaker" -> caretaker verifies (or 'Verify later').
- A finalised report can never be edited, even if the caretaker raises a concern. A database trigger enforces this for the service role too.
- The first edit keeps the generated version in `original_content`.
- Verified reports are locked forever; every verification is logged with the report's content hash.

## Templates & Publishing
- Top templates tab shows the Top 5 by usage plus search/browse.
- The Favourites tab is the workspace: Customise (a private copy, or edit your own draft), My templates, Create new.
- Published templates are locked; nothing is deleted (archive only).
- Reports keep their own copy of the headings. Template text is untrusted input to the LLM.

## App-specific Guidance
- For Expo / React Native rules and commands, see `mobile/AGENTS.md`.
