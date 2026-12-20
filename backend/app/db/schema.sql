-- backend/app/db/schema.sql

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
    onboarding_step INT NOT NULL DEFAULT 0,
    is_guest BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    has_password BOOLEAN NOT NULL DEFAULT TRUE,
    auth_provider TEXT NOT NULL DEFAULT 'email',
    deletion_requested_at TIMESTAMPTZ,
    deletion_scheduled_for TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Structured Financial Profile (Onboarding Answers)
CREATE TABLE IF NOT EXISTS financial_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    age_range TEXT,
    employment_status TEXT,
    occupation TEXT,
    monthly_income NUMERIC(12, 2) DEFAULT 0,
    primary_income_source TEXT,
    additional_income NUMERIC(12, 2) DEFAULT 0,
    pay_frequency TEXT DEFAULT 'monthly',
    estimated_expenses JSONB NOT NULL DEFAULT '{}'::jsonb,
    current_savings NUMERIC(12, 2) DEFAULT 0,
    existing_debt NUMERIC(12, 2) DEFAULT 0,
    monthly_debt_repayment NUMERIC(12, 2) DEFAULT 0,
    other_commitments NUMERIC(12, 2) DEFAULT 0,
    financial_goals JSONB NOT NULL DEFAULT '[]'::jsonb,
    financial_challenges JSONB NOT NULL DEFAULT '[]'::jsonb,
    statement_uploaded BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Income & Expense Transactions (Actual vs Estimated)
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    txn_date DATE NOT NULL DEFAULT CURRENT_DATE,
    frequency TEXT DEFAULT 'one_time',
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'statement', 'onboarding_estimate', 'ai_agent', 'bank_sync')),
    is_actual BOOLEAN NOT NULL DEFAULT TRUE,
    is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, txn_date DESC);

-- 4. Monthly & Category Budgets
CREATE TABLE IF NOT EXISTS budgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL, -- Use 'overall' for total monthly budget
    monthly_limit NUMERIC(12, 2) NOT NULL CHECK (monthly_limit >= 0),
    month_key TEXT NOT NULL, -- Format: '2026-12'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, category, month_key)
);

-- 5. Savings Goals
CREATE TABLE IF NOT EXISTS savings_goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target_amount NUMERIC(12, 2) NOT NULL CHECK (target_amount > 0),
    current_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
    target_date DATE,
    icon TEXT DEFAULT 'target',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. AI Conversation History & Agentic Action Logs
CREATE TABLE IF NOT EXISTS chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'New Conversation',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    mood TEXT DEFAULT 'idle',
    tool_actions JSONB DEFAULT '[]'::jsonb,
    attachments JSONB DEFAULT '[]'::jsonb,
    follow_ups JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC);

-- 7. Notification Preferences
CREATE TABLE IF NOT EXISTS notification_prefs (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    budget_reminders BOOLEAN NOT NULL DEFAULT TRUE,
    savings_reminders BOOLEAN NOT NULL DEFAULT TRUE,
    spending_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    monthly_summary BOOLEAN NOT NULL DEFAULT TRUE,
    spending_alert_threshold INT NOT NULL DEFAULT 80,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Uploaded Documents & Receipts (Cloudinary)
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
CREATE INDEX IF NOT EXISTS idx_uploaded_documents_user ON uploaded_documents(user_id, created_at DESC);

-- 9. Email Verification, Password Reset & Deletion Confirmation Codes (hashed)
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
CREATE INDEX IF NOT EXISTS idx_evc_email_purpose ON email_verification_codes(email, purpose, created_at DESC);