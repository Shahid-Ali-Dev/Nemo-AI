# backend/app/api/auth.py
import logging
import secrets
from datetime import datetime, timezone
import asyncpg
import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field
from app.core.config import settings
from app.core.security import (
    create_access_token,
    get_current_user_id,
    get_optional_user_id,
    hash_password,
    verify_password,
)
from app.db.database import get_pool
from app.services.demo_seed_service import seed_guest_demo_data
from app.services.email_service import (
    issue_email_code,
    send_deletion_cancelled_email,
    send_password_changed_email,
    send_password_reset_email,
    send_verification_email,
    verify_email_code,
)

logger = logging.getLogger("nemo.auth")
router = APIRouter(prefix="/api/auth", tags=["auth"])

USER_SELECT_COLS = (
    "id, email, full_name, currency, onboarding_completed, onboarding_step, "
    "is_guest, email_verified, has_password, auth_provider, "
    "deletion_requested_at, deletion_scheduled_for"
)


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=100)
    currency: str = "INR"


class VerifyEmailRequest(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=12)


class ResendVerificationRequest(BaseModel):
    email: EmailStr


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=12)
    new_password: str = Field(min_length=6, max_length=100)


class SetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=6, max_length=100)
    current_password: str | None = None


class GoogleAuthRequest(BaseModel):
    id_token: str | None = None
    access_token: str | None = None
    currency: str = "INR"


class GuestAuthRequest(BaseModel):
    currency: str = "INR"
    seed_demo: bool = True


def serialize_user(row) -> dict:
    keys = set(row.keys())
    del_req = row["deletion_requested_at"] if "deletion_requested_at" in keys else None
    del_sched = row["deletion_scheduled_for"] if "deletion_scheduled_for" in keys else None
    return {
        "id": str(row["id"]),
        "email": row["email"],
        "full_name": row["full_name"],
        "currency": row["currency"],
        "onboarding_completed": row["onboarding_completed"],
        "onboarding_step": row["onboarding_step"],
        "is_guest": bool(row["is_guest"]) if "is_guest" in keys else False,
        "email_verified": bool(row["email_verified"]) if "email_verified" in keys else True,
        "has_password": bool(row["has_password"]) if "has_password" in keys else True,
        "auth_provider": (row["auth_provider"] or "email") if "auth_provider" in keys else "email",
        "deletion_requested_at": del_req.isoformat() if del_req else None,
        "deletion_scheduled_for": del_sched.isoformat() if del_sched else None,
    }


async def purge_expired_deletions(pool: asyncpg.Pool) -> int:
    """Permanently delete accounts whose scheduled deletion grace period has passed."""
    try:
        async with pool.acquire() as conn:
            deleted_rows = await conn.fetch(
                """
                DELETE FROM users
                WHERE deletion_scheduled_for IS NOT NULL
                  AND deletion_scheduled_for <= NOW()
                RETURNING id, email
                """
            )
            if deleted_rows:
                logger.info("Purged %d account(s) past deletion grace period.", len(deleted_rows))
            return len(deleted_rows)
    except Exception as exc:
        logger.warning("Failed to purge expired deletions: %s", str(exc)[:180])
        return 0


async def _maybe_restore_scheduled_deletion(conn: asyncpg.Connection, user_row) -> tuple[object, bool]:
    """If a user logs in during their grace period, cancel the deletion and notify them."""
    scheduled = user_row["deletion_scheduled_for"]
    if not scheduled:
        return user_row, False

    now = datetime.now(timezone.utc)
    if scheduled <= now:
        await conn.execute("DELETE FROM users WHERE id = $1", user_row["id"])
        raise HTTPException(
            status_code=401,
            detail="This account's deletion period has ended and the account was permanently deleted.",
        )

    restored = await conn.fetchrow(
        f"""
        UPDATE users
        SET deletion_requested_at = NULL,
            deletion_scheduled_for = NULL,
            updated_at = NOW()
        WHERE id = $1
        RETURNING {USER_SELECT_COLS}
        """,
        user_row["id"],
    )
    await send_deletion_cancelled_email(restored["email"], restored["full_name"])
    return restored, True


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest):
    pool = get_pool()
    email = payload.email.lower().strip()
    clean_name = payload.full_name.strip()
    currency = (payload.currency or "INR").upper()[:5]

    async with pool.acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT id, email_verified, is_guest FROM users WHERE email = $1",
            email,
        )
        if existing and bool(existing["email_verified"]):
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists. Please log in instead.",
            )

        if existing and not bool(existing["email_verified"]):
            # Allow re-registering an abandoned unverified signup cleanly
            user_id = existing["id"]
            await conn.execute(
                """
                UPDATE users
                SET password_hash = $2,
                    full_name = $3,
                    currency = $4,
                    has_password = TRUE,
                    auth_provider = 'email',
                    updated_at = NOW()
                WHERE id = $1
                """,
                user_id,
                hash_password(payload.password),
                clean_name,
                currency,
            )
        else:
            async with conn.transaction():
                user = await conn.fetchrow(
                    """
                    INSERT INTO users (
                        email, password_hash, full_name, currency,
                        is_guest, email_verified, has_password, auth_provider
                    )
                    VALUES ($1, $2, $3, $4, FALSE, FALSE, TRUE, 'email')
                    RETURNING id
                    """,
                    email,
                    hash_password(payload.password),
                    clean_name,
                    currency,
                )
                user_id = user["id"]
                await conn.execute(
                    "INSERT INTO financial_profiles (user_id) VALUES ($1)", user_id
                )
                await conn.execute(
                    "INSERT INTO notification_prefs (user_id) VALUES ($1)", user_id
                )

        code = await issue_email_code(
            conn,
            email=email,
            purpose="verify_email",
            user_id=str(user_id),
            enforce_cooldown=True,
        )

    await send_verification_email(email, clean_name, code)
    return {
        "requires_verification": True,
        "email": email,
        "resend_cooldown_seconds": int(settings.EMAIL_CODE_RESEND_SECONDS),
        "message": f"We sent a 6-digit verification code to {email}.",
    }


@router.post("/verify-email")
async def verify_email(payload: VerifyEmailRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        user_row = await conn.fetchrow(
            f"SELECT {USER_SELECT_COLS} FROM users WHERE email = $1",
            email,
        )
        if not user_row:
            raise HTTPException(status_code=404, detail="No pending account found for this email.")

        if bool(user_row["email_verified"]):
            token = create_access_token(str(user_row["id"]))
            return {"access_token": token, "user": serialize_user(user_row), "already_verified": True}

        await verify_email_code(conn, email=email, purpose="verify_email", code=payload.code)

        verified = await conn.fetchrow(
            f"""
            UPDATE users
            SET email_verified = TRUE, updated_at = NOW()
            WHERE id = $1
            RETURNING {USER_SELECT_COLS}
            """,
            user_row["id"],
        )

    token = create_access_token(str(verified["id"]))
    return {"access_token": token, "user": serialize_user(verified)}


@router.post("/resend-verification")
async def resend_verification(payload: ResendVerificationRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            "SELECT id, full_name, email_verified FROM users WHERE email = $1",
            email,
        )
        if not user:
            return {
                "sent": True,
                "resend_cooldown_seconds": int(settings.EMAIL_CODE_RESEND_SECONDS),
                "message": "If a pending account exists for this email, a new code has been sent.",
            }
        if bool(user["email_verified"]):
            raise HTTPException(
                status_code=400,
                detail="This email is already verified. Please log in.",
            )
        code = await issue_email_code(
            conn,
            email=email,
            purpose="verify_email",
            user_id=str(user["id"]),
            enforce_cooldown=True,
        )

    await send_verification_email(email, user["full_name"], code)
    return {
        "sent": True,
        "resend_cooldown_seconds": int(settings.EMAIL_CODE_RESEND_SECONDS),
        "message": f"Sent a fresh verification code to {email}.",
    }


@router.post("/login")
async def login(payload: LoginRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            f"SELECT password_hash, {USER_SELECT_COLS} FROM users WHERE email = $1",
            email,
        )

        if not user:
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        if not bool(user["has_password"]):
            raise HTTPException(
                status_code=401,
                detail="This account uses Google Sign-In. Continue with Google or tap Forgot password? to set a password.",
            )

        if not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        if not bool(user["email_verified"]):
            return JSONResponse(
                status_code=403,
                content={
                    "detail": "Please verify your email address before logging in.",
                    "code": "email_not_verified",
                    "email": email,
                },
            )

        user, deletion_cancelled = await _maybe_restore_scheduled_deletion(conn, user)

    token = create_access_token(str(user["id"]))
    return {
        "access_token": token,
        "user": serialize_user(user),
        "deletion_cancelled": deletion_cancelled,
    }


@router.post("/forgot-password")
async def forgot_password(payload: ForgotPasswordRequest):
    """Send a password reset/setup code if a non-guest account exists (anti-enumeration safe)."""
    pool = get_pool()
    email = payload.email.lower().strip()
    generic_msg = "If an account exists for this email, we've sent a 6-digit reset code."

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            "SELECT id, full_name, is_guest FROM users WHERE email = $1",
            email,
        )
        if not user or bool(user["is_guest"]):
            return {
                "sent": True,
                "resend_cooldown_seconds": int(settings.EMAIL_CODE_RESEND_SECONDS),
                "message": generic_msg,
            }

        code = await issue_email_code(
            conn,
            email=email,
            purpose="reset_password",
            user_id=str(user["id"]),
            enforce_cooldown=False,
        )

    if code:
        await send_password_reset_email(email, user["full_name"], code)

    return {
        "sent": True,
        "resend_cooldown_seconds": int(settings.EMAIL_CODE_RESEND_SECONDS),
        "message": generic_msg,
    }


@router.post("/reset-password")
async def reset_password(payload: ResetPasswordRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            "SELECT id, full_name, is_guest FROM users WHERE email = $1",
            email,
        )
        if not user or bool(user["is_guest"]):
            raise HTTPException(status_code=400, detail="Invalid or expired reset code.")

        await verify_email_code(conn, email=email, purpose="reset_password", code=payload.code)

        await conn.execute(
            """
            UPDATE users
            SET password_hash = $2,
                has_password = TRUE,
                email_verified = TRUE,
                updated_at = NOW()
            WHERE id = $1
            """,
            user["id"],
            hash_password(payload.new_password),
        )

    await send_password_changed_email(email, user["full_name"])
    return {
        "reset": True,
        "message": "Password updated! You can now log in with your new password.",
    }


@router.post("/set-password")
async def set_or_change_password(
    payload: SetPasswordRequest,
    user_id: str = Depends(get_current_user_id),
):
    """Lets Google-only users set a password, or password users update their existing password."""
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            f"SELECT password_hash, {USER_SELECT_COLS} FROM users WHERE id = $1",
            user_id,
        )
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if bool(user["is_guest"]):
            raise HTTPException(
                status_code=400,
                detail="Connect Google or create an account before setting a password.",
            )

        if bool(user["has_password"]):
            if not payload.current_password:
                raise HTTPException(
                    status_code=400,
                    detail="Enter your current password to set a new one.",
                )
            if not verify_password(payload.current_password, user["password_hash"]):
                raise HTTPException(
                    status_code=401,
                    detail="Current password is incorrect.",
                )

        updated = await conn.fetchrow(
            f"""
            UPDATE users
            SET password_hash = $2,
                has_password = TRUE,
                updated_at = NOW()
            WHERE id = $1
            RETURNING {USER_SELECT_COLS}
            """,
            user_id,
            hash_password(payload.new_password),
        )

    await send_password_changed_email(updated["email"], updated["full_name"])
    return {
        "saved": True,
        "user": serialize_user(updated),
        "message": "Password saved successfully.",
    }


@router.post("/guest", status_code=status.HTTP_201_CREATED)
async def create_guest_account(payload: GuestAuthRequest = GuestAuthRequest()):
    """Instantly provisions an isolated guest/demo account that stays local to the device token until linked with Google."""
    pool = get_pool()
    guest_slug = secrets.token_hex(6)
    guest_email = f"guest-{guest_slug}@guest.nemoai.local"
    random_pw_hash = hash_password(secrets.token_urlsafe(32))
    currency = (payload.currency or "INR").upper()[:5]

    async with pool.acquire() as conn:
        async with conn.transaction():
            user = await conn.fetchrow(
                f"""
                INSERT INTO users (
                    email, password_hash, full_name, currency,
                    onboarding_completed, onboarding_step,
                    is_guest, email_verified, has_password, auth_provider
                )
                VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE, FALSE, 'guest')
                RETURNING {USER_SELECT_COLS}
                """,
                guest_email,
                random_pw_hash,
                "Guest Explorer" if payload.seed_demo else "Guest",
                currency,
                bool(payload.seed_demo),
                5 if payload.seed_demo else 0,
            )
            await conn.execute(
                "INSERT INTO financial_profiles (user_id) VALUES ($1)", user["id"]
            )
            await conn.execute(
                "INSERT INTO notification_prefs (user_id) VALUES ($1)", user["id"]
            )
            if payload.seed_demo:
                await seed_guest_demo_data(conn, user["id"])

    token = create_access_token(str(user["id"]))
    return {"access_token": token, "user": serialize_user(user)}


@router.post("/google")
async def google_auth(
    payload: GoogleAuthRequest,
    current_user_id: str | None = Depends(get_optional_user_id),
):
    if not payload.id_token and not payload.access_token:
        raise HTTPException(status_code=400, detail="Missing Google authentication token.")

    allowed_ids = {
        cid.strip()
        for cid in (settings.GOOGLE_CLIENT_IDS or "").split(",")
        if cid.strip()
    }

    email: str | None = None
    full_name: str = ""

    async with httpx.AsyncClient(timeout=10.0) as client:
        if payload.id_token:
            res = await client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": payload.id_token},
            )
            if res.status_code != 200:
                raise HTTPException(status_code=401, detail="Invalid or expired Google ID token.")
            info = res.json()
            if str(info.get("email_verified", "")).lower() != "true":
                raise HTTPException(status_code=401, detail="Google account email is not verified.")
            if allowed_ids and info.get("aud") not in allowed_ids:
                raise HTTPException(status_code=401, detail="Google token audience does not match this app.")
            email = (info.get("email") or "").lower().strip()
            full_name = (info.get("name") or info.get("given_name") or "").strip()
        elif payload.access_token:
            res = await client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {payload.access_token}"},
            )
            if res.status_code != 200:
                raise HTTPException(status_code=401, detail="Invalid or expired Google access token.")
            info = res.json()
            if not info.get("email_verified", False):
                raise HTTPException(status_code=401, detail="Google account email is not verified.")
            email = (info.get("email") or "").lower().strip()
            full_name = (info.get("name") or info.get("given_name") or "").strip()

    if not email:
        raise HTTPException(status_code=401, detail="Could not retrieve email from Google.")
    if not full_name:
        full_name = email.split("@")[0].replace(".", " ").title()[:80]

    pool = get_pool()
    is_new_user = False
    linked_guest = False
    already_exists = False
    deletion_cancelled = False

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            f"SELECT {USER_SELECT_COLS} FROM users WHERE email = $1",
            email,
        )
        if user:
            if current_user_id and str(user["id"]) != str(current_user_id):
                already_exists = True
            # Google proves email ownership — mark verified if previously unverified
            if not bool(user["email_verified"]):
                user = await conn.fetchrow(
                    f"""
                    UPDATE users
                    SET email_verified = TRUE, updated_at = NOW()
                    WHERE id = $1
                    RETURNING {USER_SELECT_COLS}
                    """,
                    user["id"],
                )
            user, deletion_cancelled = await _maybe_restore_scheduled_deletion(conn, user)
        else:
            guest_row = None
            if current_user_id:
                guest_row = await conn.fetchrow(
                    "SELECT id, is_guest FROM users WHERE id = $1",
                    current_user_id,
                )
            if guest_row and bool(guest_row["is_guest"]):
                linked_guest = True
                user = await conn.fetchrow(
                    f"""
                    UPDATE users
                    SET email = $2,
                        full_name = $3,
                        is_guest = FALSE,
                        email_verified = TRUE,
                        auth_provider = 'google',
                        updated_at = NOW()
                    WHERE id = $1
                    RETURNING {USER_SELECT_COLS}
                    """,
                    guest_row["id"],
                    email,
                    full_name[:80],
                )
            else:
                is_new_user = True
                random_pw_hash = hash_password(secrets.token_urlsafe(32))
                async with conn.transaction():
                    user = await conn.fetchrow(
                        f"""
                        INSERT INTO users (
                            email, password_hash, full_name, currency,
                            is_guest, email_verified, has_password, auth_provider
                        )
                        VALUES ($1, $2, $3, $4, FALSE, TRUE, FALSE, 'google')
                        RETURNING {USER_SELECT_COLS}
                        """,
                        email,
                        random_pw_hash,
                        full_name[:80],
                        (payload.currency or "INR").upper()[:5],
                    )
                    await conn.execute("INSERT INTO financial_profiles (user_id) VALUES ($1)", user["id"])
                    await conn.execute("INSERT INTO notification_prefs (user_id) VALUES ($1)", user["id"])

    token = create_access_token(str(user["id"]))
    return {
        "access_token": token,
        "user": serialize_user(user),
        "is_new_user": is_new_user,
        "linked_guest": linked_guest,
        "already_exists": already_exists,
        "deletion_cancelled": deletion_cancelled,
    }


@router.get("/me")
async def get_me(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            f"SELECT {USER_SELECT_COLS} FROM users WHERE id = $1",
            user_id,
        )
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"user": serialize_user(user)}
