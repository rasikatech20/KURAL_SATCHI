"""Unit tests for keyword phrase verification and negation guard."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from main import verify_keyword_phrase  # noqa: E402


def test_abdomen_example() -> None:
    res = verify_keyword_phrase(
        "We operated to address the problem in his abdomen.",
        "operated in abdomen",
        "S01",
    )
    assert res["text"] == "operated … in … abdomen."
    assert res["word_indices"] == [1, 6, 8]
    assert res["full_text"] == "We operated to address the problem in his abdomen."


def test_negation_guard_curly_apostrophe() -> None:
    # Segment has curly apostrophe (’), phrase skips "isn't" and uses straight apostrophe check.
    seg = "He isn\u2019t breathing on his own"
    res = verify_keyword_phrase(seg, "breathing on own", "S02")
    assert res["text"] == "isn\u2019t breathing on … own"
    assert res["word_indices"] == [1, 2, 3, 5]
    assert res["full_text"] == seg

    # Phrase with straight apostrophe matches segment with curly apostrophe.
    res2 = verify_keyword_phrase(seg, "isn't breathing", "S02")
    assert res2["text"] == "isn\u2019t breathing"
    assert res2["word_indices"] == [1, 2]


def test_negation_inside_span() -> None:
    seg = "Patient is not responding to antibiotics."
    res = verify_keyword_phrase(seg, "is responding antibiotics", "S03")
    assert res["text"] == "is not responding … antibiotics."
    assert res["word_indices"] == [1, 2, 3, 5]


def test_additional_negation_words() -> None:
    for neg in ("doesn't", "didn't", "wasn't", "aren't", "cannot", "nothing", "none"):
        seg = f"He {neg} tolerate feeds."
        res = verify_keyword_phrase(seg, "tolerate feeds", "S04")
        assert neg in res["text"], f"Expected negation {neg!r} in {res['text']!r}"


def test_fallback_on_invented_or_reordered_word() -> None:
    seg = "We started antibiotics this morning."
    res_invented = verify_keyword_phrase(seg, "began antibiotics", "S05")
    assert res_invented["text"] == seg
    assert res_invented["word_indices"] == [0, 1, 2, 3, 4]

    res_reordered = verify_keyword_phrase(seg, "morning antibiotics", "S05")
    assert res_reordered["text"] == seg
    assert res_reordered["word_indices"] == [0, 1, 2, 3, 4]


if __name__ == "__main__":
    test_abdomen_example()
    test_negation_guard_curly_apostrophe()
    test_negation_inside_span()
    test_additional_negation_words()
    test_fallback_on_invented_or_reordered_word()
    print("All keyword verification tests passed!")
