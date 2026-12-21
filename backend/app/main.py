# backend/app/main.py
import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from app.db.database import close_db, get_pool, init_db
from app.api import auth, bank_sync, chat, documents, finance, legal, notifications, onboarding, statements, voice


async def _deletion_purge_loop():
    while True:
        try:
            await auth.purge_expired_deletions(get_pool())
        except Exception:
            pass
        await asyncio.sleep(6 * 3600)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    purge_task = asyncio.create_task(_deletion_purge_loop())
    try:
        yield
    finally:
        purge_task.cancel()
        try:
            await purge_task
        except asyncio.CancelledError:
            pass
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
app.include_router(voice.router)
app.include_router(onboarding.router)
app.include_router(finance.router)
app.include_router(statements.router)
app.include_router(documents.router)
app.include_router(chat.router)
app.include_router(notifications.router)
app.include_router(bank_sync.router)
app.include_router(legal.router)

@app.api_route("/health", methods=["GET", "HEAD"])
async def health(request: Request):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.fetchval("SELECT 1")
    if request.method == "HEAD":
        return Response(status_code=200)
    return {"status": "ok", "service": "nemo-ai"}

@app.api_route("/ping", methods=["GET", "HEAD"])
async def ping(request: Request):
    if request.method == "HEAD":
        return Response(status_code=200)
    return {"status": "ok"}