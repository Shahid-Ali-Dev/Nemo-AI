# backend/app/api/chat.py
import json
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.agent_service import run_nemo_agent
from app.services.voice_service import DEFAULT_VOICE, synthesize_speech_base64, transcribe_audio

router = APIRouter(prefix="/api/chat", tags=["chat"])


class ChatMessageIn(BaseModel):
    session_id: str | None = None
    message: str = Field(min_length=1, max_length=2000)
    speak: bool = False


async def _ensure_session(conn, user_id: str, session_id: str | None, first_msg: str) -> str:
    if session_id:
        exists = await conn.fetchval(
            "SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2", session_id, user_id
        )
        if exists:
            return str(exists)

    clean_title = first_msg.strip()[:46] + ("..." if len(first_msg.strip()) > 46 else "")
    row = await conn.fetchrow(
        "INSERT INTO chat_sessions (user_id, title) VALUES ($1, $2) RETURNING id",
        user_id,
        clean_title or "Chat with Nemo",
    )
    return str(row["id"])


@router.get("/sessions")
async def list_sessions(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT s.id, s.title, s.created_at, s.updated_at,
                   (SELECT content FROM chat_messages m WHERE m.session_id = s.id ORDER BY created_at DESC LIMIT 1) AS last_message
            FROM chat_sessions s
            WHERE s.user_id = $1
            ORDER BY s.updated_at DESC
            LIMIT 40
            """,
            user_id,
        )
    return {
        "sessions": [
            {
                "id": str(r["id"]),
                "title": r["title"],
                "last_message": r["last_message"] or "",
                "updated_at": r["updated_at"].isoformat(),
            }
            for r in rows
        ]
    }


@router.post("/sessions")
async def create_session(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "INSERT INTO chat_sessions (user_id, title) VALUES ($1, 'New Conversation') RETURNING id, title, updated_at",
            user_id,
        )
    return {"session": {"id": str(row["id"]), "title": row["title"], "updated_at": row["updated_at"].isoformat()}}


@router.get("/sessions/{session_id}/messages")
async def get_session_messages(session_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        owns = await conn.fetchval(
            "SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2", session_id, user_id
        )
        if not owns:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        rows = await conn.fetch(
            """
            SELECT id, role, content, mood, tool_actions, created_at
            FROM chat_messages
            WHERE session_id = $1
            ORDER BY created_at ASC
            """,
            session_id,
        )
    return {
        "messages": [
            {
                "id": str(r["id"]),
                "role": r["role"],
                "content": r["content"],
                "mood": r["mood"] or "idle",
                "tool_actions": json.loads(r["tool_actions"]) if isinstance(r["tool_actions"], str) else (r["tool_actions"] or []),
                "created_at": r["created_at"].isoformat(),
            }
            for r in rows
        ]
    }


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2", session_id, user_id
        )
    return {"deleted": True}


@router.delete("/sessions")
async def clear_all_sessions(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute("DELETE FROM chat_sessions WHERE user_id = $1", user_id)
    return {"cleared": True}


async def _process_turn(
    user_id: str,
    session_id: str | None,
    text: str,
    speak: bool,
    voice: str | None = None,
) -> dict:
    pool = get_pool()
    async with pool.acquire() as conn:
        active_session = await _ensure_session(conn, user_id, session_id, text)

        # Update generic title on first message
        msg_count = await conn.fetchval(
            "SELECT COUNT(*) FROM chat_messages WHERE session_id = $1", active_session
        )
        if msg_count == 0:
            clean_title = text.strip()[:46] + ("..." if len(text.strip()) > 46 else "")
            await conn.execute(
                "UPDATE chat_sessions SET title = $2, updated_at = NOW() WHERE id = $1",
                active_session,
                clean_title,
            )

        await conn.execute(
            "INSERT INTO chat_messages (session_id, role, content) VALUES ($1, 'user', $2)",
            active_session,
            text,
        )

        agent_out = await run_nemo_agent(conn, user_id, active_session, text)

        saved_msg = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, mood, tool_actions)
            VALUES ($1, 'assistant', $2, $3, $4::jsonb)
            RETURNING id, created_at
            """,
            active_session,
            agent_out["reply"],
            agent_out["mood"],
            json.dumps(agent_out["tool_actions"]),
        )
        await conn.execute(
            "UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1", active_session
        )

    selected_voice = voice if voice in {"en-US-AvaNeural", "en-IN-NeerjaExpressiveNeural"} else DEFAULT_VOICE
    audio_b64 = await synthesize_speech_base64(agent_out["reply"], voice=selected_voice) if speak else None

    return {
        "session_id": active_session,
        "transcript": text,
        "message": {
            "id": str(saved_msg["id"]),
            "role": "assistant",
            "content": agent_out["reply"],
            "mood": agent_out["mood"],
            "tool_actions": agent_out["tool_actions"],
            "follow_ups": agent_out.get("follow_ups", []),
            "created_at": saved_msg["created_at"].isoformat(),
        },
        "did_mutate_finance": agent_out["did_mutate_finance"],
        "audio_base64": audio_b64,
    }


@router.post("/message")
async def send_chat_message(
    payload: ChatMessageIn,
    user_id: str = Depends(get_current_user_id),
):
    return await _process_turn(user_id, payload.session_id, payload.message.strip(), payload.speak)


@router.post("/voice")
async def send_voice_message(
    session_id: str | None = Form(None),
    speak: bool = Form(True),
    voice: str | None = Form(None),
    audio: UploadFile = File(...),
    user_id: str = Depends(get_current_user_id),
):
    audio_bytes = await audio.read()
    transcript = await transcribe_audio(audio_bytes, audio.filename or "chat.m4a")
    if not transcript:
        raise HTTPException(status_code=400, detail="Couldn't hear that clearly. Tap the mic and try again.")
    return await _process_turn(user_id, session_id or None, transcript, speak, voice=voice)