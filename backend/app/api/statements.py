# backend/app/api/statements.py
import asyncio
import logging
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from app.core.security import get_optional_user_id
from app.db.database import get_pool
from app.services.cloudinary_service import is_cloudinary_configured, upload_bytes_to_cloudinary
from app.services.pdf_service import parse_bank_statement_pdf

logger = logging.getLogger("nemo.statements")
router = APIRouter(prefix="/api/statements", tags=["statements"])


@router.post("/parse")
async def parse_statement(
    file: UploadFile = File(...),
    user_id: str | None = Depends(get_optional_user_id),
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a PDF (.pdf) bank statement.")

    pdf_bytes = await file.read()
    try:
        # Run synchronous Gemini SDK call off the event loop
        result = await asyncio.to_thread(parse_bank_statement_pdf, pdf_bytes)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not analyze statement right now: {str(e)[:120]}",
        )

    # Persist statement PDF to Cloudinary when configured and user is signed in
    document_meta = None
    if user_id and is_cloudinary_configured():
        try:
            uploaded = await upload_bytes_to_cloudinary(
                pdf_bytes,
                filename=file.filename,
                mime_type="application/pdf",
                folder=f"nemo_ai/{user_id}/statements",
            )
            summary = (
                f"{result.get('bank_name', 'Bank Statement')} · "
                f"{result.get('statement_period', '')} · "
                f"{result.get('summary', {}).get('transaction_count', 0)} txns"
            ).strip(" ·")
            pool = get_pool()
            async with pool.acquire() as conn:
                doc_row = await conn.fetchrow(
                    """
                    INSERT INTO uploaded_documents (
                        user_id, purpose, original_name, mime_type, file_size,
                        cloudinary_url, cloudinary_public_id, resource_type, summary
                    ) VALUES ($1, 'statement', $2, 'application/pdf', $3, $4, $5, $6, $7)
                    RETURNING id, created_at
                    """,
                    user_id,
                    uploaded["original_name"],
                    uploaded["size"],
                    uploaded["url"],
                    uploaded["public_id"],
                    uploaded["resource_type"],
                    summary,
                )
            document_meta = {
                "id": str(doc_row["id"]),
                "url": uploaded["url"],
                "original_name": uploaded["original_name"],
                "size": uploaded["size"],
                "resource_type": uploaded["resource_type"],
                "storage": "cloudinary",
                "created_at": doc_row["created_at"].isoformat(),
            }
        except Exception as exc:
            logger.warning("Statement parsed OK, but Cloudinary archive failed: %s", exc)

    result["document"] = document_meta
    return result
