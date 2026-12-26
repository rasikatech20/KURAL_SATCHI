"""FastAPI backend for Kural Satchi recording transcription and speaker labeling."""

import hashlib
from typing import Any

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import config
from auth import get_current_doctor_id
from llm import detect_roles
from supabase_client import supabase
from transcribe import build_segments, transcribe_audio

app = FastAPI(title="Kural Satchi Backend", version="0.1.0")

# Open CORS for local development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TranscribeRequest(BaseModel):
    recording_id: str


def _content_type_from_path(storage_path: str) -> str:
    lower = storage_path.lower().split("?", 1)[0]
    if lower.endswith(".webm"):
        return "audio/webm"
    if lower.endswith(".mp4"):
        return "audio/mp4"
    if lower.endswith(".wav"):
        return "audio/wav"
    if lower.endswith(".3gp"):
        return "audio/3gpp"
    return "audio/m4a"


def _sorted_speakers(segments: list[dict[str, Any]]) -> list[int]:
    return sorted({int(seg.get("speaker", 0)) for seg in segments})


def _latest_speaker_assignment(transcript_id: str) -> dict[str, Any] | None:
    res = (
        supabase.table("speaker_assignments")
        .select("id, speaker_map, source, confidence, created_at")
        .eq("transcript_id", transcript_id)
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    return rows[0] if rows else None


def _build_response(
    transcript_row: dict[str, Any],
    assignment: dict[str, Any] | None,
) -> dict[str, Any]:
    segments = transcript_row.get("segments") or []
    speaker_map = (assignment or {}).get("speaker_map") or {"labels": {}, "types": {}}
    return {
        "transcript_id": transcript_row["id"],
        "recording_id": transcript_row["recording_id"],
        "audio_sha256": transcript_row.get("audio_sha256", ""),
        "model": transcript_row.get("model", ""),
        "speakers": _sorted_speakers(segments),
        "segments": segments,
        "speaker_map": speaker_map,
        "speaker_source": (assignment or {}).get("source"),
        "confidence": (assignment or {}).get("confidence", 0.0),
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/transcribe")
async def transcribe_recording(
    body: TranscribeRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> dict[str, Any]:
    # 1. Load the recording and ensure it belongs to this doctor.
    rec_res = (
        supabase.table("recordings")
        .select("id, patient_id, doctor_id, storage_path, duration_seconds")
        .eq("id", body.recording_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    recordings = rec_res.data or []
    if not recordings:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recording not found.",
        )
    recording = recordings[0]

    # 2. If a transcript already exists, return it without calling Deepgram again.
    existing_res = (
        supabase.table("transcripts")
        .select("id, recording_id, doctor_id, provider, model, audio_sha256, segments")
        .eq("recording_id", recording["id"])
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    existing = existing_res.data or []
    if existing:
        transcript_row = existing[0]
        assignment = _latest_speaker_assignment(transcript_row["id"])
        return _build_response(transcript_row, assignment)

    # 3. Download audio from private storage bucket and compute SHA-256.
    try:
        audio_bytes = supabase.storage.from_("recordings").download(recording["storage_path"])
    except Exception as exc:
        print(f"[storage download error] {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not download the recording audio from storage.",
        )
    audio_sha256 = hashlib.sha256(audio_bytes).hexdigest()

    # 4. Transcribe with Deepgram and store the transcript.
    content_type = _content_type_from_path(recording["storage_path"])
    print(f"[debug transcribe] storage_path={recording['storage_path']} | size_bytes={len(audio_bytes)} | content_type_sent={content_type}")
    try:
        dg_json, model_used = await transcribe_audio(audio_bytes, content_type)
        segments = build_segments(dg_json)
    except Exception as exc:
        print(f"[deepgram error] {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Transcription service failed: {exc}",
        )

    insert_res = (
        supabase.table("transcripts")
        .insert(
            {
                "recording_id": recording["id"],
                "doctor_id": doctor_id,
                "provider": "deepgram",
                "model": model_used,
                "audio_sha256": audio_sha256,
                "segments": segments,
            }
        )
        .execute()
    )
    if not insert_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save transcript.",
        )
    transcript_row = insert_res.data[0]

    # 5. Detect speaker roles with Gemini; if Gemini fails, still return transcript.
    assignment: dict[str, Any] | None = None
    try:
        role_result = detect_roles(segments)
        speaker_map = role_result["speaker_map"]
        confidence = role_result["confidence"]
        assign_res = (
            supabase.table("speaker_assignments")
            .insert(
                {
                    "transcript_id": transcript_row["id"],
                    "doctor_id": doctor_id,  # Required explicitly for service role.
                    "speaker_map": speaker_map,
                    "source": "auto",
                    "confidence": confidence,
                }
            )
            .execute()
        )
        if assign_res.data:
            assignment = assign_res.data[0]
        print(f"[debug detect_roles] speaker_map={speaker_map} | confidence={confidence}")
    except Exception as exc:
        print(f"[gemini role detection error] {exc}")
        assignment = None

    return _build_response(transcript_row, assignment)


if config.DEV_MODE:

    @app.post("/dev/transcribe-file")
    async def dev_transcribe_file(file: UploadFile = File(...)) -> dict[str, Any]:
        """Dev-only endpoint: transcribe an uploaded file without saving to Supabase."""
        audio_bytes = await file.read()
        content_type = file.content_type or "audio/m4a"
        print(f"[debug dev-transcribe] filename={file.filename} | content_type={content_type} | size_bytes={len(audio_bytes)}")
        try:
            dg_json, model_used = await transcribe_audio(audio_bytes, content_type)
            segments = build_segments(dg_json)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Transcription service failed: {exc}",
            )

        speaker_map: dict[str, Any] = {"labels": {}, "types": {}}
        confidence = 0.0
        try:
            role_result = detect_roles(segments)
            speaker_map = role_result["speaker_map"]
            confidence = role_result["confidence"]
            print(f"[debug dev detect_roles] speaker_map={speaker_map} | confidence={confidence}")
        except Exception as exc:
            print(f"[dev gemini role detection error] {exc}")

        return {
            "model": model_used,
            "speakers": _sorted_speakers(segments),
            "segments": segments,
            "speaker_map": speaker_map,
            "confidence": confidence,
        }
