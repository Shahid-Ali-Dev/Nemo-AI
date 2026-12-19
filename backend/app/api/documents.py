# backend/app/api/documents.py
from fastapi import APIRouter, Depends, HTTPException, Query
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.cloudinary_service import delete_from_cloudinary, is_cloudinary_configured

router = APIRouter(prefix="/api/documents", tags=["documents"])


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
        "documents": [
            {
                "id": str(r["id"]),
                "purpose": r["purpose"],
                "original_name": r["original_name"],
                "mime_type": r["mime_type"],
                "file_size": int(r["file_size"] or 0),
                "url": r["cloudinary_url"],
                "public_id": r["cloudinary_public_id"],
                "resource_type": r["resource_type"],
                "summary": r["summary"] or "",
                "created_at": r["created_at"].isoformat(),
            }
            for r in rows
        ],
    }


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
