# backend/app/api/voice.py
from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel
from app.services.voice_service import DEFAULT_VOICE, synthesize_speech_base64, transcribe_audio

router = APIRouter(prefix="/api/voice", tags=["voice"])


class TTSRequest(BaseModel):
    text: str
    voice: str | None = None


@router.post("/transcribe")
async def transcribe_endpoint(audio: UploadFile = File(...)):
    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio upload.")
    text = await transcribe_audio(audio_bytes, audio.filename or "voice.m4a")
    return {"transcript": text}


@router.post("/tts")
async def tts_endpoint(payload: TTSRequest):
    allowed = {"en-US-AvaNeural", "en-IN-NeerjaExpressiveNeural"}
    selected = payload.voice if payload.voice in allowed else DEFAULT_VOICE
    audio_b64 = await synthesize_speech_base64(payload.text, voice=selected)
    return {"audio_base64": audio_b64}