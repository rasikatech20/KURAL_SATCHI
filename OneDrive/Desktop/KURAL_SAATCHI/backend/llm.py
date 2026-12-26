"""LLM-based speaker role detection using google-genai."""

import json
from typing import Any, Literal

from google import genai
from google.genai import types
from pydantic import BaseModel #used for providing a proper structure to teh response

import config

RoleType = Literal["doctor", "caretaker", "other"]


class SpeakerRoleChoice(BaseModel):
    speaker: int
    role: RoleType


class RoleDetectionResponse(BaseModel):
    roles: list[SpeakerRoleChoice]
    lead_doctor_speaker: int | None = None
    confidence: float #gemini's confidence score bw 0 and 1


def _speaker_order(segments: list[dict[str, Any]]) -> list[int]:
    """Return unique speaker numbers in order of first appearance."""
    seen: list[int] = []
    for seg in segments:
        spk = int(seg["speaker"])
        if spk not in seen:
            seen.append(spk)
    return seen

#IT RETURNS A DICT SAYING DOCTOR 1 DOCTOR 2 CARETAKER 1....
def build_speaker_map(
    role_by_speaker: dict[int, RoleType],#input from gemini ...it would have detected teh roles
    lead_doctor: int | None,
    segments: list[dict[str, Any]],
) -> tuple[dict[str, dict[str, str]], bool]:
    """Generate consistent human-readable labels from role types.

    Returns (speaker_map, is_valid).
    """
    ordered_speakers = _speaker_order(segments)
    valid = True

    types_map: dict[str, str] = {}
    doctors: list[int] = []
    caretakers: list[int] = []
    others: list[int] = []

    for spk in ordered_speakers:
        role = role_by_speaker.get(spk)
        if role not in ("doctor", "caretaker", "other"):
            valid = False
            role = "other"
        types_map[str(spk)] = role
        if role == "doctor":
            doctors.append(spk)
        elif role == "caretaker":
            caretakers.append(spk)
        else:
            others.append(spk)

    if len(doctors) == 0:
        valid = False

    # Put the lead doctor first when there are multiple doctors.
    if lead_doctor is not None and lead_doctor in doctors:
        doctors = [lead_doctor] + [d for d in doctors if d != lead_doctor]

    labels_map: dict[str, str] = {}
    if len(doctors) == 1:
        labels_map[str(doctors[0])] = "Doctor"
    else:
        for i, spk in enumerate(doctors, start=1):
            labels_map[str(spk)] = f"Doctor {i}"

    if len(caretakers) == 1:
        labels_map[str(caretakers[0])] = "Caretaker"
    else:
        for i, spk in enumerate(caretakers, start=1):
            labels_map[str(spk)] = f"Caretaker {i}"

    for spk in others:
        labels_map[str(spk)] = "Other"

    # Double-check numbering consistency: every speaker in segments must have a label & type.
    for spk in ordered_speakers:
        key = str(spk)
        if key not in labels_map or key not in types_map:
            valid = False

    return {"labels": labels_map, "types": types_map}, valid


def detect_roles(segments: list[dict[str, Any]]) -> dict[str, Any]:
    """Classify each speaker as doctor, caretaker, or other using Gemini.

    Returns {"speaker_map": {"labels": ..., "types": ...}, "confidence": float}.
    """
    ordered_speakers = _speaker_order(segments)
    if not ordered_speakers:
        return {"speaker_map": {"labels": {}, "types": {}}, "confidence": 0.0}

    transcript_lines = "\n".join(
        f"[{seg['id']}] Speaker {seg['speaker']}: {seg['text']}" for seg in segments
    ) #joining all teh transcripts from segments

    prompt = (
        "You are labeling speakers in a recorded ICU doctor-caretaker counselling conversation.\n"
        "Rules:\n"
        "- Role 'doctor': explains the patient's condition, gives medical details/numbers, "
        "answers questions, or describes the treatment plan. There may be more than one doctor "
        "(e.g. consultant and resident).\n"
        "- Role 'caretaker': family members or patient representatives who mostly ask questions "
        "or share concerns. There may be more than one caretaker.\n"
        "- Role 'other': nurses, staff, or unrelated background voices not part of the counselling.\n"
        "- Pick lead_doctor_speaker as the doctor who explains the condition and plan the most.\n"
        "- Return a role for EVERY speaker number present: "
        + ", ".join(str(s) for s in ordered_speakers)
        + ".\n"
        "- confidence is a number from 0.0 to 1.0 reflecting how sure you are about the roles.\n\n"
        "Transcript:\n"
        + transcript_lines
    )

    client = genai.Client(api_key=config.GEMINI_API_KEY)
    response = client.models.generate_content(
        model=config.GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0,
            response_mime_type="application/json",
            response_schema=RoleDetectionResponse,
        ),
    )

    raw_text = (response.text or "").strip()
    parsed = json.loads(raw_text)
    role_by_speaker: dict[int, RoleType] = {}
    for item in parsed.get("roles", []):
        spk = int(item["speaker"])
        role = item["role"]
        if role in ("doctor", "caretaker", "other"):
            role_by_speaker[spk] = role

    lead_doctor = parsed.get("lead_doctor_speaker")
    lead_doctor_int = int(lead_doctor) if lead_doctor is not None else None

    try:
        confidence = float(parsed.get("confidence", 0.0))
        confidence = max(0.0, min(1.0, confidence))
    except (TypeError, ValueError):
        confidence = 0.0

    speaker_map, is_valid = build_speaker_map(role_by_speaker, lead_doctor_int, segments)
    if not is_valid:
        confidence = 0.0

    return {"speaker_map": speaker_map, "confidence": confidence}
