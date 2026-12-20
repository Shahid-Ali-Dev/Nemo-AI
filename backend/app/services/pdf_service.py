# backend/app/services/pdf_service.py
import json
import re
from google.genai import types
from app.services.ai_fallback import gemini_generate_with_fallback

_CURRENCY_ALIAS_MAP = {
    "₹": "INR",
    "RS": "INR",
    "RS.": "INR",
    "INR": "INR",
    "RUPEE": "INR",
    "RUPEES": "INR",
    "INDIAN RUPEE": "INR",
    "INDIAN RUPEES": "INR",
    "$": "USD",
    "US$": "USD",
    "USD": "USD",
    "DOLLAR": "USD",
    "DOLLARS": "USD",
    "US DOLLAR": "USD",
    "US DOLLARS": "USD",
    "€": "EUR",
    "EUR": "EUR",
    "EURO": "EUR",
    "EUROS": "EUR",
    "£": "GBP",
    "GBP": "GBP",
    "POUND": "GBP",
    "POUNDS": "GBP",
    "BRITISH POUND": "GBP",
    "STERLING": "GBP",
    "C$": "CAD",
    "CA$": "CAD",
    "CAD": "CAD",
    "A$": "AUD",
    "AU$": "AUD",
    "AUD": "AUD",
    "S$": "SGD",
    "SG$": "SGD",
    "SGD": "SGD",
    "AED": "AED",
    "DIRHAM": "AED",
    "DIRHAMS": "AED",
    "¥": "JPY",
    "JPY": "JPY",
    "YEN": "JPY",
    "CHF": "CHF",
}


def normalize_currency_code(raw: str | None, fallback: str | None = "INR") -> str | None:
    """Normalize AI-extracted currency labels, symbols, or names into a 3-letter ISO code."""
    if raw is None:
        return fallback
    cleaned = " ".join(str(raw).strip().upper().split())
    if not cleaned or cleaned in ("UNKNOWN", "N/A", "NONE", "NULL"):
        return fallback
    if cleaned in _CURRENCY_ALIAS_MAP:
        return _CURRENCY_ALIAS_MAP[cleaned]
    # Check 3-letter ISO token anywhere inside e.g. "USD ($)" or "INR - Rupee"
    iso_match = re.search(r"\b([A-Z]{3})\b", cleaned)
    if iso_match and iso_match.group(1) not in ("THE", "AND", "FOR", "NOT"):
        token = iso_match.group(1)
        return _CURRENCY_ALIAS_MAP.get(token, token)
    # Check symbol cues
    for sym, code in (("₹", "INR"), ("€", "EUR"), ("£", "GBP"), ("US$", "USD"), ("CA$", "CAD"), ("A$", "AUD"), ("S$", "SGD"), ("$", "USD"), ("¥", "JPY")):
        if sym in cleaned:
            return code
    return fallback

ALLOWED_CATEGORIES = [
    "Salary & Income",
    "Housing",
    "Groceries",
    "Food & Dining",
    "Transportation",
    "Utilities & Bills",
    "Shopping",
    "Entertainment",
    "Subscriptions",
    "Healthcare",
    "Debt & EMI",
    "Transfers & Savings",
    "Other",
]


def validate_pdf_bytes(pdf_bytes: bytes) -> None:
    if not pdf_bytes or len(pdf_bytes) < 100:
        raise ValueError("The uploaded file appears to be empty.")
    if len(pdf_bytes) > 10 * 1024 * 1024:
        raise ValueError("PDF exceeds the 10 MB limit. Upload a recent 1–3 month statement.")
    if not pdf_bytes[:1024].lstrip().startswith(b"%PDF-"):
        raise ValueError("This file is not a valid PDF document.")
    if b"/Encrypt" in pdf_bytes:
        raise ValueError(
            "This bank statement is password-protected. Unlock/export an unprotected PDF copy and try again."
        )


def build_estimated_profile_from_txns(txns: list[dict], currency: str = "INR") -> dict:
    """Derives an editable onboarding profile estimate from parsed statement transactions."""
    salary_income = 0.0
    other_income = 0.0
    debt_repayment = 0.0
    savings_transfer = 0.0
    buckets = {
        "housing": 0.0,
        "groceries": 0.0,
        "transportation": 0.0,
        "utilities": 0.0,
        "shopping": 0.0,
        "entertainment": 0.0,
        "subscriptions": 0.0,
        "healthcare": 0.0,
        "other": 0.0,
    }
    cat_to_bucket = {
        "Housing": "housing",
        "Groceries": "groceries",
        "Food & Dining": "groceries",
        "Transportation": "transportation",
        "Utilities & Bills": "utilities",
        "Shopping": "shopping",
        "Entertainment": "entertainment",
        "Subscriptions": "subscriptions",
        "Healthcare": "healthcare",
        "Other": "other",
    }

    has_salary_credit = False
    for t in txns:
        amt = abs(float(t.get("amount", 0) or 0))
        cat = t.get("category") or "Other"
        desc = (t.get("description") or "").lower()
        if t.get("type") == "income":
            if cat == "Salary & Income" or "salary" in desc or "payroll" in desc:
                salary_income += amt
                has_salary_credit = True
            else:
                other_income += amt
        else:
            if cat == "Debt & EMI":
                debt_repayment += amt
            elif cat == "Transfers & Savings":
                savings_transfer += amt
            else:
                b = cat_to_bucket.get(cat, "other")
                buckets[b] = round(buckets[b] + amt, 2)

    if salary_income == 0 and other_income > 0:
        salary_income = other_income
        other_income = 0.0

    total_exp = sum(buckets.values()) + debt_repayment
    total_inc = salary_income + other_income
    goals = ["Build savings"]
    challenges = []
    if total_inc > 0 and total_exp > total_inc * 0.85:
        goals.append("Reduce unnecessary spending")
        challenges.append("Spending more than planned")
    if debt_repayment > 0:
        goals.append("Reduce debt")
    if buckets["subscriptions"] > 0:
        goals.append("Manage monthly expenses")
    if not challenges:
        challenges.append("Not knowing how to allocate a paycheck")

    # Normalize rounded integer estimates
    buckets = {k: round(v) for k, v in buckets.items()}
    return {
        "currency": currency,
        "monthly_income": round(salary_income),
        "additional_income": round(other_income),
        "primary_income_source": "Salary" if has_salary_credit else ("Freelance" if other_income > 0 or salary_income > 0 else "Other"),
        "estimated_expenses": buckets,
        "monthly_debt_repayment": round(debt_repayment),
        "detected_savings_transfer": round(savings_transfer),
        "suggested_goals": goals,
        "suggested_challenges": challenges,
        "field_confidence": {
            "monthly_income": "detected" if has_salary_credit else ("estimated" if salary_income > 0 else "missing"),
            "additional_income": "detected" if other_income > 0 else "missing",
            "estimated_expenses": "detected" if sum(buckets.values()) > 0 else "missing",
            "monthly_debt_repayment": "detected" if debt_repayment > 0 else "missing",
            "current_savings": "estimated" if savings_transfer > 0 else "missing",
        },
    }


def parse_bank_statement_pdf(pdf_bytes: bytes) -> dict:
    validate_pdf_bytes(pdf_bytes)

    prompt = f"""Analyze this bank statement PDF carefully.
If this document is NOT a bank statement or financial transaction statement (or contains no readable transactions), return:
{{"is_valid_statement": false, "error_reason": "Clear explanation of why it could not be processed."}}

Otherwise, extract all transactions (up to 120 most recent) and return STRICT JSON matching this exact structure:
{{
  "is_valid_statement": true,
  "bank_name": "Detected bank name or Unknown",
  "statement_period": "e.g., Nov 2026 - Dec 2026",
  "currency": "Exact 3-letter ISO currency code detected from symbols/bank country/text (e.g., USD, INR, EUR, GBP, CAD, AUD, SGD, AED, JPY)",
  "transactions": [
    {{
      "txn_date": "YYYY-MM-DD",
      "description": "Clean merchant or transfer name",
      "amount": 1250.50,
      "type": "income or expense",
      "category": "One of {ALLOWED_CATEGORIES}",
      "is_recurring": true or false
    }}
  ]
}}

Rules:
- Credits/deposits/salaries are type "income". Debits/withdrawals/payments are type "expense".
- Amounts must always be positive numbers.
- Mark `is_recurring: true` for rent, Netflix/Spotify/Apple/YouTube/cloud subscriptions, internet/phone bills, gym, insurance, or EMIs.
- Detect `currency` strictly from the document itself (currency symbols like $/₹/€/£, country/bank name, address, ZIP/IFSC/routing hints). Do NOT assume INR if the document shows USD ($) or another currency.
- Never invent transactions not present in the PDF."""

    response, _used_model = gemini_generate_with_fallback(
        contents=[
            types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf"),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.1,
        ),
    )

    data = json.loads(response.text or "{}")
    if not data.get("is_valid_statement", False):
        raise ValueError(
            data.get("error_reason")
            or "Could not find readable bank transactions in this PDF. Try a standard digital bank statement."
        )

    cleaned_txns = []
    total_income = 0.0
    total_expenses = 0.0
    category_totals: dict[str, float] = {}
    recurring_count = 0

    for idx, t in enumerate(data.get("transactions", [])):
        try:
            amount = round(abs(float(t.get("amount", 0))), 2)
        except (TypeError, ValueError):
            continue
        if amount <= 0:
            continue

        txn_type = "income" if str(t.get("type", "")).lower() == "income" else "expense"
        category = t.get("category") if t.get("category") in ALLOWED_CATEGORIES else "Other"
        is_recurring = bool(t.get("is_recurring", False))

        if txn_type == "income":
            total_income += amount
        else:
            total_expenses += amount
            category_totals[category] = round(category_totals.get(category, 0.0) + amount, 2)

        if is_recurring:
            recurring_count += 1

        cleaned_txns.append(
            {
                "temp_id": f"stmt_{idx}",
                "txn_date": str(t.get("txn_date", ""))[:10] or "2026-12-01",
                "description": str(t.get("description", "Transaction"))[:120],
                "amount": amount,
                "type": txn_type,
                "category": category,
                "is_recurring": is_recurring,
            }
        )

    if not cleaned_txns:
        raise ValueError("No valid transactions were extracted from this PDF.")

    top_category = max(category_totals, key=category_totals.get) if category_totals else "Other"
    detected_currency = normalize_currency_code(data.get("currency"), "INR") or "INR"
    estimated_profile = build_estimated_profile_from_txns(cleaned_txns, detected_currency)

    return {
        "bank_name": data.get("bank_name", "Bank Statement"),
        "statement_period": data.get("statement_period", "Recent Period"),
        "currency": detected_currency,
        "summary": {
            "total_income": round(total_income, 2),
            "total_expenses": round(total_expenses, 2),
            "net_cashflow": round(total_income - total_expenses, 2),
            "transaction_count": len(cleaned_txns),
            "recurring_count": recurring_count,
            "top_expense_category": top_category,
            "category_breakdown": category_totals,
        },
        "estimated_profile": estimated_profile,
        "transactions": cleaned_txns,
    }


def analyze_chat_attachment(
    file_bytes: bytes,
    mime_type: str,
    filename: str,
    user_prompt: str = "",
) -> str:
    """
    Uses Gemini Flash multimodal input to read an uploaded receipt/bill/screenshot/PDF
    and return a crisp, factual extraction that Nemo's financial agent can ground its answer on.
    """
    if not file_bytes or len(file_bytes) < 32:
        raise ValueError("The attached file appears to be empty.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise ValueError("Attachment exceeds the 10 MB limit.")

    safe_mime = (mime_type or "").lower()
    if safe_mime == "application/pdf":
        validate_pdf_bytes(file_bytes)
    elif not safe_mime.startswith("image/"):
        raise ValueError("Only images (JPG, PNG, WebP) and PDF documents are supported.")

    prompt = f"""You are reading a user-uploaded financial attachment inside a personal finance app (filename: "{filename}").
User question/note: "{user_prompt or 'Analyze this file and highlight the important financial details.'}"

Extract ONLY factual information clearly visible in the attachment:
- Document type (e.g., receipt, UPI/payment screenshot, invoice, bank statement, salary slip, bill, or non-financial image).
- Merchant / sender / bank name (if visible).
- Total amount and currency (exact numbers).
- Date / period (if visible).
- Suggested category from: {ALLOWED_CATEGORIES}.
- Key line items or transactions (up to 25 most important, with exact amounts and credit/debit type if visible).
- Any recurring/subscription indicator or due date.
- If image/PDF is blurry, unreadable, or non-financial, state that clearly.

Never invent numbers or details that are not visible. Return concise, structured plain text/bullets."""

    response, _used_model = gemini_generate_with_fallback(
        contents=[
            types.Part.from_bytes(data=file_bytes, mime_type=safe_mime),
            prompt,
        ],
        config=types.GenerateContentConfig(temperature=0.1),
    )
    return (response.text or "").strip() or "Could not extract readable text from this attachment."