# Nemo AI — Personal Finance Companion

An AI-powered mobile personal finance companion built with **React Native (Expo)** and **FastAPI** that helps users understand their paycheck, track actual vs. estimated finances, parse bank statements, and manage budgets through an expressive, agentic AI companion (**Nemo**).

## Core Features

- **Value-First Deferred Onboarding (Voice + Manual):** Guided 5-step financial profile setup with live **Groq Whisper** speech-to-text, structured JSON slot-filling, **Edge TTS** neural voice playback, seamless toggle to manual inputs, and deferred sign-up to reduce drop-off.
- **Multimodal Bank Statement PDF Extraction:** Upload PDF bank statements parsed via **Gemini 2.5 Flash** to extract dates, merchants, amounts, categories, and recurring subscriptions with full inline review and editing.
- **Optional Live Bank Sync:** One-tap **Plaid Sandbox** bank account connection for instant mock transaction imports.
- **Transparent Financial Dashboard:** Real-time Available Balance, Income, Expenses, Savings, interactive SVG Donut breakdown, Monthly/Category Budgets, Savings Goals, and explicit **Actual vs. Estimated vs. Calculated** provenance badges.
- **Agentic AI Companion (Nemo):** Context-aware text and voice chat grounded in the user's live PostgreSQL financial snapshot—equipped with 5 live tool calls (`log_transaction`, `update_category_budget`, `create_or_update_savings_goal`, `update_financial_profile`, `check_affordability`) plus persistent conversation history.
- **Background Notifications & Deep Linking:** Local scheduled budget, savings, and spending limit alerts via `expo-notifications` that open directly to the relevant screen when tapped.

## Tech Stack

| Layer | Stack |
| :--- | :--- |
| **Mobile** | React Native, Expo (Expo Router, TypeScript), Zustand, Reanimated, `expo-image`, `expo-av`, `expo-notifications`, `react-native-svg` |
| **Backend** | Python 3.12+, FastAPI, `asyncpg`, `bcrypt`, `PyJWT` |
| **Database** | PostgreSQL (Neon / Supabase) |
| **AI & Voice** | Groq (`openai/gpt-oss-120b`, `whisper-large-v3-turbo`), Google Gemini (`gemini-2.5-flash`), Microsoft Edge TTS (`edge-tts`) |
| **Bank Sync (Optional)** | Plaid Sandbox API |

## Project Structure

```text
nemo-ai/
├── backend/                # FastAPI API, DB schema, AI & voice services
│   ├── app/
│   │   ├── api/            # auth, onboarding, voice, statements, finance, chat, notifications, bank_sync
│   │   ├── core/           # config & JWT/bcrypt security
│   │   ├── db/             # asyncpg pool & schema.sql
│   │   └── services/       # llm_service, agent_service, pdf_service, voice_service, finance_service
│   └── requirements.txt
└── mobile/                 # Expo React Native TypeScript app
    ├── app/                # Expo Router screens ((auth), (onboarding), (tabs))
    ├── assets/nemo/        # 5 looping transparent RGBA WebP mascot animations
    └── src/                # components, services, store, theme tokens