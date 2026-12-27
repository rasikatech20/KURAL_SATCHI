"""Speech-to-text helpers using Deepgram REST API via httpx."""

import re  #regular expressions-used for searching and matching patterns
from typing import Any  #Any for a var to hold any datatype

import httpx #used to send http request to servers

import config #to access env variables

DEEPGRAM_URL = "https://api.deepgram.com/v1/listen" #this is deepgram's REST API endpoint for speech recognition
FALLBACK_MODEL = "nova-3"
FILLER_PATTERN = re.compile(r"\b(?:umm?|uhh?|erm?|ah|hmm)\b", re.IGNORECASE)
MULTISPACE_PATTERN = re.compile(r"\s{2,}")
SPACE_BEFORE_PUNCT_PATTERN = re.compile(r"\s+([,.;:!?])")

#REMOVES UNWANTED FILLERS AND SPACES
def _clean_text(raw_text: str) -> str:
    """Remove only standalone filler words and tidy surrounding spaces."""
    cleaned = FILLER_PATTERN.sub("", raw_text)
    cleaned = SPACE_BEFORE_PUNCT_PATTERN.sub(r"\1", cleaned)
    cleaned = MULTISPACE_PATTERN.sub(" ", cleaned)
    # Remove any leading punctuation left behind when a line starts with a filler.
    cleaned = re.sub(r"^[,;:\s]+", "", cleaned).strip()
    return cleaned

#THIS FUNCTION SENDS ACTUAL AUDIO TO DEEPGRAM
async def _call_deepgram(audio_bytes: bytes, content_type: str, model: str) -> httpx.Response:
    params = {
        "model": model,
        "diarize": "true", #TO IDENTIFY DIFF SPEAKERS
        "multichannel": "false", #single mixed stream so stereo mics don't split weirdly
        "punctuate": "true",
        "smart_format": "true",
        "utterances": "true",
        "language": "en",
        "mip_opt_out": "true",
    }
    headers = {
        "Authorization": f"Token {config.DEEPGRAM_API_KEY}", #sending deepgram's API to authenticate teh request
        "Content-Type": content_type or "audio/m4a",
    }
    full_url = httpx.URL(DEEPGRAM_URL, params=params)
    print(f"[debug deepgram] POST {full_url} | content_type={headers['Content-Type']} | size_bytes={len(audio_bytes)}")
    async with httpx.AsyncClient(timeout=120.0) as client:
        return await client.post(DEEPGRAM_URL, params=params, headers=headers, content=audio_bytes)

#CHECKS WHETHER DEEPGRAM REJECTED REQUESTED MODEL
def _is_model_rejected(response: httpx.Response) -> bool:
    if response.status_code not in (400, 404, 422):
        return False
    body = response.text.lower()
    return "model" in body or "not found" in body or "unsupported" in body

#We pass the audio to deepgram and get backl response which is a dictionary like:
"""{
    "results": {
        "utterances": [
            {
                "transcript": "The patient is recovering.",
                "speaker": 0,
                "start": 0.5,
                "end": 2.4
            }
        ]
    }
}"""
async def transcribe_audio(audio_bytes: bytes, content_type: str = "audio/m4a") -> tuple[dict[str, Any], str]:
    """Send audio bytes to Deepgram and return (json_response, model_used)."""
    model = config.DEEPGRAM_MODEL
    response = await _call_deepgram(audio_bytes, content_type, model)

    # Retry once with nova-3 if the configured model is rejected.
    if response.status_code >= 400 and model != FALLBACK_MODEL and _is_model_rejected(response):
        model = FALLBACK_MODEL
        response = await _call_deepgram(audio_bytes, content_type, model)

    if response.status_code >= 400:
        detail = response.text[:300]
        raise RuntimeError(f"Deepgram returned HTTP {response.status_code}: {detail}")

    dg_json = response.json()
    words = (
        dg_json.get("results", {})
        .get("channels", [{}])[0]
        .get("alternatives", [{}])[0]
        .get("words", [])
    )
    utterances = dg_json.get("results", {}).get("utterances") or []
    word_speakers = sorted({w.get("speaker") for w in words if "speaker" in w})
    utt_speakers = sorted({u.get("speaker") for u in utterances if "speaker" in u})
    print(
        f"[debug deepgram] model={model} | words_count={len(words)} | "
        f"word_speakers={len(word_speakers)} {word_speakers} | "
        f"utterances_count={len(utterances)} | "
        f"utt_speakers={len(utt_speakers)} {utt_speakers}"
    )

    return dg_json, model


def _build_segments_from_words(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Fallback segment builder: group consecutive words by speaker when utterances collapse speakers."""
    segments: list[dict[str, Any]] = []
    current_speaker: int | None = None
    current_words: list[str] = []
    current_start = 0.0
    current_end = 0.0
    index = 1

    def flush() -> None:
        nonlocal index
        if current_speaker is None or not current_words:
            return
        raw_text = " ".join(current_words).strip()
        cleaned_text = _clean_text(raw_text)
        if not cleaned_text:
            return
        segments.append(
            {
                "id": f"S{index:02d}",
                "speaker": current_speaker,
                "start": round(current_start, 2),
                "end": round(current_end, 2),
                "raw_text": raw_text,
                "text": cleaned_text,
            }
        )
        index += 1

    for word in words:
        token = str(word.get("punctuated_word") or word.get("word") or "").strip()
        if not token:
            continue
        speaker = int(word.get("speaker", 0))
        start = float(word.get("start", current_end))
        end = float(word.get("end", start))

        if current_speaker is None:
            current_speaker = speaker
            current_start = start
            current_end = end
            current_words = [token]
        elif speaker == current_speaker:
            current_end = end
            current_words.append(token)
        else:
            flush()
            current_speaker = speaker
            current_start = start
            current_end = end
            current_words = [token]

    flush()
    return segments


def build_segments(dg_json: dict[str, Any]) -> list[dict[str, Any]]:
    """Convert Deepgram utterances (or word-level speakers if needed) into ordered segments."""
    results = dg_json.get("results", {})
    utterances = results.get("utterances") or []
    words = (
        results.get("channels", [{}])[0]
        .get("alternatives", [{}])[0]
        .get("words", [])
    )

    utt_speakers = {int(u.get("speaker", 0)) for u in utterances if "speaker" in u}
    word_speakers = {int(w.get("speaker", 0)) for w in words if "speaker" in w}

    # If words have more speakers than utterances, group words directly by speaker.
    if len(word_speakers) > len(utt_speakers) and words:
        print(
            f"[debug deepgram] using word-level speaker grouping "
            f"(word_speakers={sorted(word_speakers)}, utt_speakers={sorted(utt_speakers)})"
        )
        return _build_segments_from_words(words)

    segments: list[dict[str, Any]] = []
    index = 1

    for utt in utterances:
        raw_text = str(utt.get("transcript", "")).strip()
        if not raw_text:
            continue

        cleaned_text = _clean_text(raw_text)
        if not cleaned_text:
            continue

        speaker = int(utt.get("speaker", 0))
        start = round(float(utt.get("start", 0.0)), 2)
        end = round(float(utt.get("end", start)), 2)
        segments.append(
            {
                "id": f"S{index:02d}",
                "speaker": speaker,
                "start": start,
                "end": end,
                "raw_text": raw_text,
                "text": cleaned_text,
            }
        )
        index += 1

    return segments
