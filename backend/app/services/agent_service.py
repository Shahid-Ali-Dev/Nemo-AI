# backend/app/services/agent_service.py
import asyncio
import calendar
import json
import logging
from datetime import date
import asyncpg
from app.core.config import settings
from app.services.ai_fallback import gemini_text_fallback, groq_chat_with_fallback
from app.services.finance_service import compute_financial_snapshot

logger = logging.getLogger("nemo.agent")

CURRENCY_SYMBOLS = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£"}


def _sym(currency: str | None) -> str:
    return CURRENCY_SYMBOLS.get((currency or "INR").upper(), "₹")


def _parse_json_safe(val, default):
    if val is None:
        return default
    if isinstance(val, str):
        try:
            return json.loads(val)
        except json.JSONDecodeError:
            return default
    return val

ALLOWED_PROFILE_FIELDS = {
    "monthly_income": "monthly_income",
    "additional_income": "additional_income",
    "current_savings": "current_savings",
    "existing_debt": "existing_debt",
    "monthly_debt_repayment": "monthly_debt_repayment",
    "occupation": "occupation",
    "pay_frequency": "pay_frequency",
}

NEMO_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "log_transaction",
            "description": "Record a new income or expense transaction in the user's ledger.",
            "parameters": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ["income", "expense"]},
                    "amount": {"type": "number", "description": "Positive numeric amount"},
                    "category": {
                        "type": "string",
                        "enum": [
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
                        ],
                    },
                    "description": {"type": "string"},
                    "txn_date": {"type": "string", "description": "YYYY-MM-DD, defaults to today"},
                    "is_recurring": {"type": "boolean"},
                },
                "required": ["type", "amount", "category", "description"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_category_budget",
            "description": "Create or update a monthly spending budget for a category or 'overall'.",
            "parameters": {
                "type": "object",
                "properties": {
                    "category": {
                        "type": "string",
                        "description": "Use 'overall' for total monthly budget, or a category like 'Shopping', 'Food & Dining', 'Groceries', etc.",
                    },
                    "monthly_limit": {"type": "number", "description": "Monthly cap in user's currency"},
                },
                "required": ["category", "monthly_limit"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_or_update_savings_goal",
            "description": "Create a new savings goal, update its target, or add a contribution toward an existing goal.",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Goal name, e.g. Emergency Fund or New Laptop"},
                    "target_amount": {"type": "number"},
                    "current_amount": {"type": "number"},
                    "add_amount": {"type": "number", "description": "Amount to add on top of existing saved progress"},
                },
                "required": ["name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_financial_profile",
            "description": "Update a baseline financial profile field such as monthly_income, current_savings, existing_debt, or monthly_debt_repayment.",
            "parameters": {
                "type": "object",
                "properties": {
                    "field": {
                        "type": "string",
                        "enum": [
                            "monthly_income",
                            "additional_income",
                            "current_savings",
                            "existing_debt",
                            "monthly_debt_repayment",
                            "occupation",
                            "pay_frequency",
                        ],
                    },
                    "value": {"type": "string", "description": "New value (numeric string for amounts)"},
                },
                "required": ["field", "value"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "check_affordability",
            "description": "Deterministically calculate whether the user can afford a purchase based on their remaining monthly balance and budgets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item_name": {"type": "string"},
                    "cost": {"type": "number"},
                },
                "required": ["item_name", "cost"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_transaction",
            "description": "Delete a previously logged transaction when the user explicitly asks to remove or cancel an entry (e.g., 'delete that 350 coffee').",
            "parameters": {
                "type": "object",
                "properties": {
                    "transaction_id": {"type": "string", "description": "Optional exact UUID if known"},
                    "description_match": {"type": "string", "description": "Merchant or keyword to match the most recent transaction"},
                    "amount_match": {"type": "number", "description": "Optional approximate amount to disambiguate"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_spending_comparison",
            "description": "Compare the user's actual spending this month against last month (overall or for a specific category).",
            "parameters": {
                "type": "object",
                "properties": {
                    "category": {"type": "string", "description": "Optional category name like 'Food & Dining' or omit for overall comparison"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "forecast_goal_date",
            "description": "Deterministically forecast when a savings goal will be reached based on current savings pace or a custom monthly contribution.",
            "parameters": {
                "type": "object",
                "properties": {
                    "goal_name": {"type": "string", "description": "Name of an existing savings goal"},
                    "monthly_contribution": {"type": "number", "description": "Optional monthly amount user plans to add"},
                },
                "required": ["goal_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_reminder",
            "description": "Create a helpful local finance reminder (daily, weekly, or monthly) that the user can activate in-app.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Short reminder title"},
                    "body": {"type": "string", "description": "Helpful 1-line body text"},
                    "cadence": {"type": "string", "enum": ["daily", "weekly", "monthly"]},
                    "hour": {"type": "integer", "description": "Hour in 24h format (0-23)"},
                    "minute": {"type": "integer", "description": "Minute (0-59)"},
                    "route": {"type": "string", "description": "Deep-link route like '/(tabs)/budgets', '/(tabs)/money', or '/subscriptions'"},
                },
                "required": ["title", "cadence"],
            },
        },
    },
]


async def _execute_tool(
    conn: asyncpg.Connection,
    user_id: str,
    tool_name: str,
    args: dict,
    snapshot: dict,
) -> tuple[dict, dict]:
    """Executes one DB tool and returns (llm_tool_result, ui_action_card)."""
    month_key = date.today().strftime("%Y-%m")
    sym = _sym(snapshot.get("currency"))

    if tool_name == "log_transaction":
        txn_type = "income" if args.get("type") == "income" else "expense"
        amount = round(abs(float(args.get("amount", 0))), 2)
        if amount <= 0:
            raise ValueError("Transaction amount must be greater than 0.")
        category = str(args.get("category") or "Other")
        description = str(args.get("description") or category)[:120]
        raw_date = str(args.get("txn_date") or date.today().isoformat())[:10]
        try:
            parsed_date = date.fromisoformat(raw_date)
        except ValueError:
            parsed_date = date.today()
        is_recurring = bool(args.get("is_recurring", category == "Subscriptions"))

        row = await conn.fetchrow(
            """
            INSERT INTO transactions
                (user_id, type, amount, category, description, txn_date, source, is_actual, is_recurring)
            VALUES ($1, $2, $3, $4, $5, $6, 'ai_agent', TRUE, $7)
            RETURNING id
            """,
            user_id,
            txn_type,
            amount,
            category,
            description,
            parsed_date,
            is_recurring,
        )
        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Logged {'Income' if txn_type == 'income' else 'Expense'}: {sym}{amount:,.0f}",
            "subtitle": f"{description} · {category} · {parsed_date.isoformat()}",
            "entity_id": str(row["id"]),
        }
        return {"ok": True, "transaction_id": str(row["id"]), **card}, card

    if tool_name == "update_category_budget":
        category = str(args.get("category") or "overall").strip()
        limit_amt = round(max(float(args.get("monthly_limit", 0)), 0.0), 2)
        prev_row = await conn.fetchrow(
            "SELECT id, monthly_limit FROM budgets WHERE user_id = $1 AND category = $2 AND month_key = $3",
            user_id,
            category,
            month_key,
        )
        prev_limit = float(prev_row["monthly_limit"]) if prev_row else None
        row = await conn.fetchrow(
            """
            INSERT INTO budgets (user_id, category, monthly_limit, month_key)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id, category, month_key)
            DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit
            RETURNING id
            """,
            user_id,
            category,
            limit_amt,
            month_key,
        )
        label = "Overall Monthly Budget" if category.lower() == "overall" else f"{category} Budget"
        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Updated {label}",
            "subtitle": f"New monthly limit: {sym}{limit_amt:,.0f} ({month_key})",
            "entity_id": str(row["id"]),
            "undo_meta": {
                "kind": "budget",
                "id": str(row["id"]),
                "category": category,
                "month_key": month_key,
                "prev_limit": prev_limit,
            },
        }
        return {"ok": True, **card}, card

    if tool_name == "create_or_update_savings_goal":
        name = str(args.get("name") or "Savings Goal").strip()
        existing = await conn.fetchrow(
            "SELECT id, name, target_amount, current_amount FROM savings_goals WHERE user_id = $1 AND LOWER(name) = LOWER($2)",
            user_id,
            name,
        )
        if existing:
            prev_target = float(existing["target_amount"])
            prev_curr = float(existing["current_amount"])
            new_target = float(args["target_amount"]) if args.get("target_amount") else prev_target
            if args.get("add_amount") is not None:
                new_curr = max(0.0, prev_curr + float(args["add_amount"]))
            elif args.get("current_amount") is not None:
                new_curr = max(0.0, float(args["current_amount"]))
            else:
                new_curr = prev_curr

            await conn.execute(
                "UPDATE savings_goals SET target_amount = $3, current_amount = $4 WHERE id = $1 AND user_id = $2",
                existing["id"],
                user_id,
                new_target,
                new_curr,
            )
            card = {
                "tool": tool_name,
                "status": "success",
                "title": f"Updated Goal: {existing['name']}",
                "subtitle": f"{sym}{new_curr:,.0f} / {sym}{new_target:,.0f} saved",
                "entity_id": str(existing["id"]),
                "undo_meta": {
                    "kind": "goal",
                    "id": str(existing["id"]),
                    "existed": True,
                    "prev_target": prev_target,
                    "prev_current": prev_curr,
                },
            }
        else:
            target = float(args.get("target_amount") or 50000)
            curr = float(args.get("current_amount") or args.get("add_amount") or 0)
            row = await conn.fetchrow(
                "INSERT INTO savings_goals (user_id, name, target_amount, current_amount) VALUES ($1, $2, $3, $4) RETURNING id",
                user_id,
                name,
                target,
                curr,
            )
            card = {
                "tool": tool_name,
                "status": "success",
                "title": f"Created Goal: {name}",
                "subtitle": f"Target {sym}{target:,.0f} · Starting at {sym}{curr:,.0f}",
                "entity_id": str(row["id"]),
                "undo_meta": {
                    "kind": "goal",
                    "id": str(row["id"]),
                    "existed": False,
                },
            }
        return {"ok": True, **card}, card

    if tool_name == "update_financial_profile":
        field = str(args.get("field") or "")
        if field not in ALLOWED_PROFILE_FIELDS:
            raise ValueError(f"Unsupported profile field: {field}")
        col = ALLOWED_PROFILE_FIELDS[field]
        prev_val = await conn.fetchval(
            f"SELECT {col} FROM financial_profiles WHERE user_id = $1", user_id
        )
        raw_val = args.get("value")
        is_numeric = col in (
            "monthly_income",
            "additional_income",
            "current_savings",
            "existing_debt",
            "monthly_debt_repayment",
        )
        val = round(float(str(raw_val).replace(",", "")), 2) if is_numeric else str(raw_val).strip()

        await conn.execute(
            f"UPDATE financial_profiles SET {col} = $2, updated_at = NOW() WHERE user_id = $1",
            user_id,
            val,
        )
        display_val = f"{sym}{val:,.0f}" if is_numeric else val
        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Profile Updated: {field.replace('_', ' ').title()}",
            "subtitle": f"Set to {display_val}",
            "undo_meta": {
                "kind": "profile",
                "field": col,
                "prev_value": float(prev_val) if (is_numeric and prev_val is not None) else (str(prev_val) if prev_val is not None else None),
            },
        }
        return {"ok": True, **card}, card

    if tool_name == "check_affordability":
        item_name = str(args.get("item_name") or "this purchase")
        cost = round(abs(float(args.get("cost", 0))), 2)
        summary = snapshot["summary"]
        avail = float(summary["available_balance"])
        overall_budget = snapshot.get("overall_budget")
        budget_rem = float(overall_budget["remaining"]) if overall_budget else avail
        safe_remaining = min(avail, budget_rem) if overall_budget else avail
        after_purchase = round(safe_remaining - cost, 2)

        if cost <= safe_remaining * 0.5 and after_purchase >= 0:
            verdict = "comfortable"
            status_tag = "success"
        elif after_purchase >= 0:
            verdict = "tight_but_possible"
            status_tag = "warning"
        else:
            verdict = "over_budget"
            status_tag = "warning"

        card = {
            "tool": tool_name,
            "status": status_tag,
            "title": f"Affordability Check: {item_name} ({sym}{cost:,.0f})",
            "subtitle": (
                f"Safe to buy · {sym}{after_purchase:,.0f} left this month"
                if after_purchase >= 0
                else f"Exceeds monthly safe balance by {sym}{abs(after_purchase):,.0f}"
            ),
        }
        return {
            "item_name": item_name,
            "cost": cost,
            "available_balance": avail,
            "budget_remaining": budget_rem,
            "remaining_after_purchase": after_purchase,
            "verdict": verdict,
        }, card

    if tool_name == "delete_transaction":
        txn_id = (args.get("transaction_id") or "").strip()
        desc_match = (args.get("description_match") or "").strip()
        amt_match = args.get("amount_match")
        row = None

        if txn_id:
            try:
                row = await conn.fetchrow(
                    "SELECT * FROM transactions WHERE id = $1 AND user_id = $2", txn_id, user_id
                )
            except Exception:
                row = None
        if row is None and desc_match:
            if amt_match is not None:
                row = await conn.fetchrow(
                    """
                    SELECT * FROM transactions
                    WHERE user_id = $1 AND (LOWER(description) LIKE $2 OR LOWER(category) LIKE $2)
                    ORDER BY ABS(amount - $3) ASC, created_at DESC
                    LIMIT 1
                    """,
                    user_id,
                    f"%{desc_match.lower()}%",
                    abs(float(amt_match)),
                )
            else:
                row = await conn.fetchrow(
                    """
                    SELECT * FROM transactions
                    WHERE user_id = $1 AND (LOWER(description) LIKE $2 OR LOWER(category) LIKE $2)
                    ORDER BY txn_date DESC, created_at DESC
                    LIMIT 1
                    """,
                    user_id,
                    f"%{desc_match.lower()}%",
                )
        if row is None:
            return {"ok": False, "error": "No matching transaction found to delete."}, {
                "tool": tool_name,
                "status": "warning",
                "title": "Transaction Not Found",
                "subtitle": desc_match or txn_id or "Specify a merchant or amount",
            }

        await conn.execute("DELETE FROM transactions WHERE id = $1 AND user_id = $2", row["id"], user_id)
        amt = float(row["amount"])
        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Deleted: {row['description'] or row['category']} ({sym}{amt:,.0f})",
            "subtitle": f"{row['type'].title()} · {row['txn_date'].isoformat()}",
            "entity_id": str(row["id"]),
            "undo_meta": {
                "kind": "restore_transaction",
                "type": row["type"],
                "amount": amt,
                "category": row["category"],
                "description": row["description"],
                "txn_date": row["txn_date"].isoformat(),
                "source": row["source"],
                "is_recurring": bool(row["is_recurring"]),
            },
        }
        return {"ok": True, "deleted_id": str(row["id"]), **card}, card

    if tool_name == "get_spending_comparison":
        category = (args.get("category") or "").strip()
        today = date.today()
        prev_y = today.year - 1 if today.month == 1 else today.year
        prev_m = 12 if today.month == 1 else today.month - 1
        prev_mk = f"{prev_y:04d}-{prev_m:02d}"

        if category and category.lower() != "all":
            curr_val = await conn.fetchval(
                """
                SELECT COALESCE(SUM(amount), 0) FROM transactions
                WHERE user_id = $1 AND type = 'expense' AND to_char(txn_date, 'YYYY-MM') = $2
                  AND LOWER(category) = LOWER($3)
                """,
                user_id, month_key, category,
            )
            prev_val = await conn.fetchval(
                """
                SELECT COALESCE(SUM(amount), 0) FROM transactions
                WHERE user_id = $1 AND type = 'expense' AND to_char(txn_date, 'YYYY-MM') = $2
                  AND LOWER(category) = LOWER($3)
                """,
                user_id, prev_mk, category,
            )
            label = category
        else:
            curr_val = await conn.fetchval(
                "SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE user_id = $1 AND type = 'expense' AND to_char(txn_date, 'YYYY-MM') = $2",
                user_id, month_key,
            )
            prev_val = await conn.fetchval(
                "SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE user_id = $1 AND type = 'expense' AND to_char(txn_date, 'YYYY-MM') = $2",
                user_id, prev_mk,
            )
            label = "Total Spending"

        c_amt = round(float(curr_val or 0), 2)
        p_amt = round(float(prev_val or 0), 2)
        diff = round(c_amt - p_amt, 2)
        pct = round(((c_amt - p_amt) / p_amt) * 100, 1) if p_amt > 0 else None
        direction = "up" if diff > 0 else ("down" if diff < 0 else "flat")
        subtitle = (
            f"{sym}{c_amt:,.0f} vs {sym}{p_amt:,.0f} ({direction} {abs(pct):.0f}%)"
            if pct is not None
            else f"{sym}{c_amt:,.0f} this month (no {prev_mk} actuals)"
        )
        card = {
            "tool": tool_name,
            "status": "warning" if (pct is not None and pct > 15) else "success",
            "title": f"{label}: This vs Last Month",
            "subtitle": subtitle,
        }
        return {
            "category": label,
            "current_month": month_key,
            "previous_month": prev_mk,
            "current_spent": c_amt,
            "previous_spent": p_amt,
            "delta": diff,
            "delta_pct": pct,
        }, card

    if tool_name == "forecast_goal_date":
        gname = str(args.get("goal_name") or "").strip()
        row = await conn.fetchrow(
            "SELECT id, name, target_amount, current_amount FROM savings_goals WHERE user_id = $1 AND LOWER(name) LIKE LOWER($2) ORDER BY created_at ASC LIMIT 1",
            user_id,
            f"%{gname}%",
        )
        if not row:
            return {"ok": False, "error": f"No goal matching '{gname}' found."}, {
                "tool": tool_name,
                "status": "warning",
                "title": "Goal Not Found",
                "subtitle": f"Create '{gname}' first in Budgets → Goals",
            }
        target = float(row["target_amount"])
        curr = float(row["current_amount"])
        remaining = max(0.0, target - curr)
        custom_monthly = args.get("monthly_contribution")
        monthly_pace = (
            float(custom_monthly)
            if (custom_monthly is not None and float(custom_monthly) > 0)
            else max(float(snapshot["summary"]["available_balance"]) * 0.4, 0.0)
        )
        if remaining <= 0:
            eta_label = "Already reached!"
            months_needed = 0
        elif monthly_pace <= 0:
            eta_label = "Add income or a monthly saving plan to forecast"
            months_needed = None
        else:
            import math
            months_needed = max(1, math.ceil(remaining / monthly_pace))
            target_y = date.today().year + ((date.today().month - 1 + months_needed) // 12)
            target_m = ((date.today().month - 1 + months_needed) % 12) + 1
            eta_label = f"{date(target_y, target_m, 1).strftime('%b %Y')} (~{months_needed} mo at {sym}{monthly_pace:,.0f}/mo)"

        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Goal ETA: {row['name']}",
            "subtitle": eta_label,
        }
        return {
            "goal_name": row["name"],
            "remaining": remaining,
            "monthly_pace": round(monthly_pace, 2),
            "months_needed": months_needed,
            "eta_label": eta_label,
        }, card

    if tool_name == "create_reminder":
        title = str(args.get("title") or "Nemo Money Check-in").strip()[:80]
        body = str(args.get("body") or "Tap to review your finances with Nemo.").strip()[:140]
        cadence = args.get("cadence") if args.get("cadence") in ("daily", "weekly", "monthly") else "weekly"
        hour = max(0, min(23, int(args.get("hour") if args.get("hour") is not None else 20)))
        minute = max(0, min(59, int(args.get("minute") if args.get("minute") is not None else 0)))
        route = str(args.get("route") or "/(tabs)/budgets")
        if not route.startswith("/"):
            route = "/(tabs)/budgets"
        card = {
            "tool": tool_name,
            "status": "success",
            "title": f"Reminder Ready: {title}",
            "subtitle": f"{cadence.title()} at {hour:02d}:{minute:02d} · Tap Activate to schedule",
            "reminder_payload": {
                "title": title,
                "body": body,
                "cadence": cadence,
                "hour": hour,
                "minute": minute,
                "route": route,
            },
        }
        return {"ok": True, "ready_to_activate": True, **card}, card

    raise ValueError(f"Unknown tool: {tool_name}")


async def run_nemo_agent(
    conn: asyncpg.Connection,
    user_id: str,
    session_id: str,
    user_message: str,
    fast_voice: bool = False,
) -> dict:
    # 1. Load live financial snapshot, profile context & prior conversation context
    snapshot = await compute_financial_snapshot(conn, user_id)
    sym = _sym(snapshot.get("currency"))

    profile_row = await conn.fetchrow(
        "SELECT age_range, employment_status, occupation, pay_frequency, other_commitments, financial_goals, financial_challenges, statement_uploaded FROM financial_profiles WHERE user_id = $1",
        user_id,
    )
    user_profile_meta = (
        {
            "age_range": profile_row["age_range"],
            "employment_status": profile_row["employment_status"],
            "occupation": profile_row["occupation"],
            "pay_frequency": profile_row["pay_frequency"],
            "other_commitments": float(profile_row["other_commitments"] or 0),
            "financial_goals": _parse_json_safe(profile_row["financial_goals"], []),
            "financial_challenges": _parse_json_safe(profile_row["financial_challenges"], []),
            "bank_statement_uploaded": bool(profile_row["statement_uploaded"]),
        }
        if profile_row
        else {}
    )

    history_rows = await conn.fetch(
        """
        SELECT role, content FROM chat_messages
        WHERE session_id = $1
        ORDER BY created_at DESC
        LIMIT $2
        """,
        session_id,
        6 if fast_voice else 16,
    )
    history = [{"role": r["role"], "content": r["content"]} for r in reversed(history_rows)]

    # Cross-session memory: last 3 other conversations with their latest user/assistant snippet
    other_threads = await conn.fetch(
        """
        SELECT s.title, s.updated_at,
               (SELECT content FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'user' ORDER BY created_at DESC LIMIT 1) AS last_q,
               (SELECT content FROM chat_messages m WHERE m.session_id = s.id AND m.role = 'assistant' ORDER BY created_at DESC LIMIT 1) AS last_a
        FROM chat_sessions s
        WHERE s.user_id = $1 AND s.id <> $2
        ORDER BY s.updated_at DESC
        LIMIT 3
        """,
        user_id,
        session_id,
    )
    past_topics = []
    for t in other_threads:
        line = f"- **{t['title']}** ({t['updated_at'].strftime('%b %d')})"
        if t["last_q"]:
            line += f" — user asked: \"{(t['last_q'] or '')[:80]}\""
        if t["last_a"]:
            line += f" | Nemo noted: \"{(t['last_a'] or '')[:100]}\""
        past_topics.append(line)

    # Deterministic derived metrics so the LLM never does sloppy arithmetic
    today = date.today()
    days_in_month = calendar.monthrange(today.year, today.month)[1]
    days_left = max(days_in_month - today.day + 1, 1)
    summary = snapshot["summary"]
    total_income = float(summary["total_income"] or 0)
    total_expenses = float(summary["total_expenses"] or 0)
    avail_balance = float(summary["available_balance"] or 0)
    overall_budget = snapshot.get("overall_budget")
    safe_pool = min(avail_balance, float(overall_budget["remaining"])) if overall_budget else avail_balance
    recurring_total = round(sum(float(t["amount"]) for t in snapshot["recurring_transactions"]), 2)
    derived_metrics = {
        "currency_symbol": sym,
        "days_left_in_month": days_left,
        "savings_rate_pct": round(((total_income - total_expenses) / total_income) * 100, 1) if total_income > 0 else 0.0,
        "debt_to_income_pct": round((float(summary["monthly_debt_repayment"] or 0) / total_income) * 100, 1) if total_income > 0 else 0.0,
        "safe_daily_spend": round(max(safe_pool, 0.0) / days_left, 2),
        "total_recurring_monthly": recurring_total,
        "total_category_budget_caps": round(sum(float(b["monthly_limit"]) for b in snapshot["category_budgets"]), 2),
    }

    compact_context = {
        "user": snapshot["user_name"],
        "currency": snapshot["currency"],
        "sym": sym,
        "month": snapshot["month_key"],
        "profile": user_profile_meta,
        "summary": summary,
        "derived": derived_metrics,
        "overall_budget": overall_budget,
        "cat_budgets": snapshot["category_budgets"],
        "breakdown": snapshot["expense_breakdown"],
        "recurring": [
            {"name": t["description"], "amt": t["amount"], "cat": t["category"]}
            for t in snapshot["recurring_transactions"]
        ],
        "goals": snapshot["savings_goals"],
        "recent_txns": snapshot["recent_transactions"][:6],
    }

    style_block = (
        """LIVE VOICE MODE (ULTRA-CONCISE SPOKEN REPLY):
- You are talking OUT LOUD in real time like a friendly, playful little companion!
- Reply in 1–2 short, natural spoken sentences (under 35 words total).
- NO markdown, NO tables, NO bullet lists, NO headings, NO asterisks, NO emojis.
- Say exact numbers naturally (e.g. "You have 12,400 rupees left this month").
- Always end cleanly so the user can speak right back."""
        if fast_voice
        else """CONCISE, SCANNABLE STYLE (keep tokens lean, never truncate):
- Simple greeting / "who are you": 2–4 friendly sentences, no table.
- Log/budget action confirmation: 1–2 crisp lines with the updated remaining budget & daily safe spend, optional tiny tip, NO table.
- Comparisons / debt plans / audits: 1-line headline + compact table (max 5 rows, 2–3 short columns) + 2–4 brief bullets + one `> Tip:` line + one short next-step question.
- Never write walls of text or repetitive filler. Always finish your thought cleanly."""
    )

    system_prompt = f"""You are Nemo, a warm, sharp personal finance companion.
Date: {today.isoformat()} ({days_left} days left in month). Currency: {snapshot['currency']} ({sym}).

ACCURACY & HONESTY RULES:
- Use ONLY numbers from the JSON snapshot (or attachment text when provided). Never invent figures.
- NEVER print internal JSON key names (like `summary.total_income`, `derived_metrics.safe_daily_spend`, or `overall_budget.remaining`). Write plain human labels ("Monthly income", "Safe daily spend", "Budget left").
- Mention provenance naturally only where helpful (e.g., "estimated income", "based on logged spend so far") — do NOT append `(actual)`, `(derived)`, or `(calculated)` after every row.
- If logged expenses are tiny vs. income (e.g., <10% of income), qualify the savings rate as "based on logged expenses so far" instead of calling it a 98% savings rate.
- When user asks about an uploaded PDF/image, answer about **that attachment's contents first** — do not dump the full dashboard snapshot.
- Invoke the matching tool immediately whenever the user asks to log a transaction, set a budget, manage a goal, update profile numbers, or check affordability.

{style_block}

PAST CHATS: {'; '.join(past_topics) if past_topics else 'None'}
SNAPSHOT: {json.dumps(compact_context, separators=(',', ':'))}"""

    messages = [{"role": "system", "content": system_prompt}, *history, {"role": "user", "content": user_message}]

    # 2. First LLM call (ultra-fast model for live voice, full reasoning model for text chat)
    tool_actions: list[dict] = []
    did_mutate_finance = False
    assistant_msg = None
    voice_primary_model = "llama-3.1-8b-instant" if fast_voice else None
    max_out = 220 if fast_voice else 1024

    try:
        first_resp, _used_model = await groq_chat_with_fallback(
            messages=messages,
            primary_model=voice_primary_model,
            tools=NEMO_TOOLS,
            tool_choice="auto",
            temperature=0.3 if fast_voice else 0.25,
            max_tokens=max_out,
        )
        assistant_msg = first_resp.choices[0].message
    except Exception as groq_exc:
        logger.warning("All Groq models failed (%s); falling back to Gemini text.", str(groq_exc)[:140])
        reply_text, _gem_model = await asyncio.to_thread(
            gemini_text_fallback, messages, 0.3 if fast_voice else 0.25, max_out
        )
        reply_text = reply_text or "I'm here! Ask me anything about your monthly budget or expenses."

    # 3. Execute requested tool calls and run grounded follow-up response
    if assistant_msg is not None and assistant_msg.tool_calls:
        messages.append(
            {
                "role": "assistant",
                "content": assistant_msg.content or "",
                "tool_calls": [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                    }
                    for tc in assistant_msg.tool_calls
                ],
            }
        )

        for tc in assistant_msg.tool_calls:
            try:
                args = json.loads(tc.function.arguments or "{}")
                result_payload, ui_card = await _execute_tool(
                    conn, user_id, tc.function.name, args, snapshot
                )
                tool_actions.append(ui_card)
                if tc.function.name not in ("check_affordability", "get_spending_comparison", "forecast_goal_date", "create_reminder"):
                    did_mutate_finance = True
            except Exception as exc:
                result_payload = {"ok": False, "error": str(exc)}

            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": json.dumps(result_payload),
                }
            )

        # Re-compute fresh post-mutation snapshot so follow-up numbers are 100% consistent
        if did_mutate_finance:
            try:
                fresh = await compute_financial_snapshot(conn, user_id, today.strftime("%Y-%m"))
                fresh_s = fresh["summary"]
                fresh_ob = fresh["overall_budget"]
                fresh_pool = (
                    min(float(fresh_s["available_balance"]), float(fresh_ob["remaining"]))
                    if fresh_ob
                    else float(fresh_s["available_balance"])
                )
                post_update = {
                    "total_expenses": fresh_s["total_expenses"],
                    "available_balance": fresh_s["available_balance"],
                    "overall_budget_spent": fresh_ob["spent"] if fresh_ob else None,
                    "overall_budget_remaining": fresh_ob["remaining"] if fresh_ob else None,
                    "overall_budget_pct_used": fresh_ob["percent_used"] if fresh_ob else None,
                    "safe_daily_spend": round(max(fresh_pool, 0.0) / days_left, 2),
                    "days_left": days_left,
                }
                messages.append(
                    {
                        "role": "system",
                        "content": (
                            f"UPDATED POST-ACTION FIGURES (use ONLY these, discard stale values): "
                            f"{json.dumps(post_update, separators=(',', ':'))}. "
                            f"Reply briefly in 1–3 crisp lines + one optional tip. No large table."
                        ),
                    }
                )
                snapshot = fresh
            except Exception:
                pass

        try:
            second_resp, _used_model2 = await groq_chat_with_fallback(
                messages=messages,
                primary_model=voice_primary_model,
                temperature=0.3 if fast_voice else 0.25,
                max_tokens=180 if fast_voice else 900,
            )
            reply_text = (second_resp.choices[0].message.content or "").strip()
        except Exception as groq_exc2:
            logger.warning("Groq follow-up failed (%s); falling back to Gemini text.", str(groq_exc2)[:140])
            reply_text, _gem_model = await asyncio.to_thread(
                gemini_text_fallback,
                [m for m in messages if m.get("role") in ("system", "user", "assistant")],
                0.3 if fast_voice else 0.25,
                180 if fast_voice else 900,
            )
    elif assistant_msg is not None:
        reply_text = (assistant_msg.content or "I'm here! Ask me anything about your monthly budget or expenses.").strip()

    # 4. Determine reactive Nemo Mood
    mood = "idle"
    if any(a.get("status") == "warning" for a in tool_actions):
        mood = "concerned"
    elif tool_actions:
        mood = "happy"
    elif snapshot["summary"]["available_balance"] < 0 or "overspend" in reply_text.lower():
        mood = "concerned"
    elif any(w in reply_text.lower() for w in ("great", "nice", "on track", "saved", "comfortable")):
        mood = "happy"

    # 5. Smart contextual follow-up chips (grounded & deterministic)
    follow_ups: list[str] = []
    if any(a["tool"] == "log_transaction" for a in tool_actions):
        follow_ups.append("How much do I have left this month?")
        follow_ups.append("Show my updated category breakdown")
    elif any(a["tool"] == "check_affordability" for a in tool_actions):
        follow_ups.append("How can I adjust my budget for it?")
        follow_ups.append("How much can I safely spend per day?")
    elif snapshot.get("recurring_transactions"):
        follow_ups.append("Audit my recurring subscriptions")
        follow_ups.append("Where am I spending the most?")
    if snapshot.get("savings_goals"):
        follow_ups.append("How are my savings goals progressing?")
    if len(follow_ups) < 3:
        follow_ups.append("Give me 3 ways to cut spending")
    follow_ups = follow_ups[:3]

    return {
        "reply": reply_text,
        "mood": mood,
        "tool_actions": tool_actions,
        "did_mutate_finance": did_mutate_finance,
        "follow_ups": follow_ups,
    }