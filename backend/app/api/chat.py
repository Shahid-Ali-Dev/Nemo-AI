# backend/app/api/chat.py
import asyncio
import json
import logging
import re
import uuid
import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.agent_service import run_nemo_agent
from app.api.documents import clean_doc_summary, format_doc_display_name
from app.services.cloudinary_service import is_cloudinary_configured, upload_bytes_to_cloudinary
from app.services.pdf_service import analyze_chat_attachment
from app.services.voice_service import (
    ALLOWED_VOICES,
    DEFAULT_VOICE,
    synthesize_speech_base64,
    transcribe_audio,
)

logger = logging.getLogger("nemo.chat")
router = APIRouter(prefix="/api/chat", tags=["chat"])


def _ensure_uuid(value: str, label: str = "message ID") -> str:
    try:
        return str(uuid.UUID(str(value)))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {label}. Please wait for the message to finish saving and try again.",
        )


class ChatMessageIn(BaseModel):
    session_id: str | None = None
    message: str = Field(min_length=1, max_length=2000)
    speak: bool = False


class ChatMessageEditIn(BaseModel):
    content: str = Field(min_length=1, max_length=2000)
    speak: bool = False


class ChatSessionRenameIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)


class UndoActionIn(BaseModel):
    action_index: int = Field(ge=0)


def _strip_markdown_preview(text: str | None) -> str:
    """Turn stored Markdown chat replies into crisp single-line plain-text previews."""
    if not text:
        return ""
    s = str(text)
    # Remove markdown table separator lines
    s = re.sub(r"(?m)^\|?[\s:\-|]{3,}\|?\s*$", " ", s)
    # Remove blockquote / heading markers and list prefixes
    s = re.sub(r"(?m)^\s*(?:>{1,3}|#{1,6}|[-*•]|\d+[.)])\s+", "", s)
    # Unwrap bold, italic, inline code, links
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"(\*\*|__|`|\*)", "", s)
    # Replace table pipes with subtle separators
    s = s.replace("|", " · ")
    # Collapse whitespace and trim stray leading/trailing separators
    s = re.sub(r"\s+", " ", s).strip(" ·-")
    return s


async def _ensure_session(conn, user_id: str, session_id: str | None, first_msg: str) -> str:
    if session_id:
        exists = await conn.fetchval(
            "SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2", session_id, user_id
        )
        if exists:
            return str(exists)

    clean_first = _strip_markdown_preview(first_msg)
    clean_title = clean_first[:46] + ("..." if len(clean_first) > 46 else "")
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
                "title": _strip_markdown_preview(r["title"]) or "Chat with Nemo",
                "last_message": _strip_markdown_preview(r["last_message"]),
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
            SELECT id, role, content, mood, tool_actions, attachments, follow_ups, created_at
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
                "attachments": json.loads(r["attachments"]) if isinstance(r["attachments"], str) else (r["attachments"] or []),
                "follow_ups": json.loads(r["follow_ups"]) if isinstance(r["follow_ups"], str) else (r["follow_ups"] or []),
                "created_at": r["created_at"].isoformat(),
            }
            for r in rows
        ]
    }


@router.patch("/sessions/{session_id}")
async def rename_session(
    session_id: str,
    payload: ChatSessionRenameIn,
    user_id: str = Depends(get_current_user_id),
):
    clean = payload.title.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Title cannot be empty.")
    pool = get_pool()
    async with pool.acquire() as conn:
        updated = await conn.fetchrow(
            """
            UPDATE chat_sessions
            SET title = $3, updated_at = NOW()
            WHERE id = $1 AND user_id = $2
            RETURNING id, title, updated_at
            """,
            session_id,
            user_id,
            clean,
        )
    if not updated:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {
        "session": {
            "id": str(updated["id"]),
            "title": updated["title"],
            "updated_at": updated["updated_at"].isoformat(),
        }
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
    attachments: list[dict] | None = None,
    agent_input_override: str | None = None,
    fast_voice: bool = False,
) -> dict:
    att_list = attachments or []
    pool = get_pool()
    async with pool.acquire() as conn:
        active_session = await _ensure_session(conn, user_id, session_id, text)

        # Update generic title on first message
        msg_count = await conn.fetchval(
            "SELECT COUNT(*) FROM chat_messages WHERE session_id = $1", active_session
        )
        if msg_count == 0:
            clean_first = _strip_markdown_preview(text)
            clean_title = clean_first[:46] + ("..." if len(clean_first) > 46 else "")
            await conn.execute(
                "UPDATE chat_sessions SET title = $2, updated_at = NOW() WHERE id = $1",
                active_session,
                clean_title or "Chat with Nemo",
            )

        user_row = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, attachments)
            VALUES ($1, 'user', $2, $3::jsonb)
            RETURNING id, created_at
            """,
            active_session,
            text,
            json.dumps(att_list),
        )

        agent_out = await run_nemo_agent(
            conn,
            user_id,
            active_session,
            agent_input_override if agent_input_override else text,
            fast_voice=fast_voice,
        )

        saved_msg = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, mood, tool_actions, follow_ups)
            VALUES ($1, 'assistant', $2, $3, $4::jsonb, $5::jsonb)
            RETURNING id, created_at
            """,
            active_session,
            agent_out["reply"],
            agent_out["mood"],
            json.dumps(agent_out["tool_actions"]),
            json.dumps(agent_out.get("follow_ups", [])),
        )
        await conn.execute(
            "UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1", active_session
        )

    selected_voice = voice if voice in ALLOWED_VOICES else DEFAULT_VOICE
    audio_b64 = (
        await synthesize_speech_base64(
            agent_out["reply"],
            voice=selected_voice,
            max_chars=240 if fast_voice else 360,
        )
        if speak
        else None
    )

    return {
        "session_id": active_session,
        "transcript": text,
        "user_message": {
            "id": str(user_row["id"]),
            "role": "user",
            "content": text,
            "attachments": att_list,
            "created_at": user_row["created_at"].isoformat(),
        },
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
    transcript_override: str | None = Form(None),
    fast_voice: bool = Form(True),
    audio: UploadFile | None = File(None),
    user_id: str = Depends(get_current_user_id),
):
    transcript = (transcript_override or "").strip()
    if not transcript:
        if audio is None:
            raise HTTPException(status_code=400, detail="Couldn't hear that clearly. Tap the mic and try again.")
        audio_bytes = await audio.read()
        transcript = await transcribe_audio(audio_bytes, audio.filename or "chat.m4a")
    if not transcript:
        raise HTTPException(status_code=400, detail="Couldn't hear that clearly. Tap the mic and try again.")
    return await _process_turn(
        user_id,
        session_id or None,
        transcript,
        speak,
        voice=voice,
        fast_voice=fast_voice,
    )


ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/gif"}


@router.post("/upload")
async def send_attachment_message(
    file: UploadFile = File(...),
    message: str = Form(""),
    session_id: str | None = Form(None),
    speak: bool = Form(False),
    voice: str | None = Form(None),
    user_id: str = Depends(get_current_user_id),
):
    filename = file.filename or "attachment"
    raw_mime = (file.content_type or "").lower()
    if not raw_mime:
        if filename.lower().endswith(".pdf"):
            raw_mime = "application/pdf"
        elif filename.lower().endswith((".png",)):
            raw_mime = "image/png"
        elif filename.lower().endswith((".webp",)):
            raw_mime = "image/webp"
        else:
            raw_mime = "image/jpeg"

    if raw_mime != "application/pdf" and raw_mime not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Please upload an image (JPG, PNG, WebP) or a PDF document.",
        )

    file_bytes = await file.read()
    if not file_bytes or len(file_bytes) < 32:
        raise HTTPException(status_code=400, detail="The attached file appears to be empty.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds the 10 MB limit.")

    display_text = message.strip() or (
        f"Analyze this {'PDF document' if raw_mime == 'application/pdf' else 'image'} ({filename}) and tell me the key details."
    )

    # 1. Analyze with Gemini Vision / PDF reader
    try:
        extracted = await asyncio.to_thread(
            analyze_chat_attachment,
            file_bytes,
            raw_mime,
            filename,
            message.strip(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not read attachment: {str(exc)[:140]}")

    # 2. Persist file to Cloudinary if configured
    is_image = raw_mime.startswith("image/")
    attachment_meta = {
        "original_name": filename,
        "mime_type": raw_mime,
        "size": len(file_bytes),
        "resource_type": "image" if is_image else "raw",
        "url": "",
        "public_id": "",
        "storage": "ephemeral",
    }

    if is_cloudinary_configured():
        try:
            uploaded = await upload_bytes_to_cloudinary(
                file_bytes,
                filename=filename,
                mime_type=raw_mime,
                folder=f"nemo_ai/{user_id}/chat",
            )
            attachment_meta = uploaded
            pool = get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO uploaded_documents (
                        user_id, purpose, original_name, mime_type, file_size,
                        cloudinary_url, cloudinary_public_id, resource_type, summary
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    """,
                    user_id,
                    "chat_receipt" if is_image else "chat_document",
                    uploaded["original_name"],
                    uploaded["mime_type"],
                    uploaded["size"],
                    uploaded["url"],
                    uploaded["public_id"],
                    uploaded["resource_type"],
                    clean_doc_summary(extracted)[:220],
                )
        except Exception as exc:
            logger.warning("Chat attachment Cloudinary upload failed: %s", exc)

    agent_prompt = (
        f"[USER ATTACHED {'IMAGE' if is_image else 'PDF'}: {filename}]\n"
        f"EXTRACTED FACTS FROM ATTACHMENT:\n{extracted}\n\n"
        f"USER MESSAGE: {display_text}\n\n"
        f"Answer directly using these exact attachment details alongside the user's live financial snapshot. "
        f"If the user asked to log it as an expense/income (or if it's clearly a receipt/payment and they want it recorded), "
        f"use `log_transaction` only if requested; otherwise summarize clearly and offer to log it for them with 1 tap."
    )

    return await _process_turn(
        user_id,
        session_id or None,
        display_text,
        speak,
        voice=voice,
        attachments=[attachment_meta],
        agent_input_override=agent_prompt,
    )


class AskSavedDocIn(BaseModel):
    session_id: str | None = None
    document_id: str
    message: str = ""
    speak: bool = False
    voice: str | None = None


@router.post("/ask-saved-document")
async def ask_saved_document(
    payload: AskSavedDocIn,
    user_id: str = Depends(get_current_user_id),
):
    """Ask Nemo about an already-saved document without re-uploading or duplicating it."""
    doc_id = _ensure_uuid(payload.document_id, "document ID")
    pool = get_pool()
    async with pool.acquire() as conn:
        doc_row = await conn.fetchrow(
            """
            SELECT id, purpose, original_name, mime_type, file_size,
                   cloudinary_url, cloudinary_public_id, resource_type, summary, created_at
            FROM uploaded_documents
            WHERE id = $1 AND user_id = $2
            """,
            doc_id,
            user_id,
        )
    if not doc_row:
        raise HTTPException(status_code=404, detail="Saved document not found.")

    raw_mime = (doc_row["mime_type"] or "application/pdf").lower()
    is_image = raw_mime.startswith("image/") or doc_row["resource_type"] == "image"
    display_name = format_doc_display_name(
        doc_row["original_name"], doc_row["purpose"], doc_row["summary"], doc_row["created_at"]
    )
    user_prompt = (payload.message or "").strip()
    display_text = user_prompt or (
        f"Analyze this {'image' if is_image else 'PDF document'} ({display_name}) and tell me the key details."
    )

    # Read actual document bytes from the existing cloud URL so Nemo inspects the real file
    extracted = ""
    cloud_url = (doc_row["cloudinary_url"] or "").strip()
    if cloud_url:
        try:
            async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
                dl = await client.get(cloud_url)
            if dl.status_code == 200 and dl.content and len(dl.content) >= 32:
                extracted = await asyncio.to_thread(
                    analyze_chat_attachment,
                    dl.content,
                    raw_mime,
                    display_name,
                    user_prompt,
                )
        except Exception as exc:
            logger.warning("Saved document live read failed for %s: %s", doc_id, str(exc)[:140])

    if not extracted:
        extracted = clean_doc_summary(doc_row["summary"]) or (
            f"Saved document titled '{display_name}' ({raw_mime})."
        )

    # Reuse the exact existing Cloudinary asset — zero duplicate uploads or DB rows
    attachment_meta = {
        "id": str(doc_row["id"]),
        "original_name": display_name,
        "mime_type": raw_mime,
        "size": int(doc_row["file_size"] or 0),
        "resource_type": doc_row["resource_type"] or ("image" if is_image else "raw"),
        "url": cloud_url,
        "public_id": doc_row["cloudinary_public_id"] or "",
        "storage": "cloudinary",
    }

    agent_prompt = (
        f"[USER ATTACHED SAVED {'IMAGE' if is_image else 'PDF'}: {display_name}]\n"
        f"EXTRACTED FACTS FROM ATTACHMENT:\n{extracted}\n\n"
        f"USER MESSAGE: {display_text}\n\n"
        f"Answer directly using these exact attachment details alongside the user's live financial snapshot. "
        f"If the user asked to log it as an expense/income, use `log_transaction`; otherwise answer clearly and concisely."
    )

    return await _process_turn(
        user_id,
        payload.session_id or None,
        display_text,
        payload.speak,
        voice=payload.voice,
        attachments=[attachment_meta],
        agent_input_override=agent_prompt,
    )


@router.post("/messages/{message_id}/regenerate")
async def regenerate_message(
    message_id: str,
    speak: bool = False,
    voice: str | None = None,
    user_id: str = Depends(get_current_user_id),
):
    """Deletes the selected assistant reply (and newer replies in the branch) and generates a fresh answer."""
    message_id = _ensure_uuid(message_id)
    pool = get_pool()
    async with pool.acquire() as conn:
        target = await conn.fetchrow(
            """
            SELECT m.id, m.session_id, m.role, m.content, m.created_at
            FROM chat_messages m
            JOIN chat_sessions s ON s.id = m.session_id
            WHERE m.id = $1 AND s.user_id = $2
            """,
            message_id,
            user_id,
        )
        if not target:
            raise HTTPException(status_code=404, detail="Message not found.")
        if target["role"] != "assistant":
            raise HTTPException(status_code=400, detail="Only Nemo replies can be regenerated.")

        session_id = str(target["session_id"])
        trigger_user = await conn.fetchrow(
            """
            SELECT id, content, created_at
            FROM chat_messages
            WHERE session_id = $1 AND role = 'user' AND created_at <= $2
            ORDER BY created_at DESC
            LIMIT 1
            """,
            target["session_id"],
            target["created_at"],
        )
        if not trigger_user:
            raise HTTPException(status_code=400, detail="Could not locate the prompt to regenerate.")

        removed_rows = await conn.fetch(
            """
            DELETE FROM chat_messages
            WHERE session_id = $1 AND created_at >= $2
            RETURNING id
            """,
            target["session_id"],
            target["created_at"],
        )
        removed_ids = [str(r["id"]) for r in removed_rows]

        agent_out = await run_nemo_agent(conn, user_id, session_id, trigger_user["content"])
        saved_msg = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, mood, tool_actions, follow_ups)
            VALUES ($1, 'assistant', $2, $3, $4::jsonb, $5::jsonb)
            RETURNING id, created_at
            """,
            target["session_id"],
            agent_out["reply"],
            agent_out["mood"],
            json.dumps(agent_out["tool_actions"]),
            json.dumps(agent_out.get("follow_ups", [])),
        )
        await conn.execute(
            "UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1", target["session_id"]
        )

    selected_voice = voice if voice in ALLOWED_VOICES else DEFAULT_VOICE
    audio_b64 = (
        await synthesize_speech_base64(
            agent_out["reply"],
            voice=selected_voice,
            max_chars=360,
        )
        if speak
        else None
    )

    return {
        "session_id": session_id,
        "removed_ids": removed_ids,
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


@router.put("/messages/{message_id}")
async def edit_user_message(
    message_id: str,
    payload: ChatMessageEditIn,
    user_id: str = Depends(get_current_user_id),
):
    """Edits a user message, trims subsequent messages in the branch, and generates a fresh Nemo reply."""
    message_id = _ensure_uuid(message_id)
    clean_text = payload.content.strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    pool = get_pool()
    async with pool.acquire() as conn:
        target = await conn.fetchrow(
            """
            SELECT m.id, m.session_id, m.role, m.attachments, m.created_at
            FROM chat_messages m
            JOIN chat_sessions s ON s.id = m.session_id
            WHERE m.id = $1 AND s.user_id = $2
            """,
            message_id,
            user_id,
        )
        if not target:
            raise HTTPException(status_code=404, detail="Message not found.")
        if target["role"] != "user":
            raise HTTPException(status_code=400, detail="Only your own messages can be edited.")

        session_id = str(target["session_id"])
        removed_rows = await conn.fetch(
            """
            DELETE FROM chat_messages
            WHERE session_id = $1 AND created_at > $2
            RETURNING id
            """,
            target["session_id"],
            target["created_at"],
        )
        removed_ids = [str(r["id"]) for r in removed_rows]

        updated_user = await conn.fetchrow(
            """
            UPDATE chat_messages
            SET content = $2
            WHERE id = $1
            RETURNING id, content, attachments, created_at
            """,
            target["id"],
            clean_text,
        )

        # If this was the first message, keep the session title in sync
        earliest_id = await conn.fetchval(
            "SELECT id FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 1",
            target["session_id"],
        )
        if earliest_id == target["id"]:
            clean_title = clean_text[:46] + ("..." if len(clean_text) > 46 else "")
            await conn.execute(
                "UPDATE chat_sessions SET title = $2, updated_at = NOW() WHERE id = $1",
                target["session_id"],
                clean_title,
            )

        agent_out = await run_nemo_agent(conn, user_id, session_id, clean_text)
        saved_msg = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, mood, tool_actions, follow_ups)
            VALUES ($1, 'assistant', $2, $3, $4::jsonb, $5::jsonb)
            RETURNING id, created_at
            """,
            target["session_id"],
            agent_out["reply"],
            agent_out["mood"],
            json.dumps(agent_out["tool_actions"]),
            json.dumps(agent_out.get("follow_ups", [])),
        )
        await conn.execute(
            "UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1", target["session_id"]
        )

    att_raw = updated_user["attachments"]
    att_parsed = json.loads(att_raw) if isinstance(att_raw, str) else (att_raw or [])
    return {
        "session_id": session_id,
        "removed_ids": removed_ids,
        "user_message": {
            "id": str(updated_user["id"]),
            "role": "user",
            "content": updated_user["content"],
            "attachments": att_parsed,
            "created_at": updated_user["created_at"].isoformat(),
        },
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
    }


@router.post("/messages/{message_id}/edit")
async def edit_user_message_multipart(
    message_id: str,
    content: str = Form(""),
    keep_attachment: bool = Form(True),
    file: UploadFile | None = File(None),
    user_id: str = Depends(get_current_user_id),
):
    """Edits a user message AND optionally adds, replaces, or removes its image/PDF attachment."""
    message_id = _ensure_uuid(message_id)
    clean_text = content.strip()
    new_att: dict | None = None
    extracted_note = ""

    if file is not None and file.filename:
        filename = file.filename or "attachment"
        raw_mime = (file.content_type or "").lower()
        if not raw_mime:
            if filename.lower().endswith(".pdf"):
                raw_mime = "application/pdf"
            elif filename.lower().endswith(".png"):
                raw_mime = "image/png"
            elif filename.lower().endswith(".webp"):
                raw_mime = "image/webp"
            else:
                raw_mime = "image/jpeg"

        if raw_mime != "application/pdf" and raw_mime not in ALLOWED_IMAGE_TYPES:
            raise HTTPException(
                status_code=400,
                detail="Please upload an image (JPG, PNG, WebP) or a PDF document.",
            )

        file_bytes = await file.read()
        if not file_bytes or len(file_bytes) < 32:
            raise HTTPException(status_code=400, detail="The attached file appears to be empty.")
        if len(file_bytes) > 10 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="File exceeds the 10 MB limit.")

        if not clean_text:
            clean_text = (
                f"Analyze this {'PDF document' if raw_mime == 'application/pdf' else 'image'} ({filename}) and tell me the key details."
            )

        try:
            extracted_note = await asyncio.to_thread(
                analyze_chat_attachment,
                file_bytes,
                raw_mime,
                filename,
                clean_text,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Could not read attachment: {str(exc)[:140]}")

        is_image = raw_mime.startswith("image/")
        new_att = {
            "original_name": filename,
            "mime_type": raw_mime,
            "size": len(file_bytes),
            "resource_type": "image" if is_image else "raw",
            "url": "",
            "public_id": "",
            "storage": "ephemeral",
        }
        if is_cloudinary_configured():
            try:
                uploaded = await upload_bytes_to_cloudinary(
                    file_bytes,
                    filename=filename,
                    mime_type=raw_mime,
                    folder=f"nemo_ai/{user_id}/chat",
                )
                new_att = uploaded
                pool = get_pool()
                async with pool.acquire() as conn:
                    await conn.execute(
                        """
                        INSERT INTO uploaded_documents (
                            user_id, purpose, original_name, mime_type, file_size,
                            cloudinary_url, cloudinary_public_id, resource_type, summary
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                        """,
                        user_id,
                        "chat_receipt" if is_image else "chat_document",
                        uploaded["original_name"],
                        uploaded["mime_type"],
                        uploaded["size"],
                        uploaded["url"],
                        uploaded["public_id"],
                        uploaded["resource_type"],
                        clean_doc_summary(extracted_note)[:220],
                    )
            except Exception as exc:
                logger.warning("Edited chat attachment Cloudinary upload failed: %s", exc)

    if not clean_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    pool = get_pool()
    async with pool.acquire() as conn:
        target = await conn.fetchrow(
            """
            SELECT m.id, m.session_id, m.role, m.attachments, m.created_at
            FROM chat_messages m
            JOIN chat_sessions s ON s.id = m.session_id
            WHERE m.id = $1 AND s.user_id = $2
            """,
            message_id,
            user_id,
        )
        if not target:
            raise HTTPException(status_code=404, detail="Message not found.")
        if target["role"] != "user":
            raise HTTPException(status_code=400, detail="Only your own messages can be edited.")

        existing_att = (
            json.loads(target["attachments"])
            if isinstance(target["attachments"], str)
            else (target["attachments"] or [])
        )
        if new_att is not None:
            final_attachments = [new_att]
        elif keep_attachment:
            final_attachments = existing_att
        else:
            final_attachments = []

        session_id = str(target["session_id"])
        removed_rows = await conn.fetch(
            "DELETE FROM chat_messages WHERE session_id = $1 AND created_at > $2 RETURNING id",
            target["session_id"],
            target["created_at"],
        )
        removed_ids = [str(r["id"]) for r in removed_rows]

        updated_user = await conn.fetchrow(
            """
            UPDATE chat_messages
            SET content = $2, attachments = $3::jsonb
            WHERE id = $1
            RETURNING id, content, attachments, created_at
            """,
            target["id"],
            clean_text,
            json.dumps(final_attachments),
        )

        earliest_id = await conn.fetchval(
            "SELECT id FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 1",
            target["session_id"],
        )
        if earliest_id == target["id"]:
            clean_title = clean_text[:46] + ("..." if len(clean_text) > 46 else "")
            await conn.execute(
                "UPDATE chat_sessions SET title = $2, updated_at = NOW() WHERE id = $1",
                target["session_id"],
                clean_title,
            )

        agent_input = clean_text
        if extracted_note and new_att is not None:
            label = "IMAGE" if new_att["mime_type"].startswith("image/") else "PDF"
            agent_input = (
                f"[USER UPDATED ATTACHMENT ({label}: {new_att['original_name']})]\n"
                f"EXTRACTED FACTS FROM ATTACHMENT:\n{extracted_note}\n\n"
                f"USER MESSAGE: {clean_text}\n\n"
                f"Answer directly using these exact attachment details alongside the user's live financial snapshot."
            )

        agent_out = await run_nemo_agent(conn, user_id, session_id, agent_input)
        saved_msg = await conn.fetchrow(
            """
            INSERT INTO chat_messages (session_id, role, content, mood, tool_actions, follow_ups)
            VALUES ($1, 'assistant', $2, $3, $4::jsonb, $5::jsonb)
            RETURNING id, created_at
            """,
            target["session_id"],
            agent_out["reply"],
            agent_out["mood"],
            json.dumps(agent_out["tool_actions"]),
            json.dumps(agent_out.get("follow_ups", [])),
        )
        await conn.execute(
            "UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1", target["session_id"]
        )

    return {
        "session_id": session_id,
        "removed_ids": removed_ids,
        "user_message": {
            "id": str(updated_user["id"]),
            "role": "user",
            "content": updated_user["content"],
            "attachments": final_attachments,
            "created_at": updated_user["created_at"].isoformat(),
        },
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
    }


@router.post("/messages/{message_id}/undo")
async def undo_agent_action(
    message_id: str,
    payload: UndoActionIn,
    user_id: str = Depends(get_current_user_id),
):
    from datetime import date as _date

    message_id = _ensure_uuid(message_id)
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT m.id, m.tool_actions
            FROM chat_messages m
            JOIN chat_sessions s ON s.id = m.session_id
            WHERE m.id = $1 AND s.user_id = $2
            """,
            message_id,
            user_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Message not found.")

        actions = (
            json.loads(row["tool_actions"])
            if isinstance(row["tool_actions"], str)
            else list(row["tool_actions"] or [])
        )
        if payload.action_index >= len(actions):
            raise HTTPException(status_code=400, detail="Action index out of range.")

        act = dict(actions[payload.action_index])
        if act.get("undone"):
            return {"undone": True, "tool_actions": actions, "already_undone": True}

        tool = act.get("tool")
        meta = act.get("undo_meta") or {}

        async with conn.transaction():
            if tool == "log_transaction" and act.get("entity_id"):
                await conn.execute(
                    "DELETE FROM transactions WHERE id = $1 AND user_id = $2",
                    act["entity_id"],
                    user_id,
                )
            elif meta.get("kind") == "restore_transaction":
                try:
                    parsed_dt = _date.fromisoformat(str(meta.get("txn_date", ""))[:10])
                except ValueError:
                    parsed_dt = _date.today()
                await conn.execute(
                    """
                    INSERT INTO transactions
                        (user_id, type, amount, category, description, txn_date, source, is_actual, is_recurring)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8)
                    """,
                    user_id,
                    "income" if meta.get("type") == "income" else "expense",
                    abs(float(meta.get("amount", 0))),
                    str(meta.get("category") or "Other"),
                    str(meta.get("description") or ""),
                    parsed_dt,
                    str(meta.get("source") or "ai_agent"),
                    bool(meta.get("is_recurring", False)),
                )
            elif meta.get("kind") == "budget":
                prev_limit = meta.get("prev_limit")
                if prev_limit is None:
                    await conn.execute(
                        "DELETE FROM budgets WHERE id = $1 AND user_id = $2",
                        meta["id"],
                        user_id,
                    )
                else:
                    await conn.execute(
                        "UPDATE budgets SET monthly_limit = $3 WHERE id = $1 AND user_id = $2",
                        meta["id"],
                        user_id,
                        float(prev_limit),
                    )
            elif meta.get("kind") == "goal":
                if not meta.get("existed"):
                    await conn.execute(
                        "DELETE FROM savings_goals WHERE id = $1 AND user_id = $2",
                        meta["id"],
                        user_id,
                    )
                else:
                    await conn.execute(
                        "UPDATE savings_goals SET target_amount = $3, current_amount = $4 WHERE id = $1 AND user_id = $2",
                        meta["id"],
                        user_id,
                        float(meta["prev_target"]),
                        float(meta["prev_current"]),
                    )
            elif meta.get("kind") == "profile":
                allowed = {
                    "monthly_income",
                    "additional_income",
                    "current_savings",
                    "existing_debt",
                    "monthly_debt_repayment",
                    "occupation",
                    "pay_frequency",
                }
                field = meta.get("field")
                if field not in allowed:
                    raise HTTPException(status_code=400, detail="Cannot undo this profile field.")
                await conn.execute(
                    f"UPDATE financial_profiles SET {field} = $2, updated_at = NOW() WHERE user_id = $1",
                    user_id,
                    meta.get("prev_value"),
                )
            else:
                raise HTTPException(status_code=400, detail="This action cannot be undone.")

            act["undone"] = True
            if not str(act.get("title", "")).startswith("Undid:"):
                act["title"] = f"Undid: {act.get('title', 'Action')}"
            actions[payload.action_index] = act

            await conn.execute(
                "UPDATE chat_messages SET tool_actions = $2::jsonb WHERE id = $1",
                message_id,
                json.dumps(actions),
            )

    return {"undone": True, "tool_actions": actions, "did_mutate_finance": True}