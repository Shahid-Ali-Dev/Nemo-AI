# backend/app/services/voice_service.py
import base64
import re
import edge_tts
from groq import AsyncGroq
from app.core.config import settings

groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)
DEFAULT_VOICE = "en-US-AnaNeural"  # Cute, cheerful Nemo mascot voice

VOICE_PROFILES: dict[str, dict[str, str]] = {
    "en-US-AnaNeural": {
        "label": "Cute Nemo",
        "rate": "+8%",
        "pitch": "+8Hz",
    },
    "en-GB-MaisieNeural": {
        "label": "Peppy UK",
        "rate": "+6%",
        "pitch": "+6Hz",
    },
    "en-US-AvaNeural": {
        "label": "Warm US",
        "rate": "+5%",
        "pitch": "+0Hz",
    },
    "en-IN-NeerjaExpressiveNeural": {
        "label": "Warm India",
        "rate": "+5%",
        "pitch": "+0Hz",
    },
}

ALLOWED_VOICES = set(VOICE_PROFILES.keys())


def _clean_phrase(text: str) -> str:
    """Normalizes symbols, currency, and formatting for warm, natural voice playback (0 LLM tokens)."""
    s = text or ""
    # Strip internal JSON key leaks if any
    s = re.sub(r"\b(?:summary|derived_metrics|overall_budget|profile|derived)\.[a-z_]+\b", "", s, flags=re.IGNORECASE)
    # Strip robotic provenance tags
    s = re.sub(
        r"\s*\((?:actual|estimated|calculated|derived|new|from snapshot)[^)]*\)",
        "",
        s,
        flags=re.IGNORECASE,
    )
    # Strip emojis & keycap digits cleanly
    s = re.sub(r"[\u2600-\u27BF\uE000-\uF8FF\U0001F000-\U0001FFFF\u200d\ufe0f\u20e3]+", " ", s)
    # Strip markdown formatting
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"\*([^*]+)\*", r"\1", s)
    s = re.sub(r"__([^_]+)__", r"\1", s)
    # Remove any orphaned asterisks/underscores left after stripping *(actual)* style tags
    s = re.sub(r"\*+", "", s)
    s = re.sub(r"^\s{0,3}#{1,6}\s*", "", s)
    s = re.sub(r"^\s*>\s*", "", s)
    s = re.sub(r"^\s*[-*•]\s+", "", s)
    # Natural currency & symbols for spoken English
    s = re.sub(r"₹\s*([\d,]+(?:\.\d+)?)\s*[kK]\b", r"\1 thousand rupees", s)
    s = re.sub(r"₹\s*([\d,]+(?:\.\d+)?)", r"\1 rupees", s)
    s = re.sub(r"\$\s*([\d,]+(?:\.\d+)?)\s*[kK]\b", r"\1 thousand dollars", s)
    s = re.sub(r"\$\s*([\d,]+(?:\.\d+)?)", r"\1 dollars", s)
    s = re.sub(r"€\s*([\d,]+(?:\.\d+)?)", r"\1 euros", s)
    s = re.sub(r"£\s*([\d,]+(?:\.\d+)?)", r"\1 pounds", s)
    s = s.replace("%", " percent")
    s = s.replace("→", ", ").replace("–", ", ").replace("—", ", ")
    s = s.replace("/mo", " per month").replace("/yr", " per year").replace("/d", " per day")
    s = s.replace("≈", "about ")
    # Tidy whitespace & duplicate punctuation
    s = re.sub(r"\(\s*\)", "", s)
    s = re.sub(r"\s*,\s*,+", ", ", s)
    s = re.sub(r"\s+([.,!?])", r"\1", s)
    s = re.sub(r"\s{2,}", " ", s)
    return s.strip(" ,;")


def strip_markdown_for_tts(text: str, max_chars: int = 380) -> str:
    """
    Zero-token conversational condenser for TTS playback.
    Skips dense markdown tables and picks the headline, key takeaway/tip, and next step
    so Nemo speaks naturally like a human companion instead of reading a spreadsheet.
    """
    raw = text or ""
    # Remove fenced code blocks
    raw = re.sub(r"```[\s\S]*?```", "", raw)

    headline_lines: list[str] = []
    tip_lines: list[str] = []
    bullet_lines: list[str] = []
    table_count = 0
    in_table = False

    for line in raw.splitlines():
        stripped = line.strip()
        if not stripped or re.match(r"^[-*_]{3,}$", stripped):
            in_table = False
            continue

        # Detect markdown table rows & skip reading them cell-by-cell
        if stripped.startswith("|") or stripped.count("|") >= 2:
            if not in_table:
                table_count += 1
                in_table = True
            continue
        in_table = False

        if stripped.startswith(">"):
            cleaned = _clean_phrase(stripped)
            if cleaned:
                tip_lines.append(cleaned)
        elif re.match(r"^#{1,6}\s+", stripped):
            # Skip decorative section headers in speech
            continue
        elif re.match(r"^[-*•]\s+", stripped):
            cleaned = _clean_phrase(stripped)
            if cleaned and len(cleaned) <= 130:
                bullet_lines.append(cleaned)
        else:
            cleaned = _clean_phrase(stripped)
            if cleaned and not cleaned.lower().startswith("numbers are calculated"):
                headline_lines.append(cleaned)

    chosen: list[str] = []
    # 1. Start with the main headline / opening sentence
    if headline_lines:
        chosen.append(headline_lines[0])
    # 2. If there's a table but no long narrative, briefly acknowledge it naturally
    if table_count > 0 and len(" ".join(chosen)) < 110:
        chosen.append("I've put the full breakdown in a table on your screen.")
    # 3. Add up to 2 short highlight bullets when helpful
    if len(bullet_lines) > 0 and len(" ".join(chosen)) < 200:
        for b in bullet_lines[:2]:
            if len(" ".join(chosen)) + len(b) < max_chars - 80:
                chosen.append(b)
    # 4. Include the key Tip / Heads up takeaway
    if tip_lines:
        chosen.append(tip_lines[0])
    # 5. End with the final next-step prompt if different from headline
    if len(headline_lines) > 1:
        tail = headline_lines[-1]
        if tail not in chosen and len(" ".join(chosen)) + len(tail) <= max_chars + 40:
            chosen.append(tail)

    joined = ". ".join(p.rstrip(".!?") if not p.endswith(("?", "!")) else p for p in chosen if p)
    # Avoid double punctuation after '?' or '!'
    joined = re.sub(r"([?!])\.\s*", r"\1 ", joined)
    joined = re.sub(r"\s{2,}", " ", joined).strip()

    if len(joined) > max_chars:
        cut = joined[:max_chars]
        last_stop = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
        joined = cut[: last_stop + 1].strip() if last_stop > 120 else cut.rsplit(" ", 1)[0].strip() + "."

    return joined


async def transcribe_audio(audio_bytes: bytes, filename: str = "recording.m4a") -> str:
    if not audio_bytes:
        return ""
    transcription = await groq_client.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model="whisper-large-v3-turbo",
        response_format="text",
        prompt="Personal finance conversation in English or Hinglish: rupees, dollars, euros, pounds, salary, freelance, rent, groceries, Zomato, Swiggy, Uber, EMI, loan, savings, Netflix, Spotify, subscriptions, budget.",
    )
    return str(transcription).strip()


async def synthesize_speech_base64(
    text: str,
    voice: str = DEFAULT_VOICE,
    max_chars: int = 320,
) -> str | None:
    cleaned = strip_markdown_for_tts(text, max_chars=max_chars)
    if not cleaned:
        return None
    profile = VOICE_PROFILES.get(voice) or VOICE_PROFILES[DEFAULT_VOICE]
    selected_voice = voice if voice in VOICE_PROFILES else DEFAULT_VOICE
    try:
        communicate = edge_tts.Communicate(
            cleaned,
            voice=selected_voice,
            rate=profile["rate"],
            pitch=profile["pitch"],
        )
        audio_chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.append(chunk["data"])
        if not audio_chunks:
            return None
        return base64.b64encode(b"".join(audio_chunks)).decode("utf-8")
    except Exception:
        # Mobile falls back gracefully to expo-speech if Edge TTS is unreachable
        return None
