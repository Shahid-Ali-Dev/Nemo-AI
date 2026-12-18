# backend/app/api/statements.py
import asyncio
from fastapi import APIRouter, File, HTTPException, UploadFile
from app.services.pdf_service import parse_bank_statement_pdf

router = APIRouter(prefix="/api/statements", tags=["statements"])


@router.post("/parse")
async def parse_statement(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a PDF (.pdf) bank statement.")

    pdf_bytes = await file.read()
    try:
        # Run synchronous Gemini SDK call off the event loop
        result = await asyncio.to_thread(parse_bank_statement_pdf, pdf_bytes)
        return result
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Could not analyze statement right now: {str(e)[:120]}",
        )