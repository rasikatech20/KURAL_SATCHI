# Kural Satchi — Core Rules

## Data Privacy & Retention
- Audio and transcripts are temporary: deleted right after the report is generated, or after 24 hours.
- Reports are the only permanent record; never deleted; verified reports are locked.
- Local audio files on the device are deleted right after a successful upload or on discard.
- Never log transcript text or `.env` values.

## Report Integrity
- All report text must be copied verbatim from original transcript segments (never generated or rewritten by an LLM).
- Only the backend service role can delete recordings or call `increment_template_usage`.

## App-specific Guidance
- For Expo / React Native rules and commands, see `mobile/AGENTS.md`.
