"""Unit and integration tests for content-based speaker role assignment."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from llm import _postprocess_content_roles, assign_roles_by_content  # noqa: E402


def test_postprocess_missing_line_and_low_confidence() -> None:
    segments = [
        {"id": "S01", "speaker": 0, "text": "His oxygen improved"},
        {"id": "S02", "speaker": 0, "text": "to 96 percent."},
        {"id": "S03", "speaker": 0, "text": "Is it serious doctor?"},
    ]
    # S02 is missing; S01 doesn't end in .?! so S02 inherits 'doctor'.
    # S03 is missing and S02 ends with '.', so S03 becomes 'other' (never 'doctor').
    res = _postprocess_content_roles(segments, {"S01": "doctor"}, 0.9)
    roles = res["speaker_map"]["segment_roles"]
    assert roles["S01"] == "doctor"
    assert roles["S02"] == "doctor"
    assert roles["S03"] == "other"

    # Low-confidence rule: all 1 role while text has '?' or 'doctor' -> confidence = 0.3.
    res_all_doc = _postprocess_content_roles(
        segments,
        {"S01": "doctor", "S02": "doctor", "S03": "doctor"},
        0.95,
    )
    assert res_all_doc["confidence"] == 0.3


def test_assign_roles_by_content_real_gemini() -> None:
    segments = [
        {"id": "S01", "speaker": 0, "text": "Good morning, I'm the ICU doctor looking after your father."},
        {"id": "S02", "speaker": 0, "text": "Good morning doctor. How is he doing today?"},
        {"id": "S03", "speaker": 0, "text": "His oxygen levels improved overnight. We reduced the ventilator support to 40 percent."},
        {"id": "S04", "speaker": 0, "text": "Is it serious? Will he be able to breathe on his own?"},
        {"id": "S05", "speaker": 0, "text": "We will try to wean him off the ventilator over the next two days."},
        {"id": "S06", "speaker": 0, "text": "Okay. Thank you doctor."},
    ]
    res = assign_roles_by_content(segments)
    roles = res["speaker_map"]["segment_roles"]
    for sid in ("S01", "S02", "S03", "S04", "S05", "S06"):
        print(f"{sid}: {roles.get(sid)}")

    assert roles["S01"] == "doctor"
    assert roles["S03"] == "doctor"
    assert roles["S05"] == "doctor"
    assert roles["S02"] == "caretaker"
    assert roles["S04"] == "caretaker"
    assert roles["S06"] == "caretaker"


if __name__ == "__main__":
    test_postprocess_missing_line_and_low_confidence()
    test_assign_roles_by_content_real_gemini()
    print("All role tests passed!")
