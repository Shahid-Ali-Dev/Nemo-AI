# backend/app/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api import auth, onboarding, statements, voice
from app.db.database import close_db, get_pool, init_db
from app.api import auth, bank_sync, chat, finance, notifications, onboarding, statements, voice

@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    yield
    await close_db()


app = FastAPI(title="Nemo AI Finance API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(auth.router)
app.include_router(voice.router)
app.include_router(onboarding.router)
app.include_router(finance.router)
app.include_router(statements.router)
app.include_router(chat.router)
app.include_router(notifications.router)
app.include_router(bank_sync.router)

@app.get("/health")
async def health():
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.fetchval("SELECT 1")
    return {"status": "ok", "service": "nemo-ai"}