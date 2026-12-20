# backend/app/api/documents.py
import asyncio
import logging
import re
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.cloudinary_service import (
    delete_from_cloudinary,
    is_cloudinary_configured,
    upload_bytes_to_cloudinary,
)
from app.services.pdf_service import analyze_chat_attachment

logger = logging.getLogger("nemo.documents")
router = APIRouter(prefix="/api/documents", tags=["documents"])

_UUID_STEM_RE = re.compile(
    r"^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,32}|img[_-]?\d{6,}|file[_-]?\d{6,})$",
    re.IGNORECASE,
)


def is_opaque_filename(name: str | None) -> bool:
    if not name or not name.strip():
        return True
    stem = re.sub(r"\.[a-zA-Z0-9]{1,8}$", "", name.strip())
    return bool(_UUID_STEM_RE.match(stem))


def clean_doc_summary(raw: str | None) -> str:
    """Remove raw Markdown syntax and 'Unknown ·' placeholders from saved document summaries."""
    if not raw:
        return ""
    s = str(raw).replace("\r\n", "\n").replace("\r", "\n")
    # Remove markdown bold/italic/code/headings
    s = re.sub(r"(\*\*|__|`|\*)", "", s)
    # Remove leading bullet markers across lines or inline " - " field dividers
    s = re.sub(r"(?m)^\s*[-•]\s+", "", s)
    s = re.sub(r"\s+-\s+(?=[A-Z][a-zA-Z /]+:)", " · ", s)
    s = re.sub(r"\n+", " · ", s)
    # Drop meaningless "Unknown ·" prefix from parsed bank statements
    s = re.sub(r"^(?:unknown|n/a|none)\s*[·\-]\s*", "", s, flags=re.IGNORECASE)
    # Strip verbose label boilerplate when present
    s = re.sub(r"\bDocument type:\s*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\bMerchant\s*/\s*sender\s*/\s*bank name:\s*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\bTotal amount and currency:\s*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"(?:\s*·\s*){2,}", " · ", s)
    s = re.sub(r"\s{2,}", " ", s).strip(" ·-,")
    return s[:200]


def format_doc_display_name(
    original_name: str | None,
    purpose: str,
    summary: str | None,
    created_at=None,
) -> str:
    """Return a clean human-readable document title (fixes UUID cache filenames on mobile)."""
    raw_name = (original_name or "").strip()
    if raw_name and not is_opaque_filename(raw_name):
        # Tidy underscores/multiple spaces while preserving extension
        m = re.match(r"^(.*?)(\.[a-zA-Z0-9]{1,8})?$", raw_name)
        stem = (m.group(1) if m else raw_name).replace("_", " ").strip()
        ext = (m.group(2) if m else "") or ""
        stem = re.sub(r"\s{2,}", " ", stem)
        # Strip leading millisecond upload timestamp prefix if present (e.g. "1766230000000 ")
        stem = re.sub(r"^\d{11,15}\s+", "", stem).strip()
        if stem:
            return f"{stem}{ext}"

    cleaned_sum = clean_doc_summary(summary)
    date_tag = created_at.strftime("%b %d") if created_at and hasattr(created_at, "strftime") else ""

    if purpose == "statement":
        # Try to extract period like "October 2026 - November 2026"
        period_match = re.search(
            r"([A-Za-z]+\s+\d{4}\s*[-–]\s*[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{4})",
            cleaned_sum,
        )
        if period_match:
            return f"Bank Statement · {period_match.group(1)}"
        return f"Bank Statement{f' ({date_tag})' if date_tag else ''}"

    if purpose == "chat_receipt":
        return f"Receipt{f' · {date_tag}' if date_tag else ''}"

    return f"PDF Document{f' · {date_tag}' if date_tag else ''}"


def _serialize_doc(r) -> dict:
    clean_sum = clean_doc_summary(r["summary"])
    display_name = format_doc_display_name(
        r["original_name"], r["purpose"], r["summary"], r["created_at"]
    )
    return {
        "id": str(r["id"]),
        "purpose": r["purpose"],
        "original_name": display_name,
        "raw_filename": r["original_name"],
        "mime_type": r["mime_type"],
        "file_size": int(r["file_size"] or 0),
        "url": r["cloudinary_url"],
        "public_id": r["cloudinary_public_id"],
        "resource_type": r["resource_type"],
        "summary": clean_sum,
        "created_at": r["created_at"].isoformat(),
    }


@router.get("/status")
async def storage_status():
    return {"cloudinary_configured": is_cloudinary_configured()}


@router.get("")
async def list_documents(
    purpose: str | None = Query(default=None),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        if purpose in ("statement", "chat_receipt", "chat_document"):
            rows = await conn.fetch(
                """
                SELECT id, purpose, original_name, mime_type, file_size,
                       cloudinary_url, cloudinary_public_id, resource_type, summary, created_at
                FROM uploaded_documents
                WHERE user_id = $1 AND purpose = $2
                ORDER BY created_at DESC
                LIMIT 60
                """,
                user_id,
                purpose,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT id, purpose, original_name, mime_type, file_size,
                       cloudinary_url, cloudinary_public_id, resource_type, summary, created_at
                FROM uploaded_documents
                WHERE user_id = $1
                ORDER BY created_at DESC
                LIMIT 60
                """,
                user_id,
            )

    return {
        "cloudinary_configured": is_cloudinary_configured(),
        "documents": [_serialize_doc(r) for r in rows],
    }


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    original_filename: str | None = Form(default=None),
    purpose: str | None = Form(default=None),
    user_id: str = Depends(get_current_user_id),
):
    if not is_cloudinary_configured():
        raise HTTPException(
            status_code=503,
            detail="Cloud document storage is not configured on the server yet.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File size must be under 10 MB.")

    mime_type = (file.content_type or "").lower().strip()
    preferred_name = (original_filename or file.filename or "Document").strip()
    if not mime_type or mime_type == "application/octet-stream":
        mime_type = "application/pdf" if preferred_name.lower().endswith(".pdf") else "image/jpeg"

    is_image = mime_type.startswith("image/")
    is_pdf = mime_type == "application/pdf" or preferred_name.lower().endswith(".pdf")
    if not (is_image or is_pdf):
        raise HTTPException(status_code=400, detail="Upload a PDF document or an image (JPG, PNG, WebP).")

    if purpose in ("statement", "chat_receipt", "chat_document"):
        resolved_purpose = purpose
    else:
        resolved_purpose = "chat_receipt" if is_image else "chat_document"

    folder = f"nemo_ai/{user_id}/{'statements' if resolved_purpose == 'statement' else 'documents'}"
    uploaded = await upload_bytes_to_cloudinary(
        file_bytes,
        filename=preferred_name,
        mime_type=mime_type,
        folder=folder,
    )

    # Extract a short clean summary (best-effort, never blocks saving the doc)
    summary_text = ""
    try:
        raw_extracted = await asyncio.to_thread(analyze_chat_attachment, file_bytes, mime_type, preferred_name)
        summary_text = clean_doc_summary(raw_extracted)[:220]
    except Exception as exc:
        logger.warning("Doc uploaded OK, summary extraction skipped: %s", str(exc)[:140])

    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO uploaded_documents (
                user_id, purpose, original_name, mime_type, file_size,
                cloudinary_url, cloudinary_public_id, resource_type, summary
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id, purpose, original_name, mime_type, file_size,
                      cloudinary_url, cloudinary_public_id, resource_type, summary, created_at
            """,
            user_id,
            resolved_purpose,
            preferred_name[:120],
            uploaded["mime_type"],
            uploaded["size"],
            uploaded["url"],
            uploaded["public_id"],
            uploaded["resource_type"],
            summary_text,
        )

    return {"document": _serialize_doc(row)}


@router.delete("/{doc_id}")
async def delete_document(doc_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            DELETE FROM uploaded_documents
            WHERE id = $1 AND user_id = $2
            RETURNING cloudinary_public_id, resource_type
            """,
            doc_id,
            user_id,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Document not found.")

    try:
        await delete_from_cloudinary(row["cloudinary_public_id"], row["resource_type"])
    except Exception:
        pass
    return {"deleted": True}
