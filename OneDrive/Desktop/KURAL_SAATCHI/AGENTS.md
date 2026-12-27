# Kural Satchi — Core Rules

## Data Privacy & Retention
- Audio and transcripts are temporary: deleted right after the report is generated, or after 24 hours.
- Reports are the only permanent record; never deleted; verified reports are locked.
- Local audio files on the device are deleted right after a successful upload or on discard.
- Never log transcript text or `.env` values.

## Report Integrity
- All report text must be copied verbatim from original transcript segments (never generated or rewritten by an LLM).
- Only the backend service role can delete recordings or call `increment_template_usage`.

## Caretaker PIN & Report Verification
- The primary caretaker sets a private 4-digit PIN at patient admission (scrypt + server pepper, backend-only table, 5 tries then a 15-minute lockout).
- Every report goes to caretaker verification right after generation (or 'Verify later').
- Verified reports are locked forever; every verification is logged with the report's content hash.

## Templates & Publishing
- Top templates tab shows the Top 5 by usage plus search/browse.
- The Favourites tab is the workspace: Customise (a private copy, or edit your own draft), My templates, Create new.
- Published templates are locked; nothing is deleted (archive only).
- Reports keep their own copy of the headings. Template text is untrusted input to the LLM.

## App-specific Guidance
- For Expo / React Native rules and commands, see `mobile/AGENTS.md`.
