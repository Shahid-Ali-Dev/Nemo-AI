# backend/app/api/onboarding.py
import json
from datetime import date
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.llm_service import extract_onboarding_step
from app.services.voice_service import ALLOWED_VOICES, DEFAULT_VOICE, synthesize_speech_base64, transcribe_audio

MAX_AUDIO_BYTES = 10 * 1024 * 1024

router = APIRouter(prefix="/api/onboarding", tags=["onboarding"])


class StatementTxnIn(BaseModel):
    txn_date: str
    description: str
    amount: float
    type: str
    category: str
    is_recurring: bool = False


class OnboardingSaveRequest(BaseModel):
    full_name: str | None = None
    currency: str | None = None
    age_range: str | None = None
    employment_status: str | None = None
    occupation: str | None = None
    monthly_income: float = 0
    primary_income_source: str | None = None
    additional_income: float = 0
    pay_frequency: str = "monthly"
    estimated_expenses: dict[str, float] = Field(default_factory=dict)
    current_savings: float = 0
    existing_debt: float = 0
    monthly_debt_repayment: float = 0
    other_commitments: float = 0
    financial_goals: list[str] = Field(default_factory=list)
    financial_challenges: list[str] = Field(default_factory=list)
    statement_transactions: list[StatementTxnIn] = Field(default_factory=list)
    onboarding_step: int = 5
    complete: bool = True


@router.post("/voice-step")
async def onboarding_voice_step(
    step_index: int = Form(...),
    current_draft: str = Form("{}"),
    transcript_override: str | None = Form(None),
    voice: str | None = Form(None),
    skip_tts: bool = Form(False),
    audio: UploadFile | None = File(None),
):
    transcript = (transcript_override or "").strip()
    if not transcript and audio is not None:
        audio_bytes = await audio.read()
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Audio file exceeds the 10 MB limit.")
        transcript = await transcribe_audio(audio_bytes, audio.filename or "step.m4a")

    if not transcript:
        raise HTTPException(status_code=400, detail="I didn't catch any speech. Tap the mic and try again.")

    try:
        draft_dict = json.loads(current_draft)
    except json.JSONDecodeError:
        draft_dict = {}

    selected_voice = voice if voice in ALLOWED_VOICES else DEFAULT_VOICE
    ai_result = await extract_onboarding_step(step_index, transcript, draft_dict)
    audio_b64 = (
        None
        if skip_tts
        else await synthesize_speech_base64(ai_result["nemo_reply"], voice=selected_voice)
    )

    return {
        "transcript": transcript,
        "extracted": ai_result["extracted"],
        "nemo_reply": ai_result["nemo_reply"],
        "mood": ai_result["mood"],
        "step_complete": ai_result["step_complete"],
        "missing_fields": ai_result.get("missing_fields", []),
        "audio_base64": audio_b64,
    }


@router.post("/save")
async def save_onboarding(
    payload: OnboardingSaveRequest,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    month_key = date.today().strftime("%Y-%m")
    statement_uploaded = len(payload.statement_transactions) > 0

    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                UPDATE users
                SET full_name = COALESCE($2, full_name),
                    currency = COALESCE($3, currency),
                    onboarding_step = $4,
                    onboarding_completed = $5,
                    updated_at = NOW()
                WHERE id = $1
                """,
                user_id,
                payload.full_name,
                payload.currency,
                payload.onboarding_step,
                payload.complete,
            )

            await conn.execute(
                """
                INSERT INTO financial_profiles (
                    user_id, age_range, employment_status, occupation,
                    monthly_income, primary_income_source, additional_income, pay_frequency,
                    estimated_expenses, current_savings, existing_debt,
                    monthly_debt_repayment, other_commitments,
                    financial_goals, financial_challenges, statement_uploaded, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, NOW()
                )
                ON CONFLICT (user_id) DO UPDATE SET
                    age_range = COALESCE(NULLIF(EXCLUDED.age_range, ''), financial_profiles.age_range),
                    employment_status = COALESCE(NULLIF(EXCLUDED.employment_status, ''), financial_profiles.employment_status),
                    occupation = COALESCE(NULLIF(EXCLUDED.occupation, ''), financial_profiles.occupation),
                    monthly_income = EXCLUDED.monthly_income,
                    primary_income_source = COALESCE(NULLIF(EXCLUDED.primary_income_source, ''), financial_profiles.primary_income_source),
                    additional_income = EXCLUDED.additional_income,
                    pay_frequency = COALESCE(NULLIF(EXCLUDED.pay_frequency, ''), financial_profiles.pay_frequency),
                    estimated_expenses = EXCLUDED.estimated_expenses,
                    current_savings = EXCLUDED.current_savings,
                    existing_debt = EXCLUDED.existing_debt,
                    monthly_debt_repayment = EXCLUDED.monthly_debt_repayment,
                    other_commitments = EXCLUDED.other_commitments,
                    financial_goals = CASE
                        WHEN jsonb_array_length(EXCLUDED.financial_goals) > 0 THEN EXCLUDED.financial_goals
                        ELSE financial_profiles.financial_goals
                    END,
                    financial_challenges = CASE
                        WHEN jsonb_array_length(EXCLUDED.financial_challenges) > 0 THEN EXCLUDED.financial_challenges
                        ELSE financial_profiles.financial_challenges
                    END,
                    statement_uploaded = financial_profiles.statement_uploaded OR EXCLUDED.statement_uploaded,
                    updated_at = NOW()
                """,
                user_id,
                payload.age_range,
                payload.employment_status,
                payload.occupation,
                payload.monthly_income,
                payload.primary_income_source,
                payload.additional_income,
                payload.pay_frequency,
                json.dumps(payload.estimated_expenses),
                payload.current_savings,
                payload.existing_debt,
                payload.monthly_debt_repayment,
                payload.other_commitments,
                json.dumps(payload.financial_goals),
                json.dumps(payload.financial_challenges),
                statement_uploaded,
            )

            # Insert reviewed actual bank statement transactions (dedupe so prior months are preserved)
            if statement_uploaded:
                existing_rows = await conn.fetch(
                    """
                    SELECT txn_date, amount, description
                    FROM transactions
                    WHERE user_id = $1
                    """,
                    user_id,
                )
                existing_sigs = {
                    (r["txn_date"].isoformat(), round(float(r["amount"])), (r["description"] or "").lower().strip())
                    for r in existing_rows
                }
                for txn in payload.statement_transactions:
                    try:
                        parsed_date = date.fromisoformat(txn.txn_date[:10])
                    except ValueError:
                        parsed_date = date.today()
                    clean_amt = round(abs(txn.amount), 2)
                    clean_desc = (txn.description or "").strip()[:120]
                    sig = (parsed_date.isoformat(), round(clean_amt), clean_desc.lower())
                    if sig in existing_sigs:
                        continue
                    existing_sigs.add(sig)
                    await conn.execute(
                        """
                        INSERT INTO transactions
                            (user_id, type, amount, category, description, txn_date, source, is_actual, is_recurring)
                        VALUES ($1, $2, $3, $4, $5, $6, 'statement', TRUE, $7)
                        """,
                        user_id,
                        "income" if txn.type == "income" else "expense",
                        clean_amt,
                        txn.category,
                        clean_desc,
                        parsed_date,
                        txn.is_recurring,
                    )

            # Seed initial overall monthly budget from estimated expenses if none exists
            total_est_expense = sum(v for v in payload.estimated_expenses.values() if v and v > 0)
            if total_est_expense > 0:
                await conn.execute(
                    """
                    INSERT INTO budgets (user_id, category, monthly_limit, month_key)
                    VALUES ($1, 'overall', $2, $3)
                    ON CONFLICT (user_id, category, month_key) DO NOTHING
                    """,
                    user_id,
                    total_est_expense,
                    month_key,
                )

            # Seed an initial savings goal from the user's top goal if none exists
            existing_goal = await conn.fetchval(
                "SELECT id FROM savings_goals WHERE user_id = $1 LIMIT 1", user_id
            )
            if not existing_goal and payload.financial_goals:
                user_curr = (
                    payload.currency
                    or await conn.fetchval("SELECT currency FROM users WHERE id = $1", user_id)
                    or "INR"
                ).upper()
                cushion_by_curr = {
                    "INR": 25000,
                    "JPY": 100000,
                    "AED": 5000,
                    "USD": 1000,
                    "EUR": 1000,
                    "GBP": 1000,
                    "CAD": 1000,
                    "AUD": 1000,
                    "SGD": 1000,
                    "CHF": 1000,
                }
                fallback_income = {
                    "INR": 30000,
                    "JPY": 250000,
                    "AED": 8000,
                }.get(user_curr, 2500)
                cushion = cushion_by_curr.get(user_curr, 1000)
                target = max((payload.monthly_income or fallback_income) * 3, payload.current_savings + cushion)
                await conn.execute(
                    """
                    INSERT INTO savings_goals (user_id, name, target_amount, current_amount)
                    VALUES ($1, $2, $3, $4)
                    """,
                    user_id,
                    payload.financial_goals[0],
                    target,
                    payload.current_savings,
                )

        user = await conn.fetchrow(
            "SELECT id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest FROM users WHERE id = $1",
            user_id,
        )

    return {
        "saved": True,
        "user": {
            "id": str(user["id"]),
            "email": user["email"],
            "full_name": user["full_name"],
            "currency": user["currency"],
            "onboarding_completed": user["onboarding_completed"],
            "onboarding_step": user["onboarding_step"],
            "is_guest": bool(user["is_guest"]),
        },
    }


@router.get("/profile")
async def get_onboarding_profile(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT * FROM financial_profiles WHERE user_id = $1", user_id)
    if not row:
        return {"profile": None}
    return {
        "profile": {
            **dict(row),
            "user_id": str(row["user_id"]),
            "monthly_income": float(row["monthly_income"] or 0),
            "additional_income": float(row["additional_income"] or 0),
            "current_savings": float(row["current_savings"] or 0),
            "existing_debt": float(row["existing_debt"] or 0),
            "monthly_debt_repayment": float(row["monthly_debt_repayment"] or 0),
            "other_commitments": float(row["other_commitments"] or 0),
            "estimated_expenses": json.loads(row["estimated_expenses"]) if isinstance(row["estimated_expenses"], str) else row["estimated_expenses"],
            "financial_goals": json.loads(row["financial_goals"]) if isinstance(row["financial_goals"], str) else row["financial_goals"],
            "financial_challenges": json.loads(row["financial_challenges"]) if isinstance(row["financial_challenges"], str) else row["financial_challenges"],
        }
    }