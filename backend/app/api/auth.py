# backend/app/api/auth.py
import secrets
import httpx
from fastapi import APIRouter, Depends, HTTPException, status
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

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=100)
    currency: str = "INR"


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class GoogleAuthRequest(BaseModel):
    id_token: str | None = None
    access_token: str | None = None
    currency: str = "INR"


class GuestAuthRequest(BaseModel):
    currency: str = "INR"
    seed_demo: bool = True


def _serialize_user(row) -> dict:
    return {
        "id": str(row["id"]),
        "email": row["email"],
        "full_name": row["full_name"],
        "currency": row["currency"],
        "onboarding_completed": row["onboarding_completed"],
        "onboarding_step": row["onboarding_step"],
        "is_guest": bool(row["is_guest"]) if "is_guest" in row.keys() else False,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        existing = await conn.fetchval("SELECT id FROM users WHERE email = $1", email)
        if existing:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        async with conn.transaction():
            user = await conn.fetchrow(
                """
                INSERT INTO users (email, password_hash, full_name, currency)
                VALUES ($1, $2, $3, $4)
                RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
                """,
                email,
                hash_password(payload.password),
                payload.full_name.strip(),
                payload.currency,
            )
            await conn.execute(
                "INSERT INTO financial_profiles (user_id) VALUES ($1)", user["id"]
            )
            await conn.execute(
                "INSERT INTO notification_prefs (user_id) VALUES ($1)", user["id"]
            )

    token = create_access_token(str(user["id"]))
    return {"access_token": token, "user": _serialize_user(user)}


@router.post("/login")
async def login(payload: LoginRequest):
    pool = get_pool()
    email = payload.email.lower().strip()

    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT id, email, password_hash, full_name, currency, onboarding_completed, onboarding_step, is_guest
            FROM users WHERE email = $1
            """,
            email,
        )

    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token = create_access_token(str(user["id"]))
    return {"access_token": token, "user": _serialize_user(user)}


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
                """
                INSERT INTO users (
                    email, password_hash, full_name, currency,
                    onboarding_completed, onboarding_step, is_guest
                )
                VALUES ($1, $2, $3, $4, $5, $6, TRUE)
                RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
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
    return {"access_token": token, "user": _serialize_user(user)}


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
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
            FROM users WHERE email = $1
            """,
            email,
        )
        if user:
            if current_user_id and str(user["id"]) != str(current_user_id):
                already_exists = True
        else:
            # If the caller is currently signed into an isolated Guest account, upgrade it in-place
            # so all transactions, budgets, goals, profile, documents & chat history stay synced!
            guest_row = None
            if current_user_id:
                guest_row = await conn.fetchrow(
                    "SELECT id, is_guest FROM users WHERE id = $1",
                    current_user_id,
                )
            if guest_row and bool(guest_row["is_guest"]):
                linked_guest = True
                user = await conn.fetchrow(
                    """
                    UPDATE users
                    SET email = $2,
                        full_name = $3,
                        is_guest = FALSE,
                        updated_at = NOW()
                    WHERE id = $1
                    RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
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
                        """
                        INSERT INTO users (email, password_hash, full_name, currency, is_guest)
                        VALUES ($1, $2, $3, $4, FALSE)
                        RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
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
        "user": _serialize_user(user),
        "is_new_user": is_new_user,
        "linked_guest": linked_guest,
        "already_exists": already_exists,
    }


@router.get("/me")
async def get_me(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT id, email, full_name, currency, onboarding_completed, onboarding_step, is_guest
            FROM users WHERE id = $1
            """,
            user_id,
        )
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"user": _serialize_user(user)}