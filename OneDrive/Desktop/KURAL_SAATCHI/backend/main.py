"""FastAPI backend for Kural Satchi recording transcription, speaker labeling, and reports."""

import asyncio
import hashlib
import json
import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import config
from auth import get_current_doctor_id
from llm import detect_and_assign_roles, map_segments, rank_templates
from pins import check_pin, hash_pin, validate_new_pin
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


class SuggestTemplateRequest(BaseModel):
    recording_id: str


class GenerateReportRequest(BaseModel):
    recording_id: str
    template_id: str


class SetPinRequest(BaseModel):
    pin: str
    pin_confirm: str
    reset: bool = False


class VerifyReportRequest(BaseModel):
    caretaker_id: str
    pin: str
    action: Literal["verified", "disputed"]
    comment: str | None = None


class ReportPointSelection(BaseModel):
    segment_id: str
    full: bool = False


class ReportSectionEdit(BaseModel):
    index: int
    points: list[ReportPointSelection]


class ReportAnswerEdit(BaseModel):
    query_index: int
    points: list[ReportPointSelection]


class UpdateReportContentRequest(BaseModel):
    expected_sha256: str
    sections: list[ReportSectionEdit]
    answers: list[ReportAnswerEdit]
    doctor_note: str | None = None


class FinalizeReportRequest(BaseModel):
    expected_sha256: str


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


NEGATION_WORDS = {
    "not",
    "no",
    "never",
    "without",
    "don't",
    "can't",
    "won't",
    "isn't",
    "doesn't",
    "didn't",
    "wasn't",
    "aren't",
    "cannot",
    "nothing",
    "none",
}


def _normalize_word(word: str) -> str:
    """Lowercase, convert curly apostrophes to straight, and strip punctuation."""
    normalized = word.replace("\u2019", "'").replace("\u2018", "'").lower()
    return re.sub(r"^[^\w']+|[^\w']+$", "", normalized)


def verify_keyword_phrase(
    segment_text: str,
    phrase: str,
    segment_id: str,
) -> dict[str, Any]:
    """Verify an LLM keyword phrase against the original segment text.

    Rebuilds displayed text strictly from original segment tokens in order.
    Falls back to the full segment text if any phrase word cannot be matched in order.
    Ensures nearby negations (inside the span or right before the first match) are kept.
    """
    tokens = segment_text.split()
    if not tokens:
        return {
            "text": "",
            "segment_id": segment_id,
            "word_indices": [],
            "full_text": segment_text,
        }

    norm_tokens = [_normalize_word(tok) for tok in tokens]
    phrase_words = [_normalize_word(w) for w in (phrase or "").split()]
    phrase_words = [w for w in phrase_words if w]

    def full_fallback() -> dict[str, Any]:
        return {
            "text": segment_text,
            "segment_id": segment_id,
            "word_indices": list(range(len(tokens))),
            "full_text": segment_text,
        }

    if not phrase_words:
        return full_fallback()

    matched_indices: list[int] = []
    search_start = 0
    for pw in phrase_words:
        found_idx: int | None = None
        for idx in range(search_start, len(norm_tokens)):
            if norm_tokens[idx] == pw:
                found_idx = idx
                break
        if found_idx is None:
            return full_fallback()
        matched_indices.append(found_idx)
        search_start = found_idx + 1

    # Negation guard: include any negation inside [first, last] or right before first.
    first_idx = matched_indices[0]
    last_idx = matched_indices[-1]
    index_set = set(matched_indices)
    if first_idx > 0 and norm_tokens[first_idx - 1] in NEGATION_WORDS:
        index_set.add(first_idx - 1)
    for idx in range(first_idx, last_idx + 1):
        if norm_tokens[idx] in NEGATION_WORDS:
            index_set.add(idx)

    final_indices = sorted(index_set)
    parts: list[str] = []
    for pos, idx in enumerate(final_indices):
        if pos > 0:
            prev_idx = final_indices[pos - 1]
            parts.append(" " if idx == prev_idx + 1 else " \u2026 ")
        parts.append(tokens[idx])

    return {
        "text": "".join(parts),
        "segment_id": segment_id,
        "word_indices": final_indices,
        "full_text": segment_text,
    }


def _resolve_line_role_and_label(
    seg: dict[str, Any],
    speaker_map: dict[str, Any],
) -> tuple[str, str]:
    """Resolve role and label for a single transcript segment.

    Segment-level overrides (segment_roles / segment_labels) take precedence over
    speaker-level maps (types / labels).
    """
    seg_id = str(seg.get("id", ""))
    spk_key = str(seg.get("speaker", 0))

    seg_roles = speaker_map.get("segment_roles") or {}
    types_map = speaker_map.get("types") or {}
    role = seg_roles.get(seg_id) or types_map.get(spk_key) or "other"
    if role not in ("doctor", "caretaker", "other"):
        role = "other"

    seg_labels = speaker_map.get("segment_labels") or {}
    labels_map = speaker_map.get("labels") or {}
    default_label = (
        "Doctor" if role == "doctor" else "Caretaker" if role == "caretaker" else "Other"
    )
    label = seg_labels.get(seg_id) or labels_map.get(spk_key) or default_label
    return role, label


def _build_transcript_lines(
    segments: list[dict[str, Any]],
    speaker_map: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build ordered lines excluding 'other' voices."""
    lines: list[dict[str, Any]] = []
    for index, seg in enumerate(segments):
        role, label = _resolve_line_role_and_label(seg, speaker_map)
        if role == "other":
            continue
        lines.append(
            {
                "id": str(seg.get("id", "")),
                "order": index,
                "role": role,
                "label": label,
                "text": str(seg.get("text", "")),
            }
        )
    return lines


def _purge_recording(recording_id: str, storage_path: str | None) -> bool:
    """Delete audio file first, then the recordings row (cascades to transcript & assignments).

    Never raises; logs IDs only on failure.
    """
    ok = True
    if storage_path:
        try:
            supabase.storage.from_("recordings").remove([storage_path])
        except Exception:
            ok = False
            print(f"[purge error] storage delete failed for recording_id={recording_id}")

    try:
        supabase.table("recordings").delete().eq("id", recording_id).execute()
    except Exception:
        ok = False
        print(f"[purge error] row delete failed for recording_id={recording_id}")

    return ok


def _cleanup_stale_recordings() -> None:
    """Delete recordings older than 24 hours that have no report. Logs counts only."""
    try:
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        stale_res = (
            supabase.table("recordings")
            .select("id, storage_path")
            .lt("created_at", cutoff)
            .limit(20)
            .execute()
        )
        stale_rows = stale_res.data or []
        if not stale_rows:
            return

        stale_ids = [str(row["id"]) for row in stale_rows]
        reports_res = (
            supabase.table("reports")
            .select("recording_id")
            .in_("recording_id", stale_ids)
            .execute()
        )
        reported_ids = {str(r["recording_id"]) for r in (reports_res.data or [])}

        deleted_count = 0
        failed_count = 0
        for row in stale_rows:
            rec_id = str(row["id"])
            if rec_id in reported_ids:
                continue
            if _purge_recording(rec_id, row.get("storage_path")):
                deleted_count += 1
            else:
                failed_count += 1

        if deleted_count or failed_count:
            print(f"[stale cleanup] deleted={deleted_count} failed={failed_count}")
    except Exception:
        print("[stale cleanup] skipped due to error")


def _load_own_recording(recording_id: str, doctor_id: str) -> dict[str, Any]:
    rec_res = (
        supabase.table("recordings")
        .select("id, patient_id, doctor_id, storage_path, duration_seconds, created_at")
        .eq("id", recording_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rows = rec_res.data or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recording not found.",
        )
    return rows[0]


def _load_transcript_for_recording(recording_id: str, doctor_id: str) -> dict[str, Any]:
    tx_res = (
        supabase.table("transcripts")
        .select("id, recording_id, doctor_id, provider, model, audio_sha256, segments")
        .eq("recording_id", recording_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rows = tx_res.data or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcript not found for this recording.",
        )
    return rows[0]


def _load_doctor_favourite_templates(doctor_id: str) -> list[dict[str, Any]]:
    fav_res = (
        supabase.table("favourites")
        .select("template_id, templates(id, name, description, fields, is_builtin, usage_count)")
        .eq("doctor_id", doctor_id)
        .execute()
    )
    templates: list[dict[str, Any]] = []
    for row in fav_res.data or []:
        tpl = row.get("templates")
        if isinstance(tpl, list):
            tpl = tpl[0] if tpl else None
        if isinstance(tpl, dict) and tpl.get("id"):
            templates.append(tpl)
    return templates


def _log_role_summary(
    segments: list[dict[str, Any]],
    speaker_map: dict[str, Any],
    confidence: float,
) -> None:
    voices = len(_sorted_speakers(segments))
    mode = speaker_map.get("mode") or ("content" if speaker_map.get("segment_roles") else "voice")
    counts = {"doctor": 0, "caretaker": 0, "other": 0}
    for seg in segments:
        role, _ = _resolve_line_role_and_label(seg, speaker_map)
        counts[role] = counts.get(role, 0) + 1
    print(
        f"[debug roles] voices={voices} | mode={mode} | "
        f"doctor={counts['doctor']} caretaker={counts['caretaker']} other={counts['other']} | "
        f"confidence={confidence:.2f}"
    )


def _compute_content_sha256(content: dict[str, Any]) -> str:
    canonical_json = json.dumps(content, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()


def _join_exact_text(
    ids: list[str],
    line_by_id: dict[str, dict[str, Any]],
    raw_text_by_id: dict[str, str],
) -> str:
    pieces: list[str] = []
    for sid in ids:
        piece = line_by_id[sid]["text"]
        assert piece == raw_text_by_id[sid], "Segment text mismatch"
        pieces.append(piece)
    return " ".join(pieces)


def _unique_speakers_for_ids(
    ids: list[str],
    line_by_id: dict[str, dict[str, Any]],
) -> list[str]:
    labels: list[str] = []
    for sid in ids:
        lbl = line_by_id[sid]["label"]
        if lbl not in labels:
            labels.append(lbl)
    return labels


def _build_section_entry(
    heading: str,
    hint: str,
    verified_points: list[dict[str, Any]],
    line_by_id: dict[str, dict[str, Any]],
    raw_text_by_id: dict[str, str],
) -> dict[str, Any]:
    verified_points.sort(key=lambda p: line_by_id[p["segment_id"]]["order"])
    cleaned_ids = [p["segment_id"] for p in verified_points]
    return {
        "heading": heading,
        "hint": hint,
        "segment_ids": cleaned_ids,
        "points": verified_points,
        "text": _join_exact_text(cleaned_ids, line_by_id, raw_text_by_id),
        "speakers": _unique_speakers_for_ids(cleaned_ids, line_by_id),
        "discussed": len(cleaned_ids) > 0,
    }


def _build_query_entry(
    q_ids: list[str],
    answer_points: list[dict[str, Any]],
    line_by_id: dict[str, dict[str, Any]],
    raw_text_by_id: dict[str, str],
) -> dict[str, Any]:
    answer_points.sort(key=lambda p: line_by_id[p["segment_id"]]["order"])
    a_ids = [p["segment_id"] for p in answer_points]
    return {
        "question": _join_exact_text(q_ids, line_by_id, raw_text_by_id),
        "q_ids": q_ids,
        "asked_by": _unique_speakers_for_ids(q_ids, line_by_id),
        "answer": _join_exact_text(a_ids, line_by_id, raw_text_by_id),
        "answer_points": answer_points,
        "a_ids": a_ids,
        "answered_by": _unique_speakers_for_ids(a_ids, line_by_id),
        "unanswered": len(a_ids) == 0,
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/transcribe")
async def transcribe_recording(
    body: TranscribeRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> dict[str, Any]:
    await asyncio.to_thread(_cleanup_stale_recordings)

    # 1. Load the recording and ensure it belongs to this doctor.
    recording = _load_own_recording(body.recording_id, doctor_id)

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
        segments_existing = transcript_row.get("segments") or []
        existing_map = (assignment or {}).get("speaker_map") or {}
        if (
            assignment is not None
            and assignment.get("source") == "auto"
            and len(_sorted_speakers(segments_existing)) <= 1
            and not existing_map.get("segment_roles")
        ):
            try:
                role_result = detect_and_assign_roles(segments_existing)
                speaker_map = role_result["speaker_map"]
                confidence = role_result["confidence"]
                assign_res = (
                    supabase.table("speaker_assignments")
                    .insert(
                        {
                            "transcript_id": transcript_row["id"],
                            "doctor_id": doctor_id,
                            "speaker_map": speaker_map,
                            "source": "auto",
                            "confidence": confidence,
                        }
                    )
                    .execute()
                )
                if assign_res.data:
                    assignment = assign_res.data[0]
                _log_role_summary(segments_existing, speaker_map, confidence)
            except Exception as exc:
                print(f"[gemini role detection error] {type(exc).__name__}")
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
        role_result = detect_and_assign_roles(segments)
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
        _log_role_summary(segments, speaker_map, confidence)
    except Exception as exc:
        print(f"[gemini role detection error] {type(exc).__name__}")
        assignment = None

    return _build_response(transcript_row, assignment)


@app.post("/suggest-template")
def suggest_template(
    body: SuggestTemplateRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> list[dict[str, Any]]:
    _cleanup_stale_recordings()

    recording = _load_own_recording(body.recording_id, doctor_id)
    transcript = _load_transcript_for_recording(recording["id"], doctor_id)
    assignment = _latest_speaker_assignment(transcript["id"])
    speaker_map = (assignment or {}).get("speaker_map") or {"labels": {}, "types": {}}

    favourites = _load_doctor_favourite_templates(doctor_id)
    if not favourites:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Add at least one favourite template",
        )

    segments = transcript.get("segments") or []
    lines = _build_transcript_lines(segments, speaker_map)
    if not lines:
        return [
            {
                "template_id": str(t["id"]),
                "name": str(t.get("name", "")),
                "description": str(t.get("description") or ""),
                "confidence": 0.0,
            }
            for t in favourites[:3]
        ]

    try:
        ranked = rank_templates(lines, favourites)
    except Exception:
        print(f"[suggest-template error] recording_id={recording['id']}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not suggest templates right now. Please try again.",
        )

    by_id = {str(t["id"]): t for t in favourites}
    suggestions: list[dict[str, Any]] = []
    for item in ranked:
        tpl = by_id.get(item["template_id"])
        if not tpl:
            continue
        suggestions.append(
            {
                "template_id": str(tpl["id"]),
                "name": str(tpl.get("name", "")),
                "description": str(tpl.get("description") or ""),
                "confidence": item["confidence"],
            }
        )

    # Guarantee at least the first favourite if the model returned nothing valid.
    if not suggestions:
        first = favourites[0]
        suggestions.append(
            {
                "template_id": str(first["id"]),
                "name": str(first.get("name", "")),
                "description": str(first.get("description") or ""),
                "confidence": 0.0,
            }
        )

    return suggestions


@app.post("/generate-report")
def generate_report(
    body: GenerateReportRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> dict[str, Any]:
    _cleanup_stale_recordings()

    # 1. Idempotency: return existing report if already generated for this recording_id.
    existing_res = (
        supabase.table("reports")
        .select("*")
        .eq("recording_id", body.recording_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    if existing_res.data:
        return existing_res.data[0]

    # 2. Load recording, transcript, speaker map.
    recording = _load_own_recording(body.recording_id, doctor_id)
    transcript = _load_transcript_for_recording(recording["id"], doctor_id)
    assignment = _latest_speaker_assignment(transcript["id"])
    if not assignment or not assignment.get("speaker_map"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please check the speaker labels first.",
        )
    speaker_map = assignment["speaker_map"]

    # 3. Validate template is built-in, published, or created by this doctor (drafts included).
    tpl_res = (
        supabase.table("templates")
        .select("id, name, description, fields, is_builtin, is_published, created_by, usage_count")
        .eq("id", body.template_id)
        .limit(1)
        .execute()
    )
    tpl_rows = tpl_res.data or []
    if not tpl_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Template not found.",
        )
    template = tpl_rows[0]

    favourites = _load_doctor_favourite_templates(doctor_id)
    fav_ids = {str(t["id"]) for t in favourites}
    is_allowed = (
        bool(template.get("is_builtin"))
        or bool(template.get("is_published"))
        or str(template.get("created_by") or "") == doctor_id
    )
    if not is_allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Template must be built-in, published, or created by you.",
        )

    # 4. Build non-'other' lines and ensure there is at least one doctor line.
    segments = transcript.get("segments") or []
    lines = _build_transcript_lines(segments, speaker_map)
    doctor_lines = [ln for ln in lines if ln["role"] == "doctor"]
    if not doctor_lines:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please check the speaker labels first.",
        )

    # Optional: capture template_confidence for the selected template when favourites exist.
    template_confidence: float | None = None
    if favourites and str(template["id"]) in fav_ids:
        try:
            ranked = rank_templates(lines, favourites)
            for item in ranked:
                if item["template_id"] == str(template["id"]):
                    template_confidence = item["confidence"]
                    break
        except Exception:
            template_confidence = None

    # 5. Ask Gemini to return ONLY segment IDs for sections & queries.
    raw_fields = [
        {
            "heading": str(f.get("heading", "")).strip(),
            "hint": str(f.get("hint", "")).strip(),
        }
        for f in (template.get("fields") or [])
        if isinstance(f, dict) and str(f.get("heading", "")).strip()
    ]

    try:
        mapping = map_segments(lines, raw_fields)
    except Exception:
        print(f"[generate-report map error] recording_id={recording['id']}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not map the transcript to the template. Please try again.",
        )

    # 6. Validate strictly in code and build ALL text strictly from original segments.
    line_by_id: dict[str, dict[str, Any]] = {ln["id"]: ln for ln in lines}
    raw_text_by_id: dict[str, str] = {
        str(seg.get("id", "")): str(seg.get("text", "")) for seg in segments
    }

    def ordered_unique_ids(ids: list[Any], required_role: str) -> list[str]:
        seen: set[str] = set()
        valid: list[str] = []
        for raw_id in ids:
            sid = str(raw_id).strip()
            if sid in seen:
                continue
            line = line_by_id.get(sid)
            if not line or line["role"] != required_role:
                continue
            seen.add(sid)
            valid.append(sid)
        valid.sort(key=lambda sid: line_by_id[sid]["order"])
        return valid

    def join_exact_text(ids: list[str]) -> str:
        pieces: list[str] = []
        for sid in ids:
            piece = line_by_id[sid]["text"]
            assert piece == raw_text_by_id[sid], "Segment text mismatch"
            pieces.append(piece)
        return " ".join(pieces)

    def unique_speakers_for_ids(ids: list[str]) -> list[str]:
        labels: list[str] = []
        for sid in ids:
            lbl = line_by_id[sid]["label"]
            if lbl not in labels:
                labels.append(lbl)
        return labels

    # Index Gemini's returned sections by exact heading string.
    llm_sections_by_heading: dict[str, list[Any]] = {}
    for sec in mapping.get("sections") or []:
        if not isinstance(sec, dict):
            continue
        heading = str(sec.get("heading", "")).strip()
        if heading and heading not in llm_sections_by_heading:
            llm_sections_by_heading[heading] = sec.get("points") or []

    used_section_doctor_ids: set[str] = set()
    sections_out: list[dict[str, Any]] = []
    for field in raw_fields:
        heading = field["heading"]
        hint = field["hint"]
        raw_points = llm_sections_by_heading.get(heading, [])

        verified_points: list[dict[str, Any]] = []
        seen_in_section: set[str] = set()
        for pt in raw_points:
            if not isinstance(pt, dict):
                continue
            sid = str(pt.get("segment_id", "")).strip()
            if sid in seen_in_section or sid in used_section_doctor_ids:
                continue
            line = line_by_id.get(sid)
            if not line or line["role"] != "doctor":
                continue
            seen_in_section.add(sid)
            phrase = str(pt.get("phrase", "")).strip()
            verified = verify_keyword_phrase(line["text"], phrase, sid)
            assert verified["full_text"] == raw_text_by_id[sid], "Segment text mismatch"
            verified_points.append(verified)

        section_entry = _build_section_entry(
            heading, hint, verified_points, line_by_id, raw_text_by_id
        )
        used_section_doctor_ids.update(section_entry["segment_ids"])
        sections_out.append(section_entry)

    queries_out: list[dict[str, Any]] = []
    seen_q_signatures: set[tuple[str, ...]] = set()
    for q in mapping.get("queries") or []:
        if not isinstance(q, dict):
            continue
        q_ids = ordered_unique_ids(q.get("q_ids") or [], "caretaker")
        if not q_ids:
            continue
        sig = tuple(q_ids)
        if sig in seen_q_signatures:
            continue
        seen_q_signatures.add(sig)

        raw_answer_points = q.get("answer_points") or []
        answer_points: list[dict[str, Any]] = []
        seen_answer_ids: set[str] = set()
        for pt in raw_answer_points:
            if not isinstance(pt, dict):
                continue
            sid = str(pt.get("segment_id", "")).strip()
            if sid in seen_answer_ids:
                continue
            line = line_by_id.get(sid)
            if not line or line["role"] != "doctor":
                continue
            seen_answer_ids.add(sid)
            phrase = str(pt.get("phrase", "")).strip()
            verified = verify_keyword_phrase(line["text"], phrase, sid)
            assert verified["full_text"] == raw_text_by_id[sid], "Segment text mismatch"
            answer_points.append(verified)

        queries_out.append(
            _build_query_entry(q_ids, answer_points, line_by_id, raw_text_by_id)
        )

    generated_at = datetime.now(timezone.utc).isoformat()
    content: dict[str, Any] = {
        "template": {
            "id": str(template["id"]),
            "name": str(template.get("name", "")),
        },
        "sections": sections_out,
        "queries": queries_out,
        "model": config.GEMINI_MODEL,
        "generated_at": generated_at,
    }
    content_sha256 = _compute_content_sha256(content)

    # Build the complete conversation transcript (doctor, caretaker, and other) stored with the report.
    transcript_segments_out: list[dict[str, Any]] = []
    for seg in segments:
        role, label = _resolve_line_role_and_label(seg, speaker_map)
        exact_text = str(seg.get("text", ""))
        transcript_segments_out.append(
            {
                "id": str(seg.get("id", "")),
                "start": seg.get("start", 0),
                "end": seg.get("end", 0),
                "text": exact_text,
                "role": role,
                "label": label,
            }
        )

    full_transcript: dict[str, Any] = {
        "segments": transcript_segments_out,
        "speaker_map": speaker_map,
        "model": str(transcript.get("model") or ""),
    }
    canonical_transcript_json = json.dumps(
        full_transcript, sort_keys=True, separators=(",", ":")
    )
    transcript_sha256 = hashlib.sha256(
        canonical_transcript_json.encode("utf-8")
    ).hexdigest()

    # 7. Compute next report_no for this patient.
    max_res = (
        supabase.table("reports")
        .select("report_no")
        .eq("patient_id", recording["patient_id"])
        .order("report_no", desc=True)
        .limit(1)
        .execute()
    )
    max_rows = max_res.data or []
    next_report_no = int(max_rows[0]["report_no"]) + 1 if max_rows else 1

    # 8. Insert permanent report (including full transcript before purging).
    insert_payload: dict[str, Any] = {
        "patient_id": recording["patient_id"],
        "doctor_id": doctor_id,
        "template_id": template["id"],
        "recording_id": recording["id"],
        "transcript_id": transcript["id"],
        "report_no": next_report_no,
        "content": content,
        "content_sha256": content_sha256,
        "transcript": full_transcript,
        "transcript_sha256": transcript_sha256,
        "audio_sha256": transcript.get("audio_sha256", ""),
        "duration_seconds": int(recording.get("duration_seconds") or 0),
        "template_confidence": template_confidence,
        "status": "unverified",
    }
    report_res = supabase.table("reports").insert(insert_payload).execute()
    if not report_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save report.",
        )
    report_row = report_res.data[0]

    # 9. Increment template usage count (best-effort).
    try:
        supabase.rpc("increment_template_usage", {"tid": str(template["id"])}).execute()
    except Exception:
        print(f"[template usage error] template_id={template['id']}")

    # 10. Privacy purge: ONLY after report insert succeeds.
    _purge_recording(str(recording["id"]), recording.get("storage_path"))

    return report_row


@app.post("/caretakers/{caretaker_id}/set-pin")
def set_caretaker_pin(
    caretaker_id: str,
    body: SetPinRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> dict[str, Any]:
    ct_res = (
        supabase.table("caretakers")
        .select("id, patient_id, doctor_id, pin_set")
        .eq("id", caretaker_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rows = ct_res.data or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Caretaker not found.",
        )
    caretaker = rows[0]

    if caretaker.get("pin_set") and not body.reset:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="PIN is already set. Use reset to change it.",
        )

    if body.pin != body.pin_confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="PINs do not match.",
        )

    is_valid, err_msg = validate_new_pin(body.pin)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=err_msg,
        )

    pin_hash = hash_pin(body.pin)
    now_iso = datetime.now(timezone.utc).isoformat()

    supabase.table("caretaker_pins").upsert(
        {
            "caretaker_id": caretaker_id,
            "pin_hash": pin_hash,
            "failed_attempts": 0,
            "locked_until": None,
            "updated_at": now_iso,
        },
        on_conflict="caretaker_id",
    ).execute()

    supabase.table("caretakers").update({"pin_set": True}).eq("id", caretaker_id).execute()

    print(f"[caretaker pin] caretaker_id={caretaker_id} reset={body.reset} outcome=set")
    return {"ok": True, "caretaker_id": caretaker_id}


def _extract_short_points(content: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Index saved points that are shorter than their full line, by segment ID."""
    points: dict[str, dict[str, Any]] = {}
    if not isinstance(content, dict):
        return points
    groups = [
        sec.get("points") for sec in content.get("sections") or [] if isinstance(sec, dict)
    ] + [
        q.get("answer_points") for q in content.get("queries") or [] if isinstance(q, dict)
    ]
    for group in groups:
        for pt in group or []:
            if not isinstance(pt, dict):
                continue
            sid = str(pt.get("segment_id", "")).strip()
            text = str(pt.get("text", ""))
            if sid and text and text != pt.get("full_text"):
                points.setdefault(sid, pt)
    return points


@app.patch("/reports/{report_id}/content")
def update_report_content(
    report_id: str,
    body: UpdateReportContentRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> Any:
    rep_res = (
        supabase.table("reports")
        .select("*")
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rep_rows = rep_res.data or []
    if not rep_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found.",
        )
    report = rep_rows[0]

    if report.get("finalized_at") is not None or report.get("status") == "verified":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Finalised or verified reports cannot be edited.",
        )

    if report.get("content_sha256") != body.expected_sha256:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report has been modified. Please reload and try again.",
        )

    if body.doctor_note is not None and len(body.doctor_note) > 2000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Doctor's note must be at most 2000 characters.",
        )

    transcript = report.get("transcript") or {}
    segments = transcript.get("segments") or []
    line_by_id: dict[str, dict[str, Any]] = {}
    raw_text_by_id: dict[str, str] = {}
    for idx, seg in enumerate(segments):
        if not isinstance(seg, dict):
            continue
        sid = str(seg.get("id", "")).strip()
        if not sid:
            continue
        text = str(seg.get("text", ""))
        raw_text_by_id[sid] = text
        line_by_id[sid] = {
            "id": sid,
            "order": idx,
            "role": str(seg.get("role", "other")),
            "label": str(seg.get("label", "Speaker")),
            "text": text,
        }

    current_content = report.get("content") or {}
    original_content = report.get("original_content")
    # Current phrases win; the original keeps phrases the doctor expanded or removed.
    short_points = {
        **_extract_short_points(original_content),
        **_extract_short_points(current_content),
    }

    current_sections = list(current_content.get("sections") or [])
    current_queries = list(current_content.get("queries") or [])

    section_edits_by_idx: dict[int, list[ReportPointSelection]] = {}
    for sec_edit in body.sections:
        if sec_edit.index < 0 or sec_edit.index >= len(current_sections):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid section index.",
            )
        if sec_edit.index in section_edits_by_idx:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Duplicate section index.",
            )
        section_edits_by_idx[sec_edit.index] = sec_edit.points

    answer_edits_by_idx: dict[int, list[ReportPointSelection]] = {}
    for ans_edit in body.answers:
        if ans_edit.query_index < 0 or ans_edit.query_index >= len(current_queries):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid query index.",
            )
        if ans_edit.query_index in answer_edits_by_idx:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Duplicate query index.",
            )
        answer_edits_by_idx[ans_edit.query_index] = ans_edit.points

    def _build_point(sid: str, full: bool) -> dict[str, Any]:
        line = line_by_id.get(sid)
        if not line or line["role"] != "doctor":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only doctor lines from the saved transcript are allowed.",
            )
        saved = None if full else short_points.get(sid)
        if saved and saved.get("full_text") == line["text"]:
            return dict(saved)
        verified = verify_keyword_phrase(line["text"], "", sid)
        assert verified["full_text"] == raw_text_by_id[sid], "Segment text mismatch"
        return verified

    used_section_doctor_ids: set[str] = set()
    sections_out: list[dict[str, Any]] = []
    for idx, sec in enumerate(current_sections):
        if idx in section_edits_by_idx:
            verified_points: list[dict[str, Any]] = []
            for pt in section_edits_by_idx[idx]:
                sid = pt.segment_id.strip()
                if sid in used_section_doctor_ids:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="A doctor line may appear in only one section.",
                    )
                used_section_doctor_ids.add(sid)
                verified_points.append(_build_point(sid, pt.full))
            sections_out.append(
                _build_section_entry(
                    str(sec.get("heading", "")),
                    str(sec.get("hint", "")),
                    verified_points,
                    line_by_id,
                    raw_text_by_id,
                )
            )
        else:
            for sid in sec.get("segment_ids") or []:
                sid_str = str(sid).strip()
                if sid_str in used_section_doctor_ids:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="A doctor line may appear in only one section.",
                    )
                used_section_doctor_ids.add(sid_str)
            sections_out.append(sec)

    queries_out: list[dict[str, Any]] = []
    for idx, q in enumerate(current_queries):
        if idx in answer_edits_by_idx:
            seen_ans_ids: set[str] = set()
            answer_points: list[dict[str, Any]] = []
            for pt in answer_edits_by_idx[idx]:
                sid = pt.segment_id.strip()
                if sid in seen_ans_ids:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Duplicate line in query answer.",
                    )
                seen_ans_ids.add(sid)
                answer_points.append(_build_point(sid, pt.full))
            q_ids = [str(qid) for qid in (q.get("q_ids") or [])]
            queries_out.append(
                _build_query_entry(q_ids, answer_points, line_by_id, raw_text_by_id)
            )
        else:
            queries_out.append(q)

    new_content: dict[str, Any] = {
        "template": current_content.get("template") or {},
        "sections": sections_out,
        "queries": queries_out,
        "model": current_content.get("model", ""),
        "generated_at": current_content.get("generated_at", ""),
    }
    # Omitted note keeps the saved one; an empty note removes it.
    note = body.doctor_note
    if note is None:
        note = str(current_content.get("doctor_note") or "")
    note = note.strip()
    if note:
        new_content["doctor_note"] = note

    new_sha256 = _compute_content_sha256(new_content)
    now_iso = datetime.now(timezone.utc).isoformat()
    update_payload: dict[str, Any] = {
        "content": new_content,
        "content_sha256": new_sha256,
        "edited_at": now_iso,
    }
    if original_content is None:
        update_payload["original_content"] = current_content

    upd_res = (
        supabase.table("reports")
        .update(update_payload)
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .is_("finalized_at", "null")
        .eq("content_sha256", body.expected_sha256)
        .execute()
    )
    upd_rows = upd_res.data or []
    if not upd_rows:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report could not be updated. Please reload and try again.",
        )

    print(f"[report edit] report_id={report_id} doctor_id={doctor_id}")
    return upd_rows[0]


@app.post("/reports/{report_id}/finalize")
def finalize_report(
    report_id: str,
    body: FinalizeReportRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> Any:
    rep_res = (
        supabase.table("reports")
        .select("*")
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rep_rows = rep_res.data or []
    if not rep_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found.",
        )
    report = rep_rows[0]

    if report.get("finalized_at") is not None:
        if report.get("content_sha256") == body.expected_sha256:
            return report
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report is already finalised with a different version.",
        )

    if report.get("status") == "verified":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Already verified",
        )

    if report.get("content_sha256") != body.expected_sha256:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report has been modified. Please reload and try again.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    upd_res = (
        supabase.table("reports")
        .update({"finalized_at": now_iso})
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .is_("finalized_at", "null")
        .eq("content_sha256", body.expected_sha256)
        .execute()
    )
    upd_rows = upd_res.data or []
    if not upd_rows:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report could not be finalised. Please reload and try again.",
        )

    print(f"[report finalize] report_id={report_id} doctor_id={doctor_id}")
    return upd_rows[0]


@app.post("/reports/{report_id}/verify", response_model=None)
def verify_report(
    report_id: str,
    body: VerifyReportRequest,
    doctor_id: str = Depends(get_current_doctor_id),
) -> Any:
    # 1. Load report belonging to this doctor and ensure it is still unverified.
    rep_res = (
        supabase.table("reports")
        .select("*")
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    rep_rows = rep_res.data or []
    if not rep_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Report not found.",
        )
    report = rep_rows[0]

    if report.get("status") == "verified":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Already verified",
        )
    if report.get("finalized_at") is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Finalise the report first.",
        )

    # 2. Load caretaker belonging to the same patient with pin_set = true.
    ct_res = (
        supabase.table("caretakers")
        .select("id, patient_id, doctor_id, pin_set")
        .eq("id", body.caretaker_id)
        .eq("patient_id", report["patient_id"])
        .eq("doctor_id", doctor_id)
        .limit(1)
        .execute()
    )
    ct_rows = ct_res.data or []
    if not ct_rows or not ct_rows[0].get("pin_set"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caretaker not found or PIN not set for this patient.",
        )

    # 3. Load caretaker_pins row and check lockout.
    pin_res = (
        supabase.table("caretaker_pins")
        .select("caretaker_id, pin_hash, failed_attempts, locked_until")
        .eq("caretaker_id", body.caretaker_id)
        .limit(1)
        .execute()
    )
    pin_rows = pin_res.data or []
    if not pin_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caretaker PIN not set.",
        )
    pin_row = pin_rows[0]

    now = datetime.now(timezone.utc)
    locked_until_raw = pin_row.get("locked_until")
    if locked_until_raw:
        try:
            locked_until = datetime.fromisoformat(str(locked_until_raw).replace("Z", "+00:00"))
            if locked_until > now:
                minutes_left = max(1, math.ceil((locked_until - now).total_seconds() / 60))
                print(
                    f"[report verify] report_id={report_id} caretaker_id={body.caretaker_id} outcome=locked"
                )
                return JSONResponse(
                    status_code=status.HTTP_423_LOCKED,
                    content={
                        "detail": f"Too many attempts. Try again in {minutes_left} minutes.",
                        "minutes_left": minutes_left,
                    },
                )
        except ValueError:
            pass

    # 4. Check PIN.
    if not check_pin(body.pin, str(pin_row.get("pin_hash") or "")):
        attempts = int(pin_row.get("failed_attempts") or 0) + 1
        if attempts >= 5:
            lock_until_iso = (now + timedelta(minutes=15)).isoformat()
            supabase.table("caretaker_pins").update(
                {
                    "failed_attempts": 0,
                    "locked_until": lock_until_iso,
                    "updated_at": now.isoformat(),
                }
            ).eq("caretaker_id", body.caretaker_id).execute()
            print(
                f"[report verify] report_id={report_id} caretaker_id={body.caretaker_id} outcome=locked_after_5"
            )
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Wrong PIN", "attempts_left": 0},
            )

        attempts_left = 5 - attempts
        supabase.table("caretaker_pins").update(
            {
                "failed_attempts": attempts,
                "updated_at": now.isoformat(),
            }
        ).eq("caretaker_id", body.caretaker_id).execute()
        print(
            f"[report verify] report_id={report_id} caretaker_id={body.caretaker_id} outcome=wrong_pin"
        )
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Wrong PIN", "attempts_left": attempts_left},
        )

    # 5. Correct PIN: reset failed attempts.
    supabase.table("caretaker_pins").update(
        {
            "failed_attempts": 0,
            "locked_until": None,
            "updated_at": now.isoformat(),
        }
    ).eq("caretaker_id", body.caretaker_id).execute()

    # 6. Integrity check: recompute SHA-256 of content and compare with content_sha256.
    canonical_json = json.dumps(
        report.get("content") or {}, sort_keys=True, separators=(",", ":")
    )
    computed_sha256 = hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()
    if computed_sha256 != str(report.get("content_sha256") or ""):
        print(
            f"[report verify] report_id={report_id} caretaker_id={body.caretaker_id} outcome=hash_mismatch"
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Report content integrity check failed.",
        )

    # 7. Update report FIRST, then insert report_verifications log.
    now_iso = now.isoformat()
    if body.action == "verified":
        update_payload: dict[str, Any] = {
            "status": "verified",
            "verified_at": now_iso,
            "verified_by": body.caretaker_id,
        }
    else:
        update_payload = {"disputed": True}

    upd_res = (
        supabase.table("reports")
        .update(update_payload)
        .eq("id", report_id)
        .eq("doctor_id", doctor_id)
        .execute()
    )
    if not upd_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update report.",
        )
    updated_report = upd_res.data[0]

    # 8. Append verification log only after report update succeeds.
    try:
        supabase.table("report_verifications").insert(
            {
                "report_id": report_id,
                "caretaker_id": body.caretaker_id,
                "action": body.action,
                "comment": (body.comment or "").strip() or None,
                "content_sha256": computed_sha256,
            }
        ).execute()
    except Exception:
        print(
            f"[report_verifications insert failed] report_id={report_id} caretaker_id={body.caretaker_id}"
        )

    print(
        f"[report verify] report_id={report_id} caretaker_id={body.caretaker_id} outcome={body.action}"
    )
    return updated_report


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
            role_result = detect_and_assign_roles(segments)
            speaker_map = role_result["speaker_map"]
            confidence = role_result["confidence"]
            _log_role_summary(segments, speaker_map, confidence)
        except Exception as exc:
            print(f"[dev gemini role detection error] {type(exc).__name__}")

        return {
            "model": model_used,
            "speakers": _sorted_speakers(segments),
            "segments": segments,
            "speaker_map": speaker_map,
            "confidence": confidence,
        }
