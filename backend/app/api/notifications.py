# backend/app/api/notifications.py
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.core.security import get_current_user_id
from app.db.database import get_pool

router = APIRouter(prefix="/api/settings", tags=["settings"])


class NotificationPrefsIn(BaseModel):
    budget_reminders: bool = True
    savings_reminders: bool = True
    spending_alerts: bool = True
    monthly_summary: bool = True
    spending_alert_threshold: int = Field(default=80, ge=50, le=100)


class ProfileUpdateIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=80)
    currency: str = Field(default="INR", min_length=3, max_length=5)
    convert_amounts: bool = False
    fx_rate: float | None = Field(default=None, gt=0, le=10000)


@router.get("/notifications")
async def get_notification_prefs(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT * FROM notification_prefs WHERE user_id = $1", user_id)
    if not row:
        return NotificationPrefsIn().model_dump()
    return {
        "budget_reminders": bool(row["budget_reminders"]),
        "savings_reminders": bool(row["savings_reminders"]),
        "spending_alerts": bool(row["spending_alerts"]),
        "monthly_summary": bool(row["monthly_summary"]),
        "spending_alert_threshold": int(row["spending_alert_threshold"]),
    }


@router.put("/notifications")
async def update_notification_prefs(
    payload: NotificationPrefsIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO notification_prefs
                (user_id, budget_reminders, savings_reminders, spending_alerts, monthly_summary, spending_alert_threshold, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, NOW())
            ON CONFLICT (user_id) DO UPDATE SET
                budget_reminders = EXCLUDED.budget_reminders,
                savings_reminders = EXCLUDED.savings_reminders,
                spending_alerts = EXCLUDED.spending_alerts,
                monthly_summary = EXCLUDED.monthly_summary,
                spending_alert_threshold = EXCLUDED.spending_alert_threshold,
                updated_at = NOW()
            """,
            user_id,
            payload.budget_reminders,
            payload.savings_reminders,
            payload.spending_alerts,
            payload.monthly_summary,
            payload.spending_alert_threshold,
        )
    return {"saved": True, **payload.model_dump()}


@router.put("/profile")
async def update_profile(
    payload: ProfileUpdateIn,
    user_id: str = Depends(get_current_user_id),
):
    new_curr = payload.currency.upper()
    pool = get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            old_curr = await conn.fetchval("SELECT currency FROM users WHERE id = $1", user_id)
            if not old_curr:
                raise HTTPException(status_code=404, detail="User not found.")

            should_convert = (
                payload.convert_amounts
                and payload.fx_rate is not None
                and payload.fx_rate > 0
                and old_curr.upper() != new_curr
            )
            if should_convert:
                rate = float(payload.fx_rate)
                prof = await conn.fetchrow(
                    "SELECT estimated_expenses FROM financial_profiles WHERE user_id = $1",
                    user_id,
                )
                if prof:
                    raw_est = prof["estimated_expenses"]
                    est_map = json.loads(raw_est) if isinstance(raw_est, str) else (raw_est or {})
                    scaled_est = {
                        k: round(float(v) * rate, 2)
                        for k, v in est_map.items()
                        if v is not None
                    }
                    await conn.execute(
                        """
                        UPDATE financial_profiles
                        SET monthly_income = ROUND((monthly_income * $2)::numeric, 2),
                            additional_income = ROUND((additional_income * $2)::numeric, 2),
                            current_savings = ROUND((current_savings * $2)::numeric, 2),
                            existing_debt = ROUND((existing_debt * $2)::numeric, 2),
                            monthly_debt_repayment = ROUND((monthly_debt_repayment * $2)::numeric, 2),
                            other_commitments = ROUND((other_commitments * $2)::numeric, 2),
                            estimated_expenses = $3::jsonb,
                            updated_at = NOW()
                        WHERE user_id = $1
                        """,
                        user_id,
                        rate,
                        json.dumps(scaled_est),
                    )
                await conn.execute(
                    "UPDATE transactions SET amount = ROUND((amount * $2)::numeric, 2) WHERE user_id = $1",
                    user_id,
                    rate,
                )
                await conn.execute(
                    "UPDATE budgets SET monthly_limit = ROUND((monthly_limit * $2)::numeric, 2) WHERE user_id = $1",
                    user_id,
                    rate,
                )
                await conn.execute(
                    """
                    UPDATE savings_goals
                    SET target_amount = GREATEST(ROUND((target_amount * $2)::numeric, 2), 1),
                        current_amount = ROUND((current_amount * $2)::numeric, 2)
                    WHERE user_id = $1
                    """,
                    user_id,
                    rate,
                )

            row = await conn.fetchrow(
                """
                UPDATE users SET full_name = $2, currency = $3, updated_at = NOW()
                WHERE id = $1
                RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
                """,
                user_id,
                payload.full_name.strip(),
                new_curr,
            )
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return {
        "converted": should_convert,
        "user": {
            "id": str(row["id"]),
            "email": row["email"],
            "full_name": row["full_name"],
            "currency": row["currency"],
            "onboarding_completed": row["onboarding_completed"],
            "onboarding_step": row["onboarding_step"],
            "is_guest": bool(row["is_guest"]),
        }
    }


@router.delete("/account")
async def delete_account(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute("DELETE FROM users WHERE id = $1", user_id)
    return {"deleted": True}