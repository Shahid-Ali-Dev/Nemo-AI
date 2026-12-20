# backend/app/services/llm_service.py
import asyncio
import json
from google.genai import types
from app.services.ai_fallback import gemini_generate_with_fallback, groq_chat_with_fallback

MODEL_NAME = "openai/gpt-oss-20b"

STEP_SCHEMAS = {
    0: {
        "name": "Personal Information",
        "fields": {
            "full_name": "string or null",
            "age_range": "one of ['18-24', '25-34', '35-44', '45-54', '55+'] or null",
            "employment_status": "one of ['Full-time', 'Part-time', 'Freelance', 'Business', 'Student', 'Unemployed'] or null",
            "occupation": "string or null",
        },
        "next_hint": "Ask for monthly income, income source, and pay frequency.",
    },
    1: {
        "name": "Income Information",
        "fields": {
            "monthly_income": "number (convert annual to monthly if user states annual) or null",
            "primary_income_source": "string (e.g., Salary, Freelance, Business) or null",
            "additional_income": "number (0 if none mentioned) or null",
            "pay_frequency": "one of ['monthly', 'biweekly', 'weekly', 'irregular'] or null",
        },
        "next_hint": "Ask about typical monthly expenses like rent, groceries, transport, and subscriptions.",
    },
    2: {
        "name": "Monthly Expenses",
        "fields": {
            "estimated_expenses": {
                "housing": "number or null",
                "groceries": "number or null",
                "transportation": "number or null",
                "utilities": "number or null",
                "shopping": "number or null",
                "entertainment": "number or null",
                "subscriptions": "number or null",
                "healthcare": "number or null",
                "other": "number or null",
            }
        },
        "next_hint": "Ask about current savings, any existing debt, and monthly debt repayments.",
    },
    3: {
        "name": "Savings & Financial Commitments",
        "fields": {
            "current_savings": "number or null",
            "existing_debt": "number or null",
            "monthly_debt_repayment": "number or null",
            "other_commitments": "number or null",
        },
        "next_hint": "Ask about their top financial goals and biggest money challenges.",
    },
    4: {
        "name": "Financial Goals & Challenges",
        "fields": {
            "financial_goals": "array from ['Build savings', 'Reduce unnecessary spending', 'Manage monthly expenses', 'Reduce debt', 'Save for a major purchase', 'Improve overall financial wellness']",
            "financial_challenges": "array from ['Difficulty saving money', 'Spending more than planned', 'Not knowing how to allocate a paycheck', 'Difficulty managing expenses', 'Not having a clear financial plan']",
        },
        "next_hint": "Invite them to upload a bank statement PDF or jump straight to their dashboard.",
    },
}


async def extract_onboarding_step(step_index: int, transcript: str, current_draft: dict) -> dict:
    spec = STEP_SCHEMAS.get(step_index, STEP_SCHEMAS[0])

    system_prompt = f"""You are Nemo, a warm, concise personal finance AI companion guiding onboarding.
Current Step ({step_index}): {spec['name']}
Target JSON schema for `extracted`: {json.dumps(spec['fields'])}

Rules:
1. Extract ONLY what the user actually said. Never invent numbers. Omit or keep null for unmentioned fields.
2. Convert shorthand amounts accurately (e.g., "65k" -> 65000, "1.5 lakh" -> 150000, "two thousand" -> 2000).
3. Keep `nemo_reply` under 26 words, friendly and natural for voice playback. Never guess a currency symbol (`$`/`₹`) if the user did not mention one — say the plain number (e.g., "65k").
4. Set `step_complete` to true if the core fields for this step are filled (combining current_draft + newly extracted).
5. Choose `mood` from ['idle', 'happy', 'concerned']. Use 'concerned' only if debt/spending sounds stressful; otherwise 'happy'.

Return STRICT JSON:
{{
  "extracted": {{ ... }},
  "nemo_reply": "short spoken acknowledgement and gentle next prompt",
  "mood": "happy",
  "step_complete": true
}}"""

    user_prompt = f"Current saved draft: {json.dumps(current_draft)}\nUser said: \"{transcript}\""

    try:
        completion, _used_model = await groq_chat_with_fallback(
            primary_model=MODEL_NAME,
            temperature=0.2,
            reasoning_effort="low",
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        )
        raw = completion.choices[0].message.content or "{}"
    except Exception:
        # Emergency JSON fallback via Gemini so voice onboarding never fails mid-flow
        resp, _gm = await asyncio.to_thread(
            gemini_generate_with_fallback,
            [f"{system_prompt}\n\n{user_prompt}"],
            types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
        raw = resp.text or "{}"
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = {
            "extracted": {},
            "nemo_reply": "I caught most of that, could you repeat the numbers once more?",
            "mood": "idle",
            "step_complete": False,
        }

    return {
        "extracted": parsed.get("extracted", {}),
        "nemo_reply": parsed.get("nemo_reply", "Got it! Ready for the next step whenever you are."),
        "mood": parsed.get("mood", "happy"),
        "step_complete": bool(parsed.get("step_complete", False)),
    }