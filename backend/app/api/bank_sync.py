# backend/app/api/bank_sync.py
import asyncio
from datetime import date
import httpx
from fastapi import APIRouter, HTTPException
from app.core.config import settings
from app.services.pdf_service import build_estimated_profile_from_txns

router = APIRouter(prefix="/api/bank", tags=["bank"])
PLAID_BASE = "https://sandbox.plaid.com"

PLAID_CAT_MAP = {
    "INCOME": "Salary & Income",
    "RENT_AND_UTILITIES": "Housing",
    "FOOD_AND_DRINK": "Food & Dining",
    "TRANSPORTATION": "Transportation",
    "TRAVEL": "Transportation",
    "GENERAL_MERCHANDISE": "Shopping",
    "ENTERTAINMENT": "Entertainment",
    "MEDICAL": "Healthcare",
    "LOAN_PAYMENTS": "Debt & EMI",
    "TRANSFER_OUT": "Transfers & Savings",
    "TRANSFER_IN": "Salary & Income",
}


@router.post("/plaid-sandbox-sync")
async def plaid_sandbox_sync():
    if not settings.PLAID_CLIENT_ID or not settings.PLAID_SECRET:
        raise HTTPException(
            status_code=400,
            detail="Add PLAID_CLIENT_ID and PLAID_SECRET to backend/.env to enable live Sandbox bank sync.",
        )

    creds = {"client_id": settings.PLAID_CLIENT_ID, "secret": settings.PLAID_SECRET}

    async with httpx.AsyncClient(timeout=25.0) as client:
        # 1. Create Sandbox public token for First Platypus Bank
        pub_res = await client.post(
            f"{PLAID_BASE}/sandbox/public_token/create",
            json={
                **creds,
                "institution_id": "ins_109508",
                "initial_products": ["transactions"],
                "options": {"transactions": {"days_requested": 30}},
            },
        )
        if pub_res.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Plaid sandbox init failed: {pub_res.text[:140]}")
        public_token = pub_res.json()["public_token"]

        # 2. Exchange for access_token
        ex_res = await client.post(
            f"{PLAID_BASE}/item/public_token/exchange",
            json={**creds, "public_token": public_token},
        )
        if ex_res.status_code != 200:
            raise HTTPException(status_code=502, detail="Plaid token exchange failed.")
        access_token = ex_res.json()["access_token"]

        # 3. Sync transactions (Plaid Sandbox may return empty on the very first call while seeding)
        added = []
        cursor = None
        for _ in range(4):
            body = {**creds, "access_token": access_token, "count": 50}
            if cursor:
                body["cursor"] = cursor
            sync_res = await client.post(f"{PLAID_BASE}/transactions/sync", json=body)
            data = sync_res.json()
            added.extend(data.get("added", []))
            cursor = data.get("next_cursor")
            if added:
                break
            await asyncio.sleep(1.5)

    txns = []
    total_income = 0.0
    total_expenses = 0.0
    recurring_count = 0
    category_totals: dict[str, float] = {}
    today_iso = date.today().isoformat()

    for idx, t in enumerate(added[:40]):
        raw_amt = float(t.get("amount", 0))
        if raw_amt == 0:
            continue
        # In Plaid, positive amounts are debits (expenses) and negative amounts are credits (income)
        txn_type = "income" if raw_amt < 0 else "expense"
        amt = round(abs(raw_amt), 2)
        pfc = (t.get("personal_finance_category") or {}).get("primary", "")
        cat = PLAID_CAT_MAP.get(pfc, "Other")
        is_rec = cat in ("Subscriptions", "Housing", "Debt & EMI")

        if txn_type == "income":
            total_income += amt
        else:
            total_expenses += amt
            category_totals[cat] = round(category_totals.get(cat, 0.0) + amt, 2)
        if is_rec:
            recurring_count += 1

        txns.append(
            {
                "temp_id": f"plaid_{idx}",
                "txn_date": t.get("date") or today_iso,
                "description": (t.get("merchant_name") or t.get("name") or "Bank Transaction")[:120],
                "amount": amt,
                "type": txn_type,
                "category": cat,
                "is_recurring": is_rec,
            }
        )

    top_category = max(category_totals, key=category_totals.get) if category_totals else "Other"
    estimated_profile = build_estimated_profile_from_txns(txns, "USD")

    return {
        "bank_name": "First Platypus Bank (Plaid Sandbox)",
        "statement_period": "Last 30 Days (Live API Sync)",
        "currency": "USD",
        "summary": {
            "total_income": round(total_income, 2),
            "total_expenses": round(total_expenses, 2),
            "net_cashflow": round(total_income - total_expenses, 2),
            "transaction_count": len(txns),
            "recurring_count": recurring_count,
            "top_expense_category": top_category,
            "category_breakdown": category_totals,
        },
        "estimated_profile": estimated_profile,
        "transactions": txns,
    }