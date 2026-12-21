# backend/app/db/database.py
import asyncpg
from app.core.config import settings

pool: asyncpg.Pool | None = None


async def init_db() -> None:
    global pool
    pool = await asyncpg.create_pool(
        dsn=settings.DATABASE_URL,
        min_size=0,                         # Don't hold idle sockets across Neon 5-min auto-suspend
        max_size=5,
        max_inactive_connection_lifetime=180.0,  # Drop idle connections before DB closes them
        timeout=30.0,                       # Allow time for sleeping DB to wake up
        command_timeout=30.0,
        statement_cache_size=0,             # Prevents pgbouncer errors on Supabase/Neon
    )

    async with pool.acquire() as conn:
        # Fast-path check: skip redundant DDL round-trips on every Render cold start
        already_migrated = await conn.fetchval(
            """
            SELECT
                EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'users' AND column_name = 'deletion_scheduled_for'
                )
                AND EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_name = 'email_verification_codes'
                )
                AND EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_name = 'uploaded_documents'
                )
            """
        )
        if already_migrated:
            return

        has_email_verified = await conn.fetchval(
            """
            SELECT EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'users' AND column_name = 'email_verified'
            )
            """
        )
        if not has_email_verified:
            await conn.execute(
                "ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT TRUE;"
            )
            await conn.execute(
                "ALTER TABLE users ALTER COLUMN email_verified SET DEFAULT FALSE;"
            )

        # Batch remaining idempotent migrations in a single round-trip
        await conn.execute(
            """
            ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT FALSE;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS has_password BOOLEAN NOT NULL DEFAULT TRUE;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'email';
            ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;

            ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb;
            ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS follow_ups JSONB DEFAULT '[]'::jsonb;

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

            CREATE TABLE IF NOT EXISTS email_verification_codes (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID REFERENCES users(id) ON DELETE CASCADE,
                email TEXT NOT NULL,
                purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password', 'delete_account')),
                code_hash TEXT NOT NULL,
                attempts INT NOT NULL DEFAULT 0,
                expires_at TIMESTAMPTZ NOT NULL,
                consumed_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS idx_evc_email_purpose
            ON email_verification_codes(email, purpose, created_at DESC);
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