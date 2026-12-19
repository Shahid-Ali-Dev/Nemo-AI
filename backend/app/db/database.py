# backend/app/db/database.py
import asyncpg
from app.core.config import settings

pool: asyncpg.Pool | None = None


async def init_db() -> None:
    global pool
    pool = await asyncpg.create_pool(
        dsn=settings.DATABASE_URL,
        min_size=1,
        max_size=5,
        statement_cache_size=0,  # Prevents pgbouncer errors on Supabase/Neon
    )
    # Safe idempotent migrations for Cloudinary attachment support
    async with pool.acquire() as conn:
        await conn.execute(
            """
            ALTER TABLE users
            ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE;
            """
        )
        await conn.execute(
            """
            ALTER TABLE chat_messages
            ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb;
            """
        )
        await conn.execute(
            """
            ALTER TABLE chat_messages
            ADD COLUMN IF NOT EXISTS follow_ups JSONB DEFAULT '[]'::jsonb;
            """
        )
        await conn.execute(
            """
            CREATE TABLE IF NOT EXISTS uploaded_documents (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                purpose TEXT NOT NULL CHECK (purpose IN ('statement', 'chat_receipt', 'chat_document')),
                original_name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INT NOT NULL DEFAULT 0,
                cloudinary_url TEXT NOT NULL,
                cloudinary_public_id TEXT NOT NULL,
                resource_type TEXT NOT NULL DEFAULT 'raw',
                summary TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS idx_uploaded_documents_user
            ON uploaded_documents(user_id, created_at DESC);
            """
        )


async def close_db() -> None:
    global pool
    if pool is not None:
        await pool.close()
        pool = None


def get_pool() -> asyncpg.Pool:
    if pool is None:
        raise RuntimeError("Database pool is not initialized")
    return pool