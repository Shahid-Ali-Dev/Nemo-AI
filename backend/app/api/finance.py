# backend/app/api/finance.py
import base64
from datetime import date
import json
import time
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from app.services.pdf_export_service import (
    compute_health_score_report,
    generate_dashboard_report_pdf,
    generate_transactions_pdf,
)
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.ai_fallback import groq_chat_with_fallback
from app.services.finance_service import compute_financial_snapshot, compute_monthly_trends
from app.services.pdf_service import normalize_currency_code

router = APIRouter(prefix="/api/finance", tags=["finance"])

# Simple 1-hour in-memory cache for Frankfurter FX API (zero key, free)
_FX_CACHE: dict[str, tuple[float, dict]] = {}
_FX_TTL_SECS = 3600.0
ALLOWED_FX_CODES = ("INR", "USD", "EUR", "GBP")
_FALLBACK_USD_RATES = {
    "USD": 1.0,
    "INR": 92.31,
    "EUR": 0.9342,
    "GBP": 0.7815,
    "CAD": 1.4437,
    "AUD": 1.546,
    "SGD": 1.3017,
    "AED": 3.6725,
    "JPY": 161.5,
    "CHF": 0.8682,
}

ALLOWED_TXN_CATEGORIES = [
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


class SmsParseIn(BaseModel):
    text: str = Field(min_length=5, max_length=1500)


class TransactionIn(BaseModel):
    type: str = Field(pattern="^(income|expense)$")
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=60)
    description: str = ""
    txn_date: str | None = None
    frequency: str = "one_time"
    is_recurring: bool = False


class BulkStatementTxnIn(BaseModel):
    txn_date: str = ""
    description: str = ""
    amount: float = Field(gt=0)
    type: str = "expense"
    category: str = "Other"
    is_recurring: bool = False


class BulkImportIn(BaseModel):
    transactions: list[BulkStatementTxnIn] = Field(default_factory=list)
    source: str = "statement"
    mark_statement_uploaded: bool = True
    # Optional currency audit metadata (purely informational for response)
    original_currency: str | None = None
    saved_currency: str | None = None
    fx_rate_applied: float | None = None


class BudgetUpsertIn(BaseModel):
    category: str = Field(min_length=1, max_length=60)  # 'overall' or category name
    monthly_limit: float = Field(ge=0)
    month_key: str | None = None


class GoalIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target_amount: float = Field(gt=0)
    current_amount: float = Field(default=0, ge=0)
    target_date: str | None = None
    icon: str = "target"


class GoalUpdateIn(BaseModel):
    name: str | None = None
    target_amount: float | None = Field(default=None, gt=0)
    current_amount: float | None = Field(default=None, ge=0)
    add_amount: float | None = None  # Quick "+ Add ₹1,000" contribution
    target_date: str | None = None


def _parse_date(val: str | None) -> date:
    if not val:
        return date.today()
    try:
        return date.fromisoformat(val[:10])
    except ValueError:
        return date.today()


def _serialize_txn(r) -> dict:
    return {
        "id": str(r["id"]),
        "type": r["type"],
        "amount": float(r["amount"]),
        "category": r["category"],
        "description": r["description"],
        "txn_date": r["txn_date"].isoformat(),
        "frequency": r["frequency"] or "one_time",
        "source": r["source"],
        "is_actual": bool(r["is_actual"]),
        "is_recurring": bool(r["is_recurring"]),
    }


@router.get("/dashboard")
async def get_dashboard(
    month: str | None = Query(default=None),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        return await compute_financial_snapshot(conn, user_id, month)


@router.get("/trends")
async def get_trends(
    months: int = Query(default=6, ge=2, le=12),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        return await compute_monthly_trends(conn, user_id, months)


# --- TRANSACTIONS (INCOME & EXPENSES) ---

@router.get("/transactions")
async def list_transactions(
    txn_type: str | None = Query(default=None, alias="type"),
    category: str | None = Query(default=None),
    month: str | None = Query(default=None),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    clauses = ["user_id = $1"]
    params: list = [user_id]

    if txn_type in ("income", "expense"):
        params.append(txn_type)
        clauses.append(f"type = ${len(params)}")
    if category and category != "All":
        params.append(category)
        clauses.append(f"category = ${len(params)}")
    if month and month != "all":
        params.append(month)
        clauses.append(f"to_char(txn_date, 'YYYY-MM') = ${len(params)}")

    sql = f"""
        SELECT id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
        FROM transactions
        WHERE {' AND '.join(clauses)}
        ORDER BY txn_date DESC, created_at DESC
        LIMIT 200
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *params)
    return {"transactions": [_serialize_txn(r) for r in rows]}


@router.post("/transactions", status_code=status.HTTP_201_CREATED)
async def create_transaction(
    payload: TransactionIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    parsed_date = _parse_date(payload.txn_date)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO transactions
                (user_id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual', TRUE, $8)
            RETURNING id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
            """,
            user_id,
            payload.type,
            payload.amount,
            payload.category.strip(),
            payload.description.strip(),
            parsed_date,
            payload.frequency,
            payload.is_recurring,
        )
    return {"transaction": _serialize_txn(row)}


@router.post("/transactions/bulk-import", status_code=status.HTTP_201_CREATED)
async def bulk_import_transactions(
    payload: BulkImportIn,
    user_id: str = Depends(get_current_user_id),
):
    """Safely deduplicate & import statement/bank-sync transactions without overwriting financial_profiles."""
    if not payload.transactions:
        return {"imported_count": 0, "skipped_duplicates": 0}

    safe_source = payload.source if payload.source in ("statement", "bank_sync", "manual") else "statement"
    pool = get_pool()
    imported_count = 0
    skipped_duplicates = 0

    async with pool.acquire() as conn:
        async with conn.transaction():
            existing_rows = await conn.fetch(
                "SELECT txn_date, amount, description FROM transactions WHERE user_id = $1",
                user_id,
            )
            existing_sigs = {
                (r["txn_date"].isoformat(), round(float(r["amount"])), (r["description"] or "").lower().strip())
                for r in existing_rows
            }
            for txn in payload.transactions:
                parsed_date = _parse_date(txn.txn_date)
                clean_amt = round(abs(float(txn.amount)), 2)
                if clean_amt <= 0:
                    continue
                clean_desc = (txn.description or "").strip()[:120]
                clean_cat = txn.category.strip()[:60] if txn.category else "Other"
                if clean_cat not in ALLOWED_TXN_CATEGORIES:
                    clean_cat = "Other"
                sig = (parsed_date.isoformat(), round(clean_amt), clean_desc.lower())
                if sig in existing_sigs:
                    skipped_duplicates += 1
                    continue
                existing_sigs.add(sig)
                await conn.execute(
                    """
                    INSERT INTO transactions
                        (user_id, type, amount, category, description, txn_date, source, is_actual, is_recurring)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8)
                    """,
                    user_id,
                    "income" if str(txn.type).lower() == "income" else "expense",
                    clean_amt,
                    clean_cat,
                    clean_desc,
                    parsed_date,
                    safe_source,
                    bool(txn.is_recurring),
                )
                imported_count += 1

            if payload.mark_statement_uploaded and imported_count > 0:
                await conn.execute(
                    """
                    UPDATE financial_profiles
                    SET statement_uploaded = TRUE, updated_at = NOW()
                    WHERE user_id = $1
                    """,
                    user_id,
                )

    return {
        "imported_count": imported_count,
        "skipped_duplicates": skipped_duplicates,
        "original_currency": payload.original_currency,
        "saved_currency": payload.saved_currency,
        "fx_rate_applied": payload.fx_rate_applied,
    }


@router.put("/transactions/{txn_id}")
async def update_transaction(
    txn_id: str,
    payload: TransactionIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    parsed_date = _parse_date(payload.txn_date)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE transactions
            SET type = $3, amount = $4, category = $5, description = $6,
                txn_date = $7, frequency = $8, is_recurring = $9
            WHERE id = $1 AND user_id = $2
            RETURNING id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
            """,
            txn_id,
            user_id,
            payload.type,
            payload.amount,
            payload.category.strip(),
            payload.description.strip(),
            parsed_date,
            payload.frequency,
            payload.is_recurring,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return {"transaction": _serialize_txn(row)}


@router.delete("/transactions/{txn_id}")
async def delete_transaction(
    txn_id: str,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        res = await conn.execute(
            "DELETE FROM transactions WHERE id = $1 AND user_id = $2", txn_id, user_id
        )
    if res == "DELETE 0":
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return {"deleted": True, "id": txn_id}


# --- BUDGETS ---

@router.post("/budgets")
async def upsert_budget(
    payload: BudgetUpsertIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    month_key = payload.month_key or date.today().strftime("%Y-%m")
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO budgets (user_id, category, monthly_limit, month_key)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id, category, month_key)
            DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit
            RETURNING id, category, monthly_limit, month_key
            """,
            user_id,
            payload.category.strip(),
            payload.monthly_limit,
            month_key,
        )
    return {
        "budget": {
            "id": str(row["id"]),
            "category": row["category"],
            "monthly_limit": float(row["monthly_limit"]),
            "month_key": row["month_key"],
        }
    }


@router.delete("/budgets/{budget_id}")
async def delete_budget(budget_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM budgets WHERE id = $1 AND user_id = $2", budget_id, user_id
        )
    return {"deleted": True}


# --- SAVINGS GOALS ---

@router.post("/goals", status_code=status.HTTP_201_CREATED)
async def create_goal(payload: GoalIn, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    target_dt = _parse_date(payload.target_date) if payload.target_date else None
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO savings_goals (user_id, name, target_amount, current_amount, target_date, icon)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, name, target_amount, current_amount, target_date, icon
            """,
            user_id,
            payload.name.strip(),
            payload.target_amount,
            payload.current_amount,
            target_dt,
            payload.icon,
        )
    return {
        "goal": {
            "id": str(row["id"]),
            "name": row["name"],
            "target_amount": float(row["target_amount"]),
            "current_amount": float(row["current_amount"]),
            "target_date": row["target_date"].isoformat() if row["target_date"] else None,
            "icon": row["icon"],
        }
    }


@router.put("/goals/{goal_id}")
async def update_goal(
    goal_id: str,
    payload: GoalUpdateIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT * FROM savings_goals WHERE id = $1 AND user_id = $2", goal_id, user_id
        )
        if not existing:
            raise HTTPException(status_code=404, detail="Savings goal not found.")

        new_name = payload.name.strip() if payload.name is not None else existing["name"]
        new_target = payload.target_amount if payload.target_amount is not None else float(existing["target_amount"])
        if payload.add_amount is not None:
            new_current = max(0.0, float(existing["current_amount"]) + payload.add_amount)
        elif payload.current_amount is not None:
            new_current = payload.current_amount
        else:
            new_current = float(existing["current_amount"])

        new_target_date = (
            _parse_date(payload.target_date)
            if payload.target_date is not None and payload.target_date.strip()
            else existing["target_date"]
        )

        row = await conn.fetchrow(
            """
            UPDATE savings_goals
            SET name = $3, target_amount = $4, current_amount = $5, target_date = $6
            WHERE id = $1 AND user_id = $2
            RETURNING id, name, target_amount, current_amount, target_date, icon
            """,
            goal_id,
            user_id,
            new_name,
            new_target,
            new_current,
            new_target_date,
        )
    return {
        "goal": {
            "id": str(row["id"]),
            "name": row["name"],
            "target_amount": float(row["target_amount"]),
            "current_amount": float(row["current_amount"]),
            "target_date": row["target_date"].isoformat() if row["target_date"] else None,
            "icon": row["icon"],
        }
    }


@router.delete("/goals/{goal_id}")
async def delete_goal(goal_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM savings_goals WHERE id = $1 AND user_id = $2", goal_id, user_id
        )
    return {"deleted": True}


# --- QUICK SMS / UPI ALERT PARSER ---

@router.post("/parse-sms")
async def parse_sms_transaction(
    payload: SmsParseIn,
    _user_id: str = Depends(get_current_user_id),
):
    today_iso = date.today().isoformat()
    system_prompt = (
        f"Extract ONE financial transaction from this bank/UPI/card SMS or alert text. Today is {today_iso}.\n"
        f"Categories allowed: {ALLOWED_TXN_CATEGORIES}.\n"
        "Return STRICT JSON:\n"
        "{\n"
        '  "is_transaction": true or false,\n'
        '  "type": "expense" or "income",\n'
        '  "amount": positive number,\n'
        '  "currency": "3-letter ISO code if explicitly visible (e.g. USD, INR, EUR, GBP, AED, SGD), or null if no currency clue is present",\n'
        '  "category": "one of allowed categories",\n'
        '  "description": "short clean merchant/sender name",\n'
        f'  "txn_date": "YYYY-MM-DD (default {today_iso} if missing)",\n'
        '  "is_recurring": true or false,\n'
        '  "reason": "only if is_transaction is false"\n'
        "}\n"
        "Rules: Debited/spent/paid/sent -> expense. Credited/received/salary/refund -> income. Never invent amounts."
    )
    try:
        resp, _model = await groq_chat_with_fallback(
            temperature=0.05,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": payload.text.strip()},
            ],
        )
        parsed = json.loads(resp.choices[0].message.content or "{}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not parse alert text right now: {str(exc)[:100]}")

    if not parsed.get("is_transaction"):
        raise HTTPException(
            status_code=422,
            detail=parsed.get("reason") or "Couldn't find a valid debit/credit transaction in that text.",
        )

    try:
        amt = round(abs(float(parsed.get("amount", 0))), 2)
    except (TypeError, ValueError):
        amt = 0.0
    if amt <= 0:
        raise HTTPException(status_code=422, detail="Could not detect a valid transaction amount.")

    cat = parsed.get("category") if parsed.get("category") in ALLOWED_TXN_CATEGORIES else "Other"
    txn_type = "income" if str(parsed.get("type", "")).lower() == "income" else "expense"
    parsed_date = _parse_date(str(parsed.get("txn_date") or today_iso)).isoformat()
    detected_currency = normalize_currency_code(parsed.get("currency"), fallback=None)

    return {
        "parsed": {
            "type": txn_type,
            "amount": amt,
            "currency": detected_currency,
            "category": cat,
            "description": str(parsed.get("description") or cat)[:120],
            "txn_date": parsed_date,
            "is_recurring": bool(parsed.get("is_recurring", cat == "Subscriptions")),
        }
    }


class ExportPdfTxn(BaseModel):
    txn_date: str = ""
    type: str = "expense"
    category: str = "Other"
    description: str = ""
    amount: float = 0.0
    is_recurring: bool = False


class ExportPdfRequest(BaseModel):
    period_label: str = "Statement"
    period_tag: str = "statement"
    currency: str = "INR"
    income: float = 0.0
    expense: float = 0.0
    net: float = 0.0
    transactions: list[ExportPdfTxn] = Field(default_factory=list)


class ExportReportRequest(BaseModel):
    month: str | None = None
    period_label: str | None = None
    format: str = Field(default="pdf", pattern="^(pdf|csv|xls|json)$")
    include_visuals: bool = True
    include_budgets_goals: bool = True
    include_recommendations: bool = True
    include_transactions: bool = True
    trend_months: int = Field(default=6, ge=2, le=12)


def _xml_esc(val: object) -> str:
    return (
        str(val or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&apos;")
    )


def _csv_esc(val: object) -> str:
    s = str(val or "").replace('"', '""')
    return f'"{s}"'


def _month_label_long(month_key: str) -> str:
    months_long = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    ]
    parts = (month_key or "").split("-")
    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
        m = int(parts[1])
        if 1 <= m <= 12:
            return f"{months_long[m - 1]} {parts[0]}"
    return month_key or "Current Month"


@router.post("/export-report")
async def export_dashboard_report(
    payload: ExportReportRequest,
    encoding: str = Query(default="binary"),
    user_id: str = Depends(get_current_user_id),
):
    """Export a comprehensive dashboard report (PDF with charts, multi-sheet Excel, CSV, or JSON)."""
    target_month = (payload.month or date.today().strftime("%Y-%m")).strip()
    if len(target_month) != 7 or target_month[4] != "-":
        target_month = date.today().strftime("%Y-%m")
    period_label = (payload.period_label or _month_label_long(target_month)).strip()

    pool = get_pool()
    async with pool.acquire() as conn:
        snapshot = await compute_financial_snapshot(conn, user_id, target_month)
        trends = await compute_monthly_trends(conn, user_id, payload.trend_months)
        txn_rows = await conn.fetch(
            """
            SELECT id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
            FROM transactions
            WHERE user_id = $1 AND to_char(txn_date, 'YYYY-MM') = $2
            ORDER BY txn_date DESC, created_at DESC
            LIMIT 1000
            """,
            user_id,
            target_month,
        )
    all_txns = [_serialize_txn(r) for r in txn_rows]
    health = compute_health_score_report(snapshot)
    currency = (snapshot.get("currency") or "INR").upper()
    s = snapshot.get("summary") or {}
    safe_tag = "".join(ch for ch in target_month if ch.isalnum() or ch in "-_") or "report"
    file_name = f"nemo_report_{safe_tag}.{payload.format}"

    if payload.format == "pdf":
        data_bytes = generate_dashboard_report_pdf(
            snapshot=snapshot,
            trends=trends,
            transactions=all_txns,
            period_label=period_label,
            include_visuals=payload.include_visuals,
            include_budgets_goals=payload.include_budgets_goals,
            include_recommendations=payload.include_recommendations,
            include_transactions=payload.include_transactions,
        )
        mime_type = "application/pdf"
    elif payload.format == "json":
        body_obj = {
            "exported_at": date.today().isoformat(),
            "period_key": target_month,
            "period_label": period_label,
            "currency": currency,
            "user_name": snapshot.get("user_name"),
            "summary": s,
            "health_score": health,
            "expense_breakdown": snapshot.get("expense_breakdown") or [],
            "trends": trends,
            "overall_budget": snapshot.get("overall_budget") if payload.include_budgets_goals else None,
            "category_budgets": (snapshot.get("category_budgets") or []) if payload.include_budgets_goals else [],
            "savings_goals": (snapshot.get("savings_goals") or []) if payload.include_budgets_goals else [],
            "recurring_transactions": (snapshot.get("recurring_transactions") or []) if payload.include_budgets_goals else [],
            "insights": (snapshot.get("insights") or []) if payload.include_recommendations else [],
            "recommendations": health["recommendations"] if payload.include_recommendations else [],
            "transactions": all_txns if payload.include_transactions else [],
        }
        data_bytes = json.dumps(body_obj, indent=2).encode("utf-8")
        mime_type = "application/json;charset=utf-8"
    elif payload.format == "csv":
        lines = [
            f"NEMO AI FINANCIAL REPORT,{_csv_esc(period_label)},Currency,{currency}",
            "",
            "SUMMARY METRIC,VALUE,BASIS",
            f"Available Balance,{s.get('available_balance', 0):.2f},{s.get('balance_basis', '')}",
            f"Total Income,{s.get('total_income', 0):.2f},{s.get('income_basis', '')}",
            f"Total Expenses,{s.get('total_expenses', 0):.2f},{s.get('expense_basis', '')}",
            f"Total Savings,{s.get('savings_amount', 0):.2f},{s.get('savings_basis', '')}",
            f"Savings Rate (%),{health['savings_rate_pct']},computed",
            f"Health Score,{health['total']}/100,{health['grade']}",
            f"Emergency Runway (months),{health['runway_months']},computed",
            "",
            "EXPENSE BREAKDOWN,AMOUNT,SHARE (%)",
        ]
        for sl in snapshot.get("expense_breakdown") or []:
            lines.append(f"{_csv_esc(sl['category'])},{sl['amount']:.2f},{sl['percentage']:.1f}")
        if payload.include_budgets_goals:
            b_all = ([snapshot["overall_budget"]] if snapshot.get("overall_budget") else []) + (snapshot.get("category_budgets") or [])
            if b_all:
                lines += ["", "BUDGET CATEGORY,SPENT,LIMIT,USED (%),STATUS"]
                for b in b_all:
                    lines.append(f"{_csv_esc(b['category'])},{b['spent']:.2f},{b['monthly_limit']:.2f},{b['percent_used']:.1f},{b['status']}")
            if snapshot.get("savings_goals"):
                lines += ["", "SAVINGS GOAL,CURRENT,TARGET,PROGRESS (%),TARGET DATE"]
                for g in snapshot["savings_goals"]:
                    lines.append(f"{_csv_esc(g['name'])},{g['current_amount']:.2f},{g['target_amount']:.2f},{g['progress_pct']:.1f},{g.get('target_date') or ''}")
        if payload.include_recommendations:
            lines += ["", "RECOMMENDATION / INSIGHT,PRIORITY,DETAIL"]
            for ins in snapshot.get("insights") or []:
                lines.append(f"{_csv_esc(ins['title'])},{ins['type'].upper()},{_csv_esc(ins['body'])}")
            for rec in health["recommendations"]:
                lines.append(f"{_csv_esc(rec['title'])},{rec['priority']} ({rec['upside']}),{_csv_esc(rec['detail'])}")
        if payload.include_transactions:
            lines += ["", "DATE,TYPE,CATEGORY,DESCRIPTION,AMOUNT,SOURCE,RECURRING"]
            for t in all_txns:
                lines.append(
                    f"{t['txn_date']},{t['type']},{_csv_esc(t['category'])},{_csv_esc(t['description'])},{t['amount']:.2f},{t['source']},{'Yes' if t['is_recurring'] else 'No'}"
                )
        data_bytes = "\n".join(lines).encode("utf-8")
        mime_type = "text/csv;charset=utf-8"
    else:  # xls multi-sheet workbook
        def _sheet(name: str, headers: list[str], rows: list[list[tuple[str, object]]]) -> str:
            h_cells = "".join(f'<Cell><Data ss:Type="String">{_xml_esc(h)}</Data></Cell>' for h in headers)
            body_rows = []
            for r in rows:
                cells = "".join(
                    f'<Cell><Data ss:Type="{dt}">{_xml_esc(val)}</Data></Cell>' for dt, val in r
                )
                body_rows.append(f"<Row>{cells}</Row>")
            return (
                f'<Worksheet ss:Name="{_xml_esc(name)}"><Table>'
                f'<Row ss:StyleID="hdr">{h_cells}</Row>'
                f'{"".join(body_rows)}'
                f"</Table></Worksheet>"
            )

        sheets = [
            _sheet(
                "Summary & Health",
                ["Metric", "Value", "Notes"],
                [
                    [("String", "Period"), ("String", period_label), ("String", f"Currency: {currency}")],
                    [("String", "Available Balance"), ("Number", round(float(s.get("available_balance") or 0), 2)), ("String", s.get("balance_basis", ""))],
                    [("String", "Total Income"), ("Number", round(float(s.get("total_income") or 0), 2)), ("String", s.get("income_basis", ""))],
                    [("String", "Total Expenses"), ("Number", round(float(s.get("total_expenses") or 0), 2)), ("String", s.get("expense_basis", ""))],
                    [("String", "Total Savings"), ("Number", round(float(s.get("savings_amount") or 0), 2)), ("String", s.get("savings_basis", ""))],
                    [("String", "Savings Rate (%)"), ("Number", health["savings_rate_pct"]), ("String", "Of total income")],
                    [("String", "Health Score"), ("Number", health["total"]), ("String", f"{health['grade']} (out of 100)")],
                    [("String", "Emergency Runway (months)"), ("Number", health["runway_months"]), ("String", "Savings / monthly spend")],
                ],
            ),
            _sheet(
                "Category Breakdown",
                ["Category", f"Amount ({currency})", "Share (%)"],
                [
                    [("String", sl["category"]), ("Number", round(float(sl["amount"]), 2)), ("Number", round(float(sl["percentage"]), 1))]
                    for sl in (snapshot.get("expense_breakdown") or [])
                ],
            ),
        ]
        if trends and trends.get("months"):
            sheets.append(
                _sheet(
                    "6-Month Trends",
                    ["Month", f"Income ({currency})", f"Expenses ({currency})", f"Savings ({currency})"],
                    [
                        [
                            ("String", m["month_key"]),
                            ("Number", round(float(m["income"]), 2)),
                            ("Number", round(float(m["expenses"]), 2)),
                            ("Number", round(float(m["savings"]), 2)),
                        ]
                        for m in trends["months"]
                    ],
                )
            )
        if payload.include_budgets_goals:
            b_all = ([snapshot["overall_budget"]] if snapshot.get("overall_budget") else []) + (snapshot.get("category_budgets") or [])
            sheets.append(
                _sheet(
                    "Budgets & Goals",
                    ["Type", "Name / Category", f"Current / Spent ({currency})", f"Limit / Target ({currency})", "Progress (%)", "Status / Target Date"],
                    [
                        [
                            ("String", "Budget"),
                            ("String", b["category"]),
                            ("Number", round(float(b["spent"]), 2)),
                            ("Number", round(float(b["monthly_limit"]), 2)),
                            ("Number", round(float(b["percent_used"]), 1)),
                            ("String", b["status"]),
                        ]
                        for b in b_all
                    ]
                    + [
                        [
                            ("String", "Goal"),
                            ("String", g["name"]),
                            ("Number", round(float(g["current_amount"]), 2)),
                            ("Number", round(float(g["target_amount"]), 2)),
                            ("Number", round(float(g["progress_pct"]), 1)),
                            ("String", g.get("target_date") or "Open"),
                        ]
                        for g in (snapshot.get("savings_goals") or [])
                    ],
                )
            )
        if payload.include_recommendations:
            rec_rows = [
                [("String", ins["type"].upper()), ("String", ins["title"]), ("String", ins["body"]), ("String", "")]
                for ins in (snapshot.get("insights") or [])
            ] + [
                [("String", rec["priority"]), ("String", rec["title"]), ("String", rec["detail"]), ("String", rec["upside"])]
                for rec in health["recommendations"]
            ]
            sheets.append(_sheet("Recommendations", ["Type / Priority", "Title", "Detail", "Score Upside"], rec_rows))
        if payload.include_transactions:
            sheets.append(
                _sheet(
                    "Transactions",
                    ["Date", "Type", "Category", "Description", f"Amount ({currency})", "Source", "Recurring"],
                    [
                        [
                            ("String", t["txn_date"]),
                            ("String", t["type"]),
                            ("String", t["category"]),
                            ("String", t["description"] or t["category"]),
                            ("Number", round(float(t["amount"]), 2)),
                            ("String", t["source"]),
                            ("String", "Yes" if t["is_recurring"] else "No"),
                        ]
                        for t in all_txns
                    ],
                )
            )
        xml = (
            '<?xml version="1.0"?>'
            '<?mso-application progid="Excel.Sheet"?>'
            '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
            '<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#E6F6F5" ss:Pattern="Solid"/></Style></Styles>'
            f'{"".join(sheets)}'
            "</Workbook>"
        )
        data_bytes = xml.encode("utf-8")
        mime_type = "application/vnd.ms-excel;charset=utf-8"

    if encoding == "base64":
        return {
            "filename": file_name,
            "mime_type": mime_type,
            "base64": base64.b64encode(data_bytes).decode("ascii"),
        }

    return Response(
        content=data_bytes,
        media_type=mime_type,
        headers={"Content-Disposition": f'attachment; filename="{file_name}"'},
    )


@router.post("/export-pdf")
async def export_transactions_pdf(
    payload: ExportPdfRequest,
    encoding: str = Query(default="binary"),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        user_name = await conn.fetchval("SELECT full_name FROM users WHERE id = $1", user_id) or ""

    pdf_bytes = generate_transactions_pdf(
        period_label=payload.period_label,
        currency=payload.currency,
        income=payload.income,
        expense=payload.expense,
        net=payload.net,
        transactions=[t.model_dump() for t in payload.transactions],
        user_name=user_name,
    )
    safe_tag = "".join(ch for ch in (payload.period_tag or "statement") if ch.isalnum() or ch in "-_")
    file_name = f"nemo_transactions_{safe_tag or 'statement'}.pdf"

    if encoding == "base64":
        return {
            "filename": file_name,
            "mime_type": "application/pdf",
            "base64": base64.b64encode(pdf_bytes).decode("ascii"),
        }

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{file_name}"'},
    )


# --- LIVE FX RATES (Frankfurter API — free, no key required) ---

@router.get("/fx-rates")
async def get_fx_rates(
    base: str = Query(default="INR"),
    to: str | None = Query(default=None),
):
    base_code = (base or "INR").strip().upper()
    if len(base_code) != 3 or not base_code.isalpha():
        base_code = "INR"

    requested_targets: list[str] = []
    if to:
        for tok in to.split(","):
            code = tok.strip().upper()
            if len(code) == 3 and code.isalpha() and code != base_code and code not in requested_targets:
                requested_targets.append(code)
    if not requested_targets:
        requested_targets = [c for c in ALLOWED_FX_CODES if c != base_code]
        if base_code not in ALLOWED_FX_CODES:
            requested_targets = list(ALLOWED_FX_CODES)

    cache_key = f"{base_code}:{','.join(sorted(requested_targets))}"
    now = time.monotonic()
    cached = _FX_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _FX_TTL_SECS:
        return cached[1]

    targets = ",".join(requested_targets)
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
        # Primary: Frankfurter v1 API (frankfurter.app 301-redirects here)
        try:
            res = await client.get(f"https://api.frankfurter.dev/v1/latest?from={base_code}&to={targets}")
            res.raise_for_status()
            data = res.json()
            raw_rates = data.get("rates") or {}
            # Only return immediately if all requested targets are covered (e.g., AED isn't on Frankfurter)
            if all(t in raw_rates for t in requested_targets):
                payload = {
                    "base": base_code,
                    "date": data.get("date") or date.today().isoformat(),
                    "rates": {base_code: 1.0, **raw_rates},
                    "source": "frankfurter",
                }
                _FX_CACHE[cache_key] = (now, payload)
                return payload
        except Exception:
            pass

        # Secondary live source: ExchangeRate-API open endpoint (covers AED and 160+ currencies)
        try:
            res2 = await client.get(f"https://open.er-api.com/v6/latest/{base_code}")
            res2.raise_for_status()
            data2 = res2.json()
            all_rates = data2.get("rates") or {}
            if all_rates:
                rates_map = {base_code: 1.0}
                for t in requested_targets:
                    if t in all_rates:
                        rates_map[t] = round(float(all_rates[t]), 4)
                if len(rates_map) > 1:
                    payload = {
                        "base": base_code,
                        "date": date.today().isoformat(),
                        "rates": rates_map,
                        "source": "frankfurter",
                    }
                    _FX_CACHE[cache_key] = (now, payload)
                    return payload
        except Exception:
            pass

    # Graceful static fallback (refreshed Dec 2026) so UI stays responsive offline
    b_rate = _FALLBACK_USD_RATES.get(base_code)
    if b_rate:
        rates_out = {base_code: 1.0}
        for k in set(requested_targets) | set(ALLOWED_FX_CODES):
            if k in _FALLBACK_USD_RATES and k != base_code:
                rates_out[k] = round(_FALLBACK_USD_RATES[k] / b_rate, 4)
        return {
            "base": base_code,
            "date": date.today().isoformat(),
            "rates": rates_out,
            "source": "fallback",
        }
    raise HTTPException(
        status_code=503,
        detail=f"Live exchange rate unavailable for {base_code}. Please enter a custom rate.",
    )