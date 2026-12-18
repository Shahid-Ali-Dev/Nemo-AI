# backend/app/api/auth.py
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from app.core.security import create_access_token, get_current_user_id, hash_password, verify_password
from app.db.database import get_pool

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=6, max_length=100)
    currency: str = "INR"


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


def _serialize_user(row) -> dict:
    return {
        "id": str(row["id"]),
        "email": row["email"],
        "full_name": row["full_name"],
        "currency": row["currency"],
        "onboarding_completed": row["onboarding_completed"],
        "onboarding_step": row["onboarding_step"],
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
                RETURNING id, email, full_name, currency, onboarding_completed, onboarding_step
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
            SELECT id, email, password_hash, full_name, currency, onboarding_completed, onboarding_step
            FROM users WHERE email = $1
            """,
            email,
        )

    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token = create_access_token(str(user["id"]))
    return {"access_token": token, "user": _serialize_user(user)}


@router.get("/me")
async def get_me(user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT id, email, full_name, currency, onboarding_completed, onboarding_step
            FROM users WHERE id = $1
            """,
            user_id,
        )
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"user": _serialize_user(user)}