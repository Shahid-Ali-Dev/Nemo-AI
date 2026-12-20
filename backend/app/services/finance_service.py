# backend/app/services/finance_service.py
import calendar
import json
import re
from datetime import date
import asyncpg


def _merchant_key(description: str, category: str) -> str:
    """Normalizes merchant descriptions so duplicate charges like 'Netflix Standard' & 'NETFLIX.COM' collapse cleanly."""
    base = (description or category or "").lower().strip()
    base = re.sub(r"\b(standard|premium|duo|family|basic|plan|monthly|annual|bill|auto|debit|upi|transfer|com|in)\b", " ", base)
    base = re.sub(r"[^a-z]+", " ", base).strip()
    tokens = base.split()
    return tokens[0] if tokens else (category or "other").lower().strip()

CATEGORY_COLORS = {
    "Housing": "#0B162C",
    "Groceries": "#0EA5A4",
    "Food & Dining": "#F97316",
    "Transportation": "#3B82F6",
    "Utilities & Bills": "#8B5CF6",
    "Shopping": "#EC4899",
    "Entertainment": "#F59E0B",
    "Subscriptions": "#EF4444",
    "Healthcare": "#10B981",
    "Debt & EMI": "#64748B",
    "Transfers & Savings": "#14B8A6",
    "Other": "#94A3B8",
}

ESTIMATE_KEY_TO_CATEGORY = {
    "housing": "Housing",
    "groceries": "Groceries",
    "transportation": "Transportation",
    "utilities": "Utilities & Bills",
    "shopping": "Shopping",
    "entertainment": "Entertainment",
    "subscriptions": "Subscriptions",
    "healthcare": "Healthcare",
    "other": "Other",
}


CURRENCY_SYMBOLS = {
    "INR": "₹",
    "USD": "$",
    "EUR": "€",
    "GBP": "£",
    "CAD": "CA$",
    "AUD": "A$",
    "SGD": "S$",
    "AED": "AED ",
    "JPY": "¥",
    "CHF": "CHF ",
}


def _sym(currency: str | None) -> str:
    code = (currency or "INR").strip().upper()
    return CURRENCY_SYMBOLS.get(code, "₹")


def _parse_json(val, default):
    if val is None:
        return default
    if isinstance(val, str):
        try:
            return json.loads(val)
        except json.JSONDecodeError:
            return default
    return val


async def compute_financial_snapshot(
    conn: asyncpg.Connection, user_id: str, month_key: str | None = None
) -> dict:
    month_key = month_key or date.today().strftime("%Y-%m")

    user_row = await conn.fetchrow(
        "SELECT full_name, currency FROM users WHERE id = $1", user_id
    )
    profile = await conn.fetchrow(
        "SELECT * FROM financial_profiles WHERE user_id = $1", user_id
    )
    txn_rows = await conn.fetch(
        """
        SELECT id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
        FROM transactions
        WHERE user_id = $1 AND to_char(txn_date, 'YYYY-MM') = $2
        ORDER BY txn_date DESC, created_at DESC
        """,
        user_id,
        month_key,
    )
    budget_rows = await conn.fetch(
        """
        SELECT id, category, monthly_limit, month_key
        FROM budgets
        WHERE user_id = $1 AND month_key = $2
        ORDER BY CASE WHEN category = 'overall' THEN 0 ELSE 1 END, category ASC
        """,
        user_id,
        month_key,
    )
    goal_rows = await conn.fetch(
        """
        SELECT id, name, target_amount, current_amount, target_date, icon
        FROM savings_goals
        WHERE user_id = $1
        ORDER BY created_at ASC
        """,
        user_id,
    )

    # 1. Onboarding Estimates
    est_income = 0.0
    est_expenses_map: dict[str, float] = {}
    current_savings = 0.0
    existing_debt = 0.0
    monthly_debt = 0.0
    financial_goals_tags: list[str] = []
    if profile:
        est_income = float(profile["monthly_income"] or 0) + float(profile["additional_income"] or 0)
        raw_est = _parse_json(profile["estimated_expenses"], {})
        for k, v in raw_est.items():
            amt = float(v or 0)
            if amt > 0:
                cat = ESTIMATE_KEY_TO_CATEGORY.get(k, "Other")
                est_expenses_map[cat] = round(est_expenses_map.get(cat, 0.0) + amt, 2)
        current_savings = float(profile["current_savings"] or 0)
        existing_debt = float(profile["existing_debt"] or 0)
        monthly_debt = float(profile["monthly_debt_repayment"] or 0)
        financial_goals_tags = _parse_json(profile["financial_goals"], [])

    est_expenses_total = round(sum(est_expenses_map.values()), 2)

    # 2. Actual Recorded Transactions (Manual, Bank PDF, AI Agent)
    actual_income = 0.0
    actual_expenses = 0.0
    actual_by_cat: dict[str, float] = {}
    recurring_txns: list[dict] = []
    recent_txns: list[dict] = []

    recurring_seen: set[str] = set()
    for r in txn_rows:
        amt = float(r["amount"])
        item = {
            "id": str(r["id"]),
            "type": r["type"],
            "amount": amt,
            "category": r["category"],
            "description": r["description"],
            "txn_date": r["txn_date"].isoformat(),
            "frequency": r["frequency"] or "one_time",
            "source": r["source"],
            "is_actual": bool(r["is_actual"]),
            "is_recurring": bool(r["is_recurring"]),
        }
        recent_txns.append(item)

        if r["type"] == "income":
            actual_income += amt
        else:
            actual_expenses += amt
            actual_by_cat[r["category"]] = round(actual_by_cat.get(r["category"], 0.0) + amt, 2)
            if r["is_recurring"] or r["category"] == "Subscriptions":
                m_key = f"{r['category'].lower()}|{_merchant_key(r['description'], r['category'])}"
                if m_key not in recurring_seen:
                    recurring_seen.add(m_key)
                    recurring_txns.append(item)

    actual_income = round(actual_income, 2)
    actual_expenses = round(actual_expenses, 2)

    # 3. Effective Figures with Explicit Actual vs Estimated Provenance
    income_basis = "actual" if actual_income > 0 else "estimated"
    effective_income = actual_income if actual_income > 0 else est_income

    expense_basis = "actual" if actual_expenses > 0 else "estimated"
    effective_expenses = actual_expenses if actual_expenses > 0 else est_expenses_total
    effective_breakdown_map = actual_by_cat if actual_expenses > 0 else est_expenses_map

    available_balance = round(effective_income - effective_expenses, 2)
    balance_basis = "actual" if (income_basis == "actual" and expense_basis == "actual") else "calculated"

    # Combine profile savings + goal savings cleanly
    goals_list = []
    total_goal_saved = 0.0
    for g in goal_rows:
        target = float(g["target_amount"])
        curr = float(g["current_amount"])
        total_goal_saved += curr
        pct = min(round((curr / target) * 100, 1), 100.0) if target > 0 else 0.0
        goals_list.append(
            {
                "id": str(g["id"]),
                "name": g["name"],
                "target_amount": target,
                "current_amount": curr,
                "remaining_amount": max(round(target - curr, 2), 0.0),
                "progress_pct": pct,
                "target_date": g["target_date"].isoformat() if g["target_date"] else None,
                "icon": g["icon"] or "target",
            }
        )

    savings_display = max(current_savings, total_goal_saved)
    savings_basis = "actual" if total_goal_saved > 0 else "estimated"

    # 4. Category Breakdown for Donut Chart
    total_for_pct = sum(effective_breakdown_map.values()) or 1.0
    expense_breakdown = [
        {
            "category": cat,
            "amount": amt,
            "percentage": round((amt / total_for_pct) * 100, 1),
            "color": CATEGORY_COLORS.get(cat, "#94A3B8"),
            "basis": expense_basis,
        }
        for cat, amt in sorted(effective_breakdown_map.items(), key=lambda x: x[1], reverse=True)
        if amt > 0
    ]

    # 5. Budgets Progress
    budgets_list = []
    overall_budget = None
    over_budget_cats = []

    for b in budget_rows:
        limit_amt = float(b["monthly_limit"])
        cat = b["category"]
        spent = effective_expenses if cat == "overall" else effective_breakdown_map.get(cat, 0.0)
        remaining = round(limit_amt - spent, 2)
        pct = round((spent / limit_amt) * 100, 1) if limit_amt > 0 else 0.0
        status = "exceeded" if pct > 100 else "warning" if pct >= 80 else "healthy"

        entry = {
            "id": str(b["id"]),
            "category": cat,
            "monthly_limit": limit_amt,
            "spent": round(spent, 2),
            "remaining": remaining,
            "percent_used": pct,
            "status": status,
            "month_key": b["month_key"],
        }
        if cat == "overall":
            overall_budget = entry
        else:
            budgets_list.append(entry)
            if status in ("exceeded", "warning"):
                over_budget_cats.append(entry)

    # 6. Data-Driven Personalised Financial Insights (Zero Hallucinations)
    user_currency = user_row["currency"] if user_row else "INR"
    sym = _sym(user_currency)
    insights = []
    nemo_mood = "idle"

    if effective_income > 0 and effective_expenses > effective_income:
        deficit = round(effective_expenses - effective_income, 2)
        nemo_mood = "concerned"
        insights.append(
            {
                "id": "overspend_alert",
                "type": "warning",
                "title": "Spending exceeds monthly income",
                "body": f"Your {expense_basis} expenses are {sym}{deficit:,.0f} higher than your {income_basis} income this month. Review discretionary categories right away.",
            }
        )
    elif available_balance > 0 and effective_income > 0:
        save_rate = round((available_balance / effective_income) * 100)
        nemo_mood = "happy" if save_rate >= 20 else "idle"
        insights.append(
            {
                "id": "surplus_insight",
                "type": "positive",
                "title": f"{sym}{available_balance:,.0f} remaining this month",
                "body": f"You are keeping about {save_rate}% of your paycheck unspent. Moving {sym}{round(available_balance * 0.4):,.0f} into a savings goal keeps it safe.",
            }
        )

    if expense_breakdown:
        top = expense_breakdown[0]
        insights.append(
            {
                "id": "top_category",
                "type": "info",
                "title": f"{top['category']} is your #1 expense",
                "body": f"It accounts for {top['percentage']}% ({sym}{top['amount']:,.0f}) of your {expense_basis} spending this month.",
            }
        )

    if over_budget_cats:
        worst = over_budget_cats[0]
        nemo_mood = "concerned"
        verb = "exceeded" if worst["status"] == "exceeded" else f"used {worst['percent_used']:.0f}% of"
        insights.append(
            {
                "id": f"budget_{worst['category']}",
                "type": "warning",
                "title": f"{worst['category']} budget alert",
                "body": f"You have {verb} your {sym}{worst['monthly_limit']:,.0f} {worst['category']} limit.",
            }
        )
    elif recurring_txns:
        rec_total = round(sum(t["amount"] for t in recurring_txns), 2)
        insights.append(
            {
                "id": "subscriptions_check",
                "type": "info",
                "title": f"{len(recurring_txns)} recurring payments detected",
                "body": f"Recurring charges and subscriptions total {sym}{rec_total:,.0f} this month. Ask Nemo to audit which ones you still use.",
            }
        )

    if not insights:
        insights.append(
            {
                "id": "starter_tip",
                "type": "info",
                "title": "Log your first expense or income",
                "body": "Tap + on the Money tab or tell Nemo what you spent to switch your dashboard from estimates to live actuals.",
            }
        )

    return {
        "month_key": month_key,
        "user_name": user_row["full_name"] if user_row else "Friend",
        "currency": user_row["currency"] if user_row else "INR",
        "nemo_mood": nemo_mood,
        "summary": {
            "total_income": effective_income,
            "income_basis": income_basis,
            "actual_income": actual_income,
            "estimated_income": est_income,
            "total_expenses": effective_expenses,
            "expense_basis": expense_basis,
            "actual_expenses": actual_expenses,
            "estimated_expenses": est_expenses_total,
            "available_balance": available_balance,
            "balance_basis": balance_basis,
            "savings_amount": round(savings_display, 2),
            "savings_basis": savings_basis,
            "existing_debt": existing_debt,
            "monthly_debt_repayment": monthly_debt,
        },
        "overall_budget": overall_budget,
        "category_budgets": budgets_list,
        "expense_breakdown": expense_breakdown,
        "recent_transactions": recent_txns[:6],
        "recurring_transactions": recurring_txns,
        "savings_goals": goals_list,
        "financial_goals_tags": financial_goals_tags,
        "insights": insights[:3],
    }


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    idx = (year * 12 + (month - 1)) + delta
    return idx // 12, (idx % 12) + 1


async def compute_monthly_trends(
    conn: asyncpg.Connection, user_id: str, months: int = 6
) -> dict:
    today = date.today()
    months = max(2, min(months, 12))
    month_keys = []
    for delta in range(-(months - 1), 1):
        y, m = _shift_month(today.year, today.month, delta)
        month_keys.append(f"{y:04d}-{m:02d}")

    rows = await conn.fetch(
        """
        SELECT to_char(txn_date, 'YYYY-MM') AS mk, type, COALESCE(SUM(amount), 0) AS total
        FROM transactions
        WHERE user_id = $1 AND to_char(txn_date, 'YYYY-MM') = ANY($2::text[])
        GROUP BY mk, type
        """,
        user_id,
        month_keys,
    )

    by_month: dict[str, dict[str, float]] = {mk: {"income": 0.0, "expenses": 0.0} for mk in month_keys}
    for r in rows:
        mk = r["mk"]
        if mk in by_month:
            if r["type"] == "income":
                by_month[mk]["income"] = round(float(r["total"]), 2)
            else:
                by_month[mk]["expenses"] = round(float(r["total"]), 2)

    # Pull profile estimates only for the current month if no actuals exist
    profile = await conn.fetchrow(
        "SELECT monthly_income, additional_income, estimated_expenses FROM financial_profiles WHERE user_id = $1",
        user_id,
    )
    est_income = 0.0
    est_exp = 0.0
    if profile:
        est_income = float(profile["monthly_income"] or 0) + float(profile["additional_income"] or 0)
        raw_est = _parse_json(profile["estimated_expenses"], {})
        est_exp = round(sum(float(v or 0) for v in raw_est.values() if float(v or 0) > 0), 2)

    series = []
    month_short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    curr_mk = today.strftime("%Y-%m")
    for mk in month_keys:
        inc = by_month[mk]["income"]
        exp = by_month[mk]["expenses"]
        has_actual = (inc > 0 or exp > 0)
        if mk == curr_mk:
            if inc == 0 and est_income > 0:
                inc = round(est_income, 2)
            if exp == 0 and est_exp > 0:
                exp = round(est_exp, 2)
        m_num = int(mk.split("-")[1])
        series.append(
            {
                "month_key": mk,
                "label": month_short[m_num - 1],
                "income": inc,
                "expenses": exp,
                "savings": round(inc - exp, 2),
                "has_actual": has_actual,
            }
        )

    curr = series[-1]
    prev = series[-2] if len(series) >= 2 else {"income": 0, "expenses": 0, "savings": 0}
    expense_delta_pct = (
        round(((curr["expenses"] - prev["expenses"]) / prev["expenses"]) * 100, 1)
        if prev["expenses"] > 0
        else None
    )
    savings_delta = round(curr["savings"] - prev["savings"], 2) if (prev["income"] > 0 or prev["expenses"] > 0) else None

    return {
        "months": series,
        "expense_delta_pct": expense_delta_pct,
        "savings_delta": savings_delta,
        "days_left_in_month": max(calendar.monthrange(today.year, today.month)[1] - today.day + 1, 1),
    }