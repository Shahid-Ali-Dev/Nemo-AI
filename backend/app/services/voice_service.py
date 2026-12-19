# backend/app/services/voice_service.py
import base64
import re
import edge_tts
from groq import AsyncGroq
from app.core.config import settings

groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)
DEFAULT_VOICE = "en-US-AvaNeural"  # Warm, crisp; swap to "en-IN-NeerjaExpressiveNeural" for Indian English


def strip_markdown_for_tts(text: str) -> str:
    """Convert Markdown-formatted chat replies into natural spoken text."""
    s = text or ""
    # Remove fenced code blocks
    s = re.sub(r"```[\s\S]*?```", " ", s)
    # Remove inline code backticks
    s = re.sub(r"`([^`]+)`", r"\1", s)
    # Convert markdown table separator rows to nothing
    s = re.sub(r"^\s*\|?[\s:\-|]+\|?\s*$", " ", s, flags=re.MULTILINE)
    # Flatten markdown table rows into readable phrases
    s = re.sub(r"\|", ", ", s)
    # Remove heading markers and blockquote markers
    s = re.sub(r"^\s{0,3}#{1,6}\s*", "", s, flags=re.MULTILINE)
    s = re.sub(r"^\s*>\s*", "", s, flags=re.MULTILINE)
    # Remove horizontal rules
    s = re.sub(r"^\s*[-*_]{3,}\s*$", " ", s, flags=re.MULTILINE)
    # Remove bullet prefixes cleanly
    s = re.sub(r"^\s*[-*•]\s+", "", s, flags=re.MULTILINE)
    # Unwrap bold / italic markers
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"\*([^*]+)\*", r"\1", s)
    s = re.sub(r"__([^_]+)__", r"\1", s)
    # Collapse whitespace and stray commas
    s = re.sub(r",\s*,+", ", ", s)
    s = re.sub(r"\n{2,}", ". ", s)
    s = re.sub(r"\n", ". ", s)
    s = re.sub(r"\s{2,}", " ", s)
    return s.strip()


async def transcribe_audio(audio_bytes: bytes, filename: str = "recording.m4a") -> str:
    if not audio_bytes:
        return ""
    transcription = await groq_client.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model="whisper-large-v3-turbo",
        response_format="text",
        language="en",
        prompt="Personal finance onboarding: rupees, dollars, salary, rent, groceries, EMI, savings, subscriptions.",
    )
    return str(transcription).strip()


async def synthesize_speech_base64(text: str, voice: str = DEFAULT_VOICE) -> str | None:
    cleaned = strip_markdown_for_tts(text)
    if not cleaned:
        return None
    try:
        communicate = edge_tts.Communicate(cleaned, voice=voice, rate="+5%")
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