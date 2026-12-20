# Nemo AI — Personal Finance Companion

An AI-powered mobile personal finance companion built with **React Native (Expo)** and **FastAPI** that helps users understand their paycheck, separate live transactions from onboarding estimates, parse bank statements and SMS alerts, simulate budget trims, and manage finances through an expressive, agentic AI companion (**Nemo**).

---

## Core Features

- **Responsive Welcome, Splash & Deferred Onboarding (Voice + Manual):**
  - Calm aurora iris splash reveal (`NemoSplashOverlay`) with seamless light-mode native launch handoff (`#EFF7FB` + `SplashScreen.hideAsync()`).
  - Interactive animated Nemo mascot (5 moods with haptic squish reactions and non-competing timers) plus responsive sizing across compact and tall screens.
  - 5-step guided setup combining **Groq Whisper** speech-to-text (English & Hinglish auto-detection), live waveform feedback, missing-field hints, inline quick-edit chips, optional hands-free auto-continue, **Edge TTS** neural voice playback (`en-US-AnaNeural` / `en-GB-MaisieNeural` / `en-US-AvaNeural` / `en-IN-NeerjaExpressiveNeural`), and seamless manual switching.
  - Deferred account creation (plus safe login handoff, email OTP verification, Google Sign-In, and instant Guest Demo mode) reduces onboarding drop-off.
- **Bank Statement PDF Extraction, Currency Mismatch Detection & Live Bank Sync:**
  - Multimodal PDF bank statement parsing via **Google Gemini Flash** (with fallback chain) extracting dates, merchants, amounts, categories, recurring flags, normalized ISO currency codes, and an AI-estimated profile draft for user verification.
  - **Currency Mismatch Guard** comparing detected document/SMS currency against the account currency with live **Frankfurter FX API** rates, editable rate preview, one-tap conversion (with original amounts preserved and **Undo**), or **"Keep as account currency"** if the AI misread the symbol.
  - Duplicate transaction detection, safe **bulk import** (`POST /api/finance/transactions/bulk-import`) that preserves existing profiles/budgets/goals for onboarded users, and **Plaid Sandbox** live mock bank sync (`POST /api/bank/plaid-sandbox-sync`).
  - Optional **Cloudinary** document vault (`/documents`) archiving statements, receipts, and chat attachments.
- **Flagship Financial Dashboard & Executive Report Export:**
  - Aurora Hero Card featuring **Available Balance**, interactive provenance pill (`LIVE` / `MIXED` / `EST`), **Safe-to-Spend daily meter**, **projected month-end balance**, **3-segment paycheck split bar** (Fixed · Variable · Remaining) with a **Today pace marker**, and MoM expense delta tiles.
  - Dynamic **Next-Best-Action** guidance strip surfacing the single highest-value action (over-budget rebalance, scan PDF, upcoming bill, warning pacing, or goal transfer).
  - Financial Health Score card, interactive SVG Donut breakdown, **6-month Cashflow Trend chart** synced strictly with the active month selector, per-month dashboard caching with race-condition guards and clear loading feedback, Recurring & Bills tracker, Savings Goals, and contextual Nemo prompts.
  - **Dashboard Report Export** (inline beside the month switcher, zero extra row) via `POST /api/finance/export-report` supporting:
    - **Executive PDF Report (`.pdf`)** — pure-Python multi-page A4 vector PDF with KPI cards, paycheck allocation bar, Financial Health Score ring gauge + metric bars, vector Donut chart, 6-month grouped Cashflow bar chart, budget/goal progress bars, recurring bills, debt snapshot, tailored recommendations, and itemized transaction ledger (with crisp vector `₹` glyphs).
    - **Multi-sheet Excel Workbook (`.xls`)**, **structured CSV (`.csv`)**, and **full JSON backup (`.json`)**, with toggles to include/exclude Charts, Budgets & Goals, Recommendations, and Ledger.
- **Income, Expense, SMS Paste & Transaction Export (`Money & Activity`):**
  - Full CRUD for income/expenses with search, date grouping, month/all-time toggles, and category/recurring filters.
  - **Quick SMS / UPI Alert Parser** (`POST /api/finance/parse-sms`) with automatic currency mismatch detection to turn pasted debit/credit/UPI texts into pre-filled transactions in one tap.
  - **Merchant Brand Logos** with automatic category-icon fallback for major merchants (Netflix, Spotify, Swiggy, Zomato, Uber, Amazon, Apple, Jio, Airtel, etc.).
  - **Multi-Format Transaction Export** supporting **PDF Statement (`.pdf`)**, **CSV (`.csv`)**, **Excel Workbook (`.xls`)**, and **JSON Backup (`.json`)** on both Web and native Share.
- **Budgets, Goals & What-If Savings Simulator:**
  - Monthly overall & category budgets, savings goals with milestone celebrations, and Paycheck Allocator (`50/30/20` style split).
  - Interactive **What-If Simulator** with 1-tap `10% / 20% / 30%` trim presets, live extra monthly/yearly savings, updated Health Score preview, goal ETA speedup, and one-tap **Apply Budgets**.
- **Agentic AI Companion (Chat + Live Voice) with Persisted Undo:**
  - Grounded strictly in the user's live PostgreSQL snapshot with cross-session memory, Markdown tables, receipt/PDF chat attachments, and message editing/regeneration.
  - **9 live agentic tools:** `log_transaction`, `delete_transaction`, `update_category_budget`, `create_or_update_savings_goal`, `update_financial_profile`, `check_affordability`, `get_spending_comparison`, `forecast_goal_date`, and `create_reminder`.
  - **Persisted Undo** (`POST /api/chat/messages/{message_id}/undo`) backed by PostgreSQL `undo_meta` snapshots across transactions, budgets, goals, and profile fields, plus one-tap **Activate** for reminder cards.
  - Dedicated **Live Voice** screen (`/live-voice`) with metering-based hands-free silence detection on iOS/Android.
- **Notifications, Deep Linking & Settings:**
  - Local scheduled budget, savings, recurring bill, monthly summary, and custom reminders via `expo-notifications` with deep-link routing on tap.
  - Full **Light / Dark / System** theme support across screens (including Auth), balance privacy masking, voice/sound/haptic preferences, account deletion, and live **Frankfurter FX API** rates inside the currency picker.

---

## Tech Stack

| Layer | Stack |
| :--- | :--- |
| **Mobile** | React Native `0.88`, Expo SDK `58` (Expo Router, TypeScript), Zustand, Reanimated 4, `expo-audio`, `expo-image`, `expo-file-system`, `expo-notifications`, `expo-secure-store`, `react-native-svg`, `lucide-react-native` |
| **Backend** | Python `3.12+` / `3.13`, FastAPI, `asyncpg`, `httpx`, `bcrypt`, `PyJWT`, `pydantic-settings` |
| **Database** | PostgreSQL (Neon / Supabase) |
| **AI & Voice** | Groq (`openai/gpt-oss-120b` + Llama fallback chain, `whisper-large-v3-turbo`), Google Gemini Flash fallback chain, Microsoft Edge TTS (`edge-tts`) |
| **External APIs** | Plaid Sandbox (optional live bank sync), Frankfurter FX API (free live exchange rates), Cloudinary (optional document archive), Google Favicon API (merchant logos with icon fallback) |

---

## Project Structure

```text
Nemo AI/
├── backend/
│   ├── app/
│   │   ├── api/            # auth, onboarding, voice, statements, documents, finance, chat, notifications, bank_sync, legal
│   │   ├── core/           # config (.env) & JWT/bcrypt security
│   │   ├── db/             # asyncpg pool & schema.sql
│   │   └── services/       # agent_service, llm_service, pdf_service, pdf_export_service, voice_service, finance_service, ai_fallback, cloudinary_service, email_service, demo_seed_service
│   ├── scripts/
│   │   └── seed_demo.py    # Seeds 3-month showcase account (demo@nemoai.app / nemo1234)
│   └── tests/
│       └── test_nemo_core.py
└── mobile/
    ├── app/
    │   ├── index.tsx               # Responsive animated Welcome screen
    │   ├── (auth)/                 # login, signup (full Light/Dark theme)
    │   ├── (onboarding)/           # 5-step Voice/Manual onboarding & Bank PDF statement screen
    │   ├── (tabs)/                 # home, money, nemo, budgets, settings
    │   ├── live-voice.tsx          # Hands-free voice call with Nemo
    │   ├── subscriptions.tsx       # Recurring bills & renewal countdown
    │   ├── documents.tsx           # Saved statements & receipts vault
    │   ├── notifications.tsx       # Notification Center
    │   └── notification-settings.tsx
    ├── assets/nemo/                # 5 transparent mascot mood assets (idle, listening, thinking, happy, concerned)
    └── src/
        ├── components/             # NemoMascot, NemoSplashOverlay, NemoTabBar, MerchantIcon, DonutChart, TrendChart, HealthScoreCard, DashboardExportModal, WhatIfSimulatorModal, AffordabilityModal, PaycheckAllocatorModal, GoalCelebrationModal, etc.
        ├── services/               # api, audio, feedback, notifications
        ├── store/                  # Zustand stores (auth, finance, onboarding, notification, theme)
        ├── theme/                  # Light/Dark tokens & useTheme hook
        └── utils/                  # format & profileEstimator
```

---

## Local Development & Verification

### Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows (or source .venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
- Optional demo account seed: `python scripts/seed_demo.py`
- Run unit tests: `python -m unittest discover -s tests -v`

### Mobile
```bash
cd mobile
npm install
npx expo start
```
- Typecheck: `npx tsc --noEmit`
- Preview Android APK build: `eas build --profile preview --platform android` (uses `EXPO_PUBLIC_API_URL` from `mobile/eas.json`)

### Environment Variables (`backend/.env`)
`DATABASE_URL`, `JWT_SECRET`, `GROQ_API_KEY`, `GEMINI_API_KEY` (required for core AI/PDF flows); `PLAID_CLIENT_ID`, `PLAID_SECRET`, `CLOUDINARY_*` (optional integrations).
