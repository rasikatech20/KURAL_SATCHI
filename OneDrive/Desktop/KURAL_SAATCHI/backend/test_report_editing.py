"""Unit tests for draft report editing, finalising, and verification order (Supabase is faked)."""

import copy
import os
import sys
from pathlib import Path

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "dummy-service-key")
os.environ.setdefault("DEEPGRAM_API_KEY", "dummy-dg-key")
os.environ.setdefault("DEEPGRAM_MODEL", "nova-3")
os.environ.setdefault("GEMINI_API_KEY", "dummy-gemini-key")
os.environ.setdefault("GEMINI_MODEL", "gemini-2.5-flash")
os.environ.setdefault("PIN_PEPPER", "test-pepper-secret-value")

sys.path.insert(0, str(Path(__file__).resolve().parent))

import supabase  # noqa: E402

# Never build a real client, so these tests cannot reach the real project.
supabase.create_client = lambda *args, **kwargs: None

from fastapi import HTTPException  # noqa: E402

import main  # noqa: E402

DOCTOR = "doctor-1"
TEXTS = {
    "S01": ("doctor", "We operated to address the problem in his abdomen."),
    "S02": ("caretaker", "Will he recover?"),
    "S03": ("doctor", "He is stable and there is no bleeding."),
    "S04": ("doctor", "We will review him tomorrow."),
}


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, rows):
        self.rows, self.filters, self.payload = rows, [], None

    def select(self, *_):
        return self

    def limit(self, *_):
        return self

    def update(self, payload):
        self.payload = payload
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        return self

    def is_(self, key, _null):
        self.filters.append((key, None))
        return self

    def execute(self):
        found = [r for r in self.rows if all(r.get(k) == v for k, v in self.filters)]
        if self.payload is not None:
            for row in found:
                row.update(copy.deepcopy(self.payload))
        return FakeResult(copy.deepcopy(found))


class FakeSupabase:
    def __init__(self, report):
        self.tables = {"reports": [report]}

    def table(self, name):
        return FakeQuery(self.tables[name])


def make_report():
    lines = {
        sid: {"id": sid, "order": i, "role": role, "label": role.title(), "text": text}
        for i, (sid, (role, text)) in enumerate(TEXTS.items())
    }
    raw = {sid: text for sid, (_, text) in TEXTS.items()}
    phrase = main.verify_keyword_phrase(raw["S01"], "operated in abdomen", "S01")
    answer = main.verify_keyword_phrase(raw["S03"], "stable", "S03")
    content = {
        "template": {"id": "t1", "name": "Surgery"},
        "sections": [
            main._build_section_entry("Procedure", "hint", [phrase], lines, raw),
            main._build_section_entry("Plan", "", [], lines, raw),
        ],
        "queries": [main._build_query_entry(["S02"], [answer], lines, raw)],
        "model": "m",
        "generated_at": "now",
    }
    report = {
        "id": "r1",
        "doctor_id": DOCTOR,
        "patient_id": "p1",
        "status": "unverified",
        "finalized_at": None,
        "original_content": None,
        "content": content,
        "content_sha256": main._compute_content_sha256(content),
        "transcript": {"segments": [{k: v for k, v in ln.items() if k != "order"} for ln in lines.values()]},
    }
    main.supabase = FakeSupabase(report)
    return report


def edit(report, sections=(), answers=(), note=None, sha=None, doctor=DOCTOR):
    body = main.UpdateReportContentRequest(
        expected_sha256=sha or report["content_sha256"],
        sections=[
            {"index": i, "points": [{"segment_id": s, "full": f} for s, f in pts]}
            for i, pts in sections
        ],
        answers=[
            {"query_index": i, "points": [{"segment_id": s, "full": f} for s, f in pts]}
            for i, pts in answers
        ],
        doctor_note=note,
    )
    return main.update_report_content("r1", body, doctor)


def finalize(report, sha=None):
    body = main.FinalizeReportRequest(expected_sha256=sha or report["content_sha256"])
    return main.finalize_report("r1", body, DOCTOR)


def expect_status(code, func, *args, **kwargs):
    try:
        func(*args, **kwargs)
    except HTTPException as exc:
        assert exc.status_code == code, f"expected {code}, got {exc.status_code}"
        return
    raise AssertionError(f"expected HTTP {code}")


def test_rejects_invalid_lines():
    report = make_report()
    before = copy.deepcopy(report)
    expect_status(400, edit, report, [(0, [("S99", True)])])
    expect_status(400, edit, report, [(0, [("S02", True)])])
    expect_status(400, edit, report, [(0, [("S01", True)]), (1, [("S01", True)])])
    expect_status(400, edit, report, [(0, [("S01", True), ("S01", True)])])
    expect_status(400, edit, report, [(1, [("S01", True)])])
    expect_status(400, edit, report, [(9, [])])
    expect_status(400, edit, report, note="x" * 2001)
    assert report == before


def test_rejects_stale_hash_and_other_doctor():
    report = make_report()
    expect_status(409, edit, report, sha="stale")
    expect_status(409, finalize, report, sha="stale")
    expect_status(404, edit, report, doctor="doctor-2")


def test_edit_uses_exact_original_text():
    report = make_report()
    original = copy.deepcopy(report["content"])
    edit(report, [(0, []), (1, [("S04", True), ("S01", False)])], [(0, [])], note=" Call me. ")

    procedure, plan = report["content"]["sections"]
    assert procedure["discussed"] is False and procedure["text"] == ""
    assert plan["segment_ids"] == ["S01", "S04"]
    assert plan["text"] == f"{TEXTS['S01'][1]} {TEXTS['S04'][1]}"
    assert plan["points"][0] == original["sections"][0]["points"][0]
    assert plan["points"][1]["text"] == TEXTS["S04"][1]
    query = report["content"]["queries"][0]
    assert query["unanswered"] is True and query["question"] == TEXTS["S02"][1]
    assert report["content"]["doctor_note"] == "Call me."
    assert report["original_content"] == original
    assert report["content_sha256"] == main._compute_content_sha256(report["content"])


def test_short_phrase_can_be_restored_and_note_kept():
    report = make_report()
    original = copy.deepcopy(report["content"])
    edit(report, [(0, [("S01", True)])], note="Note")
    assert report["content"]["sections"][0]["points"][0]["text"] == TEXTS["S01"][1]
    edit(report, [(0, [("S01", False)])])
    assert report["content"]["sections"][0] == original["sections"][0]
    assert report["content"]["doctor_note"] == "Note"
    assert report["original_content"] == original
    edit(report, note="")
    assert "doctor_note" not in report["content"]


def test_finalised_report_cannot_be_edited():
    report = make_report()
    finalize(report)
    first = report["finalized_at"]
    assert first
    expect_status(409, edit, report, note="late")
    finalize(report)
    assert report["finalized_at"] == first


def test_draft_cannot_be_verified():
    make_report()
    body = main.VerifyReportRequest(caretaker_id="c1", pin="4917", action="verified")
    try:
        main.verify_report("r1", body, DOCTOR)
    except HTTPException as exc:
        assert exc.status_code == 409 and exc.detail == "Finalise the report first."
    else:
        raise AssertionError("draft was verified")


if __name__ == "__main__":
    test_rejects_invalid_lines()
    test_rejects_stale_hash_and_other_doctor()
    test_edit_uses_exact_original_text()
    test_short_phrase_can_be_restored_and_note_kept()
    test_finalised_report_cannot_be_edited()
    test_draft_cannot_be_verified()
    print("All report editing tests passed!")
