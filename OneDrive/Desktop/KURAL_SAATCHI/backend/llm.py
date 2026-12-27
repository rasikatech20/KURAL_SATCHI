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


# ---------------------------------------------------------------------------
# Report generation helpers (ID-only outputs from Gemini; never LLM prose)
# ---------------------------------------------------------------------------


class TemplateRankItem(BaseModel):
    template_id: str
    confidence: float


class TemplateRankingResponse(BaseModel):
    suggestions: list[TemplateRankItem]


class MappedPoint(BaseModel):
    segment_id: str
    phrase: str


class MappedSection(BaseModel):
    heading: str
    points: list[MappedPoint]


class MappedQuery(BaseModel):
    q_ids: list[str]
    answer_points: list[MappedPoint]


class MapSegmentsResponse(BaseModel):
    sections: list[MappedSection]
    queries: list[MappedQuery]


def _format_lines_for_prompt(lines: list[dict[str, Any]]) -> str:
    """Format transcript lines as '[S07] (Doctor): text'."""
    return "\n".join(
        f"[{line['id']}] ({line['label']}): {line['text']}" for line in lines
    )


def rank_templates(
    lines: list[dict[str, Any]],
    templates: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Rank the doctor's favourite templates for this conversation.

    Returns up to 3 items: [{"template_id": str, "confidence": float}],
    strictly limited to template IDs present in `templates`.
    """
    if not lines or not templates:
        return []

    valid_ids = {str(t["id"]) for t in templates}
    template_descriptions = []
    for t in templates:
        headings = [
            f.get("heading", "").strip()
            for f in (t.get("fields") or [])
            if isinstance(f, dict) and f.get("heading", "").strip()
        ]
        desc = (t.get("description") or "").strip()
        heading_text = ", ".join(headings) if headings else "none"
        template_descriptions.append(
            f"- template_id: {t['id']}\n"
            f"  name: {t.get('name', '')}\n"
            f"  description: {desc}\n"
            f"  headings: {heading_text}"
        )

    prompt = (
        "You are choosing the best medical counselling report templates for an ICU conversation.\n"
        "Compare the transcript lines against the candidate templates and return the top 3 best matches "
        "(or fewer if fewer than 3 templates are given).\n"
        "Rules:\n"
        "- Use ONLY template_id values from the candidate list below.\n"
        "- Do not repeat the same template_id.\n"
        "- Sort from best match to worst match.\n"
        "- confidence is a number from 0.0 to 1.0.\n\n"
        "Candidate templates:\n"
        + "\n".join(template_descriptions)
        + "\n\nConversation:\n"
        + _format_lines_for_prompt(lines)
    )

    client = genai.Client(api_key=config.GEMINI_API_KEY)
    response = client.models.generate_content(
        model=config.GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0,
            response_mime_type="application/json",
            response_schema=TemplateRankingResponse,
        ),
    )

    raw_text = (response.text or "").strip()
    parsed = json.loads(raw_text)

    ranked: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in parsed.get("suggestions", []):
        tid = str(item.get("template_id", "")).strip()
        if tid not in valid_ids or tid in seen_ids:
            continue
        seen_ids.add(tid)
        try:
            conf = float(item.get("confidence", 0.0))
            conf = max(0.0, min(1.0, conf))
        except (TypeError, ValueError):
            conf = 0.0
        ranked.append({"template_id": tid, "confidence": conf})
        if len(ranked) == 3:
            break

    ranked.sort(key=lambda x: x["confidence"], reverse=True)
    return ranked


def map_segments(
    lines: list[dict[str, Any]],
    template_fields: list[dict[str, Any]],
) -> dict[str, Any]:
    """Map transcript segments to template keyword points and caretaker Q&A pairs.

    Returns:
    {
      "sections": [{"heading": str, "points": [{"segment_id": str, "phrase": str}, ...]}],
      "queries": [{"q_ids": [str, ...], "answer_points": [{"segment_id": str, "phrase": str}, ...]}],
    }
    """
    if not lines:
        return {"sections": [], "queries": []}

    field_lines = []
    for f in template_fields:
        if not isinstance(f, dict):
            continue
        heading = str(f.get("heading", "")).strip()
        hint = str(f.get("hint", "")).strip()
        if not heading:
            continue
        field_lines.append(f"- Heading: {heading} | Hint: {hint}")

    prompt = (
        "You are organizing an ICU doctor-caretaker counselling transcript into a structured report.\n"
        "You must ONLY copy words directly from the original segment text. Never invent, reword, "
        "change, or reorder words.\n\n"
        "Rules for keyword phrases (used in section points and query answer_points):\n"
        "- Each point is {segment_id, phrase}.\n"
        "- phrase is a short keyword note (2 to 8 words) made ONLY of words from THAT segment, "
        "in the EXACT same order they appear in the segment.\n"
        "- Words may be skipped, but NO word may be added, changed, reordered, or reworded.\n"
        "- Example: segment \"We operated to address the problem in his abdomen.\" -> phrase \"operated in abdomen\".\n"
        "- ALWAYS keep numbers, units, drug names, medical terms, and negations "
        "(not, no, never, without, don't, can't, won't, isn't, doesn't, didn't, wasn't, aren't, cannot, nothing, none).\n"
        "- Skip fragments with no medical meaning.\n\n"
        "Rules for sections:\n"
        "- Include an entry for each heading listed below (using the exact heading text).\n"
        "- Put ONLY Doctor lines in section points.\n"
        "- Each Doctor segment_id may appear under AT MOST ONE heading.\n"
        "- Leave points empty if that heading was not discussed.\n"
        "- Skip small talk, greetings, and filler exchanges.\n\n"
        "Rules for queries:\n"
        "- Extract meaningful questions or concerns asked by Caretaker lines.\n"
        "- q_ids must contain ONLY Caretaker segment IDs.\n"
        "- answer_points must contain ONLY Doctor segment IDs with short keyword phrases that answer that question.\n"
        "- If a question was not answered by a doctor, return an empty list for answer_points.\n"
        "- Skip small talk and greetings.\n\n"
        "Template headings and hints:\n"
        + "\n".join(field_lines)
        + "\n\nConversation:\n"
        + _format_lines_for_prompt(lines)
    )

    client = genai.Client(api_key=config.GEMINI_API_KEY)
    response = client.models.generate_content(
        model=config.GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0,
            response_mime_type="application/json",
            response_schema=MapSegmentsResponse,
        ),
    )

    raw_text = (response.text or "").strip()
    parsed = json.loads(raw_text)
    return {
        "sections": parsed.get("sections") or [],
        "queries": parsed.get("queries") or [],
    }
