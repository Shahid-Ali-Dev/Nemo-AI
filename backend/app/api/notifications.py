# backend/app/api/notifications.py
import json
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.api.auth import USER_SELECT_COLS, serialize_user
from app.core.config import settings
from app.core.security import get_current_user_id, verify_password
from app.db.database import get_pool
from app.services.email_service import (
    issue_email_code,
    send_delete_account_code_email,
    send_deletion_cancelled_email,
    send_deletion_scheduled_email,
    verify_email_code,
)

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


class ScheduleDeleteIn(BaseModel):
    password: str | None = None
    code: str | None = None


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
                f"""
                UPDATE users SET full_name = $2, currency = $3, updated_at = NOW()
                WHERE id = $1
                RETURNING {USER_SELECT_COLS}
                """,
                user_id,
                payload.full_name.strip(),
                new_curr,
            )
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return {
        "converted": should_convert,
        "user": serialize_user(row),
    }


@router.post("/account/request-delete-code")
async def request_delete_code(user_id: str = Depends(get_current_user_id)):
    """Sends a 6-digit confirmation code via Brevo for scheduling account deletion."""
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            "SELECT id, email, full_name, is_guest FROM users WHERE id = $1",
            user_id,
        )
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if bool(user["is_guest"]):
            raise HTTPException(
                status_code=400,
                detail="Guest demo accounts can be deleted immediately.",
            )
        code = await issue_email_code(
            conn,
            email=user["email"],
            purpose="delete_account",
            user_id=str(user["id"]),
            enforce_cooldown=True,
        )

    grace_days = int(settings.ACCOUNT_DELETE_GRACE_DAYS or 30)
    await send_delete_account_code_email(user["email"], user["full_name"], code, grace_days)
    return {
        "sent": True,
        "email": user["email"],
        "message": f"Sent a 6-digit confirmation code to {user['email']}.",
    }


@router.post("/account/schedule-deletion")
async def schedule_account_deletion(
    payload: ScheduleDeleteIn,
    user_id: str = Depends(get_current_user_id),
):
    """Schedules account deletion after a 30-day grace period, verified by password or email code."""
    grace_days = int(settings.ACCOUNT_DELETE_GRACE_DAYS or 30)
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            f"SELECT password_hash, {USER_SELECT_COLS} FROM users WHERE id = $1",
            user_id,
        )
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if bool(user["is_guest"]):
            await conn.execute("DELETE FROM users WHERE id = $1", user_id)
            return {"deleted": True, "scheduled": False}

        has_pw = bool(user["has_password"])
        verified = False
        if payload.code and "".join(ch for ch in payload.code if ch.isdigit()):
            await verify_email_code(
                conn,
                email=user["email"],
                purpose="delete_account",
                code=payload.code,
            )
            verified = True
        elif has_pw and payload.password:
            if not verify_password(payload.password, user["password_hash"]):
                raise HTTPException(status_code=401, detail="Incorrect password. Please try again.")
            verified = True

        if not verified:
            msg = (
                "Enter your password (or request an email verification code) to schedule deletion."
                if has_pw
                else "Request and enter the 6-digit email confirmation code to schedule deletion."
            )
            raise HTTPException(status_code=400, detail=msg)

        now = datetime.now(timezone.utc)
        scheduled_for = now + timedelta(days=grace_days)
        updated = await conn.fetchrow(
            f"""
            UPDATE users
            SET deletion_requested_at = $2,
                deletion_scheduled_for = $3,
                updated_at = NOW()
            WHERE id = $1
            RETURNING {USER_SELECT_COLS}
            """,
            user_id,
            now,
            scheduled_for,
        )

    await send_deletion_scheduled_email(
        updated["email"], updated["full_name"], scheduled_for, grace_days
    )
    return {
        "scheduled": True,
        "grace_days": grace_days,
        "deletion_scheduled_for": scheduled_for.isoformat(),
        "user": serialize_user(updated),
        "message": (
            f"Account scheduled for deletion on {scheduled_for.strftime('%b %d, %Y')}. "
            "Log back in anytime before then to restore it."
        ),
    }


@router.post("/account/cancel-deletion")
async def cancel_account_deletion(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        updated = await conn.fetchrow(
            f"""
            UPDATE users
            SET deletion_requested_at = NULL,
                deletion_scheduled_for = NULL,
                updated_at = NOW()
            WHERE id = $1
            RETURNING {USER_SELECT_COLS}
            """,
            user_id,
        )
    if not updated:
        raise HTTPException(status_code=404, detail="User not found.")
    await send_deletion_cancelled_email(updated["email"], updated["full_name"])
    return {
        "cancelled": True,
        "user": serialize_user(updated),
        "message": "Account deletion cancelled. Your data is safe!",
    }


@router.delete("/account")
async def delete_account(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        is_guest = await conn.fetchval("SELECT is_guest FROM users WHERE id = $1", user_id)
        if is_guest is None:
            raise HTTPException(status_code=404, detail="User not found.")
        if not bool(is_guest):
            raise HTTPException(
                status_code=400,
                detail="Please use scheduled account deletion with password or email verification.",
            )
        await conn.execute("DELETE FROM users WHERE id = $1", user_id)
    return {"deleted": True}