# backend/app/services/voice_service.py
import base64
import edge_tts
from groq import AsyncGroq
from app.core.config import settings

groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)
DEFAULT_VOICE = "en-US-AvaNeural"  # Warm, crisp; swap to "en-IN-NeerjaExpressiveNeural" for Indian English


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
    cleaned = text.strip()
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