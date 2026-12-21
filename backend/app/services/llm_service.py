# backend/app/services/llm_service.py
import asyncio
import json
import re
from google.genai import types
from app.services.ai_fallback import gemini_generate_with_fallback, groq_chat_with_fallback

MODEL_NAME = "openai/gpt-oss-20b"

AGE_RANGES = ["18-24", "25-34", "35-44", "45-54", "55+"]
EMPLOYMENT_OPTIONS = ["Full-time", "Part-time", "Freelance", "Business", "Student", "Unemployed"]
INCOME_SOURCES = ["Salary", "Freelance", "Business", "Investments", "Scholarship", "Other"]
PAY_FREQUENCIES = ["monthly", "biweekly", "weekly", "irregular"]
EXPENSE_KEYS = [
    "housing",
    "groceries",
    "transportation",
    "utilities",
    "shopping",
    "entertainment",
    "subscriptions",
    "healthcare",
    "other",
]
GOALS = [
    "Build savings",
    "Reduce unnecessary spending",
    "Manage monthly expenses",
    "Reduce debt",
    "Save for a major purchase",
    "Improve overall financial wellness",
]
CHALLENGES = [
    "Difficulty saving money",
    "Spending more than planned",
    "Not knowing how to allocate a paycheck",
    "Difficulty managing expenses",
    "Not having a clear financial plan",
]

STEP_SCHEMAS = {
    0: {
        "name": "Personal Information",
        "fields": {
            "full_name": "string or null",
            "age_range": f"one of {AGE_RANGES} or null",
            "employment_status": f"one of {EMPLOYMENT_OPTIONS} or null",
            "occupation": "string or null",
        },
        "next_hint": "Move on to monthly income, income source, and pay frequency.",
    },
    1: {
        "name": "Income Information",
        "fields": {
            "monthly_income": "number (convert annual to monthly if annual; 0 if user says they earn nothing) or null",
            "primary_income_source": f"one of {INCOME_SOURCES} or null",
            "additional_income": "number (null if not mentioned) or null",
            "pay_frequency": f"one of {PAY_FREQUENCIES} or null",
        },
        "next_hint": "Move on to typical monthly expenses (rent, groceries, transport, bills).",
    },
    2: {
        "name": "Monthly Expenses",
        "fields": {
            "estimated_expenses": {k: "number or null" for k in EXPENSE_KEYS},
        },
        "next_hint": "Move on to current savings, existing debt, and monthly EMIs.",
    },
    3: {
        "name": "Savings & Financial Commitments",
        "fields": {
            "current_savings": "number (0 if user explicitly says none/zero) or null",
            "existing_debt": "number (0 if user explicitly says none/zero) or null",
            "monthly_debt_repayment": "number (0 if user explicitly says none/zero) or null",
            "other_commitments": "number (0 if user explicitly says none/zero) or null",
        },
        "next_hint": "Move on to their top financial goals and money challenges.",
    },
    4: {
        "name": "Financial Goals & Challenges",
        "fields": {
            "financial_goals": f"array containing only exact matches from {GOALS}",
            "financial_challenges": f"array containing only exact matches from {CHALLENGES}",
        },
        "next_hint": "Invite them to upload a bank statement PDF or jump straight to their dashboard.",
    },
}

REASK_PATTERNS = {
    0: re.compile(r"\b(your name|how old|age range|what do you do|employment)\b", re.I),
    1: re.compile(
        r"\b(monthly income|how much (?:do you )?(?:earn|make)|income source|pay frequency|how often (?:are you|do you get) paid)\b",
        re.I,
    ),
    2: re.compile(r"\b(rent|grocer|transport|utilities|subscriptions|monthly expenses?)\b", re.I),
    3: re.compile(r"\b(current savings|how much.{0,12}saved|existing debt|emi|repayment)\b", re.I),
    4: re.compile(r"\b(money goal|financial goal|biggest.{0,10}challenge|hardest about money)\b", re.I),
}


def _to_number(val) -> int | float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        if val < 0:
            return None
        return int(val) if float(val).is_integer() else round(float(val), 2)
    if isinstance(val, str):
        s = val.strip().lower().replace(",", "")
        if not s:
            return None
        mult = 1.0
        if re.search(r"(crore|cr)\b", s):
            mult = 10_000_000.0
        elif re.search(r"(lakh|lac)\b|(?<=\d)l\b", s):
            mult = 100_000.0
        elif re.search(r"\bthousand\b|(?<=\d)k\b", s):
            mult = 1_000.0
        m = re.search(r"\d+(?:\.\d+)?", s)
        if not m:
            return None
        num = float(m.group(0)) * mult
        return int(num) if num.is_integer() else round(num, 2)
    return None


def _normalize_choice(val, allowed: list[str]) -> str | None:
    if not isinstance(val, str):
        return None
    norm = re.sub(r"[\s_-]+", "", val.strip().lower())
    if not norm:
        return None
    for opt in allowed:
        if re.sub(r"[\s_-]+", "", opt.lower()) == norm:
            return opt
    return None


def _scope_draft(step_index: int, draft: dict) -> dict:
    """Pass only the current step's already-known values so fast models don't get distracted."""
    d = draft or {}
    if step_index == 0:
        return {
            "full_name": d.get("full_name") or None,
            "age_range": d.get("age_range") or None,
            "employment_status": d.get("employment_status") or None,
            "occupation": d.get("occupation") or None,
        }
    if step_index == 1:
        inc = _to_number(d.get("monthly_income"))
        add = _to_number(d.get("additional_income"))
        return {
            "monthly_income": inc if inc and inc > 0 else None,
            "primary_income_source": d.get("primary_income_source") or None,
            "additional_income": add if add and add > 0 else None,
            "pay_frequency": d.get("pay_frequency") or None,
        }
    if step_index == 2:
        exp = d.get("estimated_expenses") or {}
        return {
            "estimated_expenses": {
                k: _to_number(exp.get(k))
                for k in EXPENSE_KEYS
                if (_to_number(exp.get(k)) or 0) > 0
            }
        }
    if step_index == 3:
        return {
            "current_savings": _to_number(d.get("current_savings")) or None,
            "existing_debt": _to_number(d.get("existing_debt")) or None,
            "monthly_debt_repayment": _to_number(d.get("monthly_debt_repayment")) or None,
            "other_commitments": _to_number(d.get("other_commitments")) or None,
        }
    return {
        "financial_goals": d.get("financial_goals") or [],
        "financial_challenges": d.get("financial_challenges") or [],
    }


def _normalize_extracted(step_index: int, raw: dict) -> dict:
    if not isinstance(raw, dict):
        return {}
    clean: dict = {}

    if step_index == 0:
        name = raw.get("full_name")
        if isinstance(name, str) and name.strip():
            clean["full_name"] = name.strip()[:80]
        age = _normalize_choice(raw.get("age_range"), AGE_RANGES)
        if age:
            clean["age_range"] = age
        emp = _normalize_choice(raw.get("employment_status"), EMPLOYMENT_OPTIONS)
        if emp:
            clean["employment_status"] = emp
        occ = raw.get("occupation")
        if isinstance(occ, str) and occ.strip():
            clean["occupation"] = occ.strip()[:80]

    elif step_index == 1:
        inc = _to_number(raw.get("monthly_income"))
        if inc is not None:
            clean["monthly_income"] = inc
        src = _normalize_choice(raw.get("primary_income_source"), INCOME_SOURCES)
        if src:
            clean["primary_income_source"] = src
        add = _to_number(raw.get("additional_income"))
        if add is not None and add > 0:
            clean["additional_income"] = add
        freq = _normalize_choice(raw.get("pay_frequency"), PAY_FREQUENCIES)
        if freq:
            clean["pay_frequency"] = freq

    elif step_index == 2:
        exp_raw = raw.get("estimated_expenses")
        if isinstance(exp_raw, dict):
            clean_exp = {}
            for k in EXPENSE_KEYS:
                num = _to_number(exp_raw.get(k))
                if num is not None and num > 0:
                    clean_exp[k] = num
            if clean_exp:
                clean["estimated_expenses"] = clean_exp

    elif step_index == 3:
        for k in ("current_savings", "existing_debt", "monthly_debt_repayment", "other_commitments"):
            num = _to_number(raw.get(k))
            if num is not None:
                clean[k] = num

    elif step_index == 4:
        goals_raw = raw.get("financial_goals")
        if isinstance(goals_raw, list):
            matched = [m for g in goals_raw if (m := _normalize_choice(g, GOALS))]
            if matched:
                clean["financial_goals"] = list(dict.fromkeys(matched))
        ch_raw = raw.get("financial_challenges")
        if isinstance(ch_raw, list):
            matched = [m for c in ch_raw if (m := _normalize_choice(c, CHALLENGES))]
            if matched:
                clean["financial_challenges"] = list(dict.fromkeys(matched))

    return clean


def _merge_step(step_index: int, draft: dict, clean_extracted: dict) -> dict:
    merged = dict(draft or {})
    if step_index == 2:
        exp = dict(merged.get("estimated_expenses") or {})
        for k, v in (clean_extracted.get("estimated_expenses") or {}).items():
            exp[k] = v
        merged["estimated_expenses"] = exp
    elif step_index == 4:
        for k in ("financial_goals", "financial_challenges"):
            if clean_extracted.get(k):
                merged[k] = list(dict.fromkeys([*(merged.get(k) or []), *clean_extracted[k]]))
    else:
        for k, v in clean_extracted.items():
            merged[k] = v
    return merged


def _evaluate_step(step_index: int, merged: dict, clean_extracted: dict, transcript: str) -> tuple[bool, list[str]]:
    t = (transcript or "").lower()
    missing: list[str] = []

    if step_index == 0:
        if not (merged.get("full_name") or "").strip():
            missing.append("name")
        if not merged.get("employment_status"):
            missing.append("employment status")
        return len(missing) == 0, missing

    if step_index == 1:
        inc = _to_number(merged.get("monthly_income")) or 0
        explicit_zero = "monthly_income" in clean_extracted and clean_extracted["monthly_income"] == 0
        if inc <= 0 and not explicit_zero:
            missing.append("monthly income")
        return len(missing) == 0, missing

    if step_index == 2:
        exp = merged.get("estimated_expenses") or {}
        has_any = any((_to_number(v) or 0) > 0 for v in exp.values())
        explicit_zero = bool(re.search(r"\b(no|zero|none|nothing)\b.{0,15}\b(expense|spend|bill|rent)\b|\blive with parents\b", t))
        if not has_any and not explicit_zero:
            missing.append("monthly expenses")
        return len(missing) == 0, missing

    if step_index == 3:
        keys = ("current_savings", "existing_debt", "monthly_debt_repayment", "other_commitments")
        answered_now = any(k in clean_extracted for k in keys)
        has_existing = any((_to_number(merged.get(k)) or 0) > 0 for k in keys)
        if not answered_now and not has_existing:
            missing.append("savings or debt")
        return len(missing) == 0, missing

    goals = merged.get("financial_goals") or []
    if len(goals) == 0:
        missing.append("at least 1 goal")
    return len(missing) == 0, missing


def _build_transition_reply(step_index: int, merged: dict) -> str:
    if step_index == 0:
        name = (merged.get("full_name") or "").strip().split(" ")[0]
        return f"Nice to meet you{', ' + name if name else ''}! Next, let's talk about your monthly income."
    if step_index == 1:
        inc = _to_number(merged.get("monthly_income")) or 0
        src = merged.get("primary_income_source") or ""
        if inc > 0:
            fmt_inc = f"{int(inc):,}" if float(inc).is_integer() else f"{inc:,.2f}"
            return f"Got it — {fmt_inc} a month{(' from ' + src.lower()) if src else ''}! Moving on to your monthly expenses."
        return "Got it — no monthly income right now. Moving on to your monthly expenses."
    if step_index == 2:
        return "Got your monthly expenses down! Next, let's check your savings and any debt."
    if step_index == 3:
        return "Got your savings and debt noted! Last step — let's pick your money goals."
    return "Awesome, your goals are set! Next, you can scan a bank statement or jump to your dashboard."


async def extract_onboarding_step(step_index: int, transcript: str, current_draft: dict) -> dict:
    spec = STEP_SCHEMAS.get(step_index, STEP_SCHEMAS[0])
    scoped_draft = _scope_draft(step_index, current_draft)

    system_prompt = f"""You are Nemo, a warm, concise personal finance AI companion guiding onboarding.
Current Step ({step_index}): {spec['name']}
Target JSON schema for `extracted`: {json.dumps(spec['fields'])}
Next step direction (ONLY use once this step is covered): {spec['next_hint']}

Rules:
1. Extract ONLY what the user actually said. Never invent numbers. Use null for unmentioned fields.
2. Convert shorthand amounts accurately (e.g., "20k" -> 20000, "65k" -> 65000, "1.5 lakh" -> 150000, "two thousand" -> 2000).
3. Keep `nemo_reply` under 24 words, friendly and natural for voice playback. Never guess a currency symbol (`$`/`₹`) if the user did not mention one — say the plain number (e.g., "20,000").
4. NEVER re-ask for any field that is already filled in `Already saved for this step` OR that you just put in `extracted`.
5. If this step's core info is now filled, acknowledge briefly and transition to the next step ({spec['next_hint']}). Do NOT ask another question about this step.
6. Set `step_complete` to true if the core info for this step is filled combining already-saved + newly extracted values.
7. Choose `mood` from ['idle', 'happy', 'concerned']. Use 'concerned' only if debt/spending sounds stressful; otherwise 'happy'.

Return STRICT JSON:
{{
  "extracted": {{ ... }},
  "nemo_reply": "short spoken acknowledgement and transition",
  "mood": "happy",
  "step_complete": true
}}"""

    user_prompt = (
        f"Already saved for this step: {json.dumps(scoped_draft)}\n"
        f"User said: \"{transcript}\""
    )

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
        parsed = {}

    clean_extracted = _normalize_extracted(step_index, parsed.get("extracted") or {})
    merged = _merge_step(step_index, current_draft, clean_extracted)
    step_complete, missing_fields = _evaluate_step(step_index, merged, clean_extracted, transcript)

    reply = (parsed.get("nemo_reply") or "").strip()
    if step_complete:
        # Guard: if the LLM still asked a question about a field in THIS step, replace with clean transition
        if not reply or ("?" in reply and REASK_PATTERNS.get(step_index, re.compile(r"$^")).search(reply)):
            reply = _build_transition_reply(step_index, merged)
    elif not reply:
        reply = f"Got it! Could you also share your {' and '.join(missing_fields)}?"

    mood = parsed.get("mood") if parsed.get("mood") in {"idle", "happy", "concerned"} else "happy"

    return {
        "extracted": clean_extracted,
        "nemo_reply": reply,
        "mood": mood if step_complete or clean_extracted else "idle",
        "step_complete": step_complete,
        "missing_fields": missing_fields,
    }