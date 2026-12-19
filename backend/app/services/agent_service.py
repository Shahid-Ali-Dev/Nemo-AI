# backend/app/services/agent_service.py
import calendar
import json
from datetime import date
import asyncpg
from groq import AsyncGroq
from app.core.config import settings
from app.services.finance_service import compute_financial_snapshot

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

groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)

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
        await conn.execute(
            """
            INSERT INTO budgets (user_id, category, monthly_limit, month_key)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id, category, month_key)
            DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit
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
            new_target = float(args["target_amount"]) if args.get("target_amount") else float(existing["target_amount"])
            if args.get("add_amount") is not None:
                new_curr = max(0.0, float(existing["current_amount"]) + float(args["add_amount"]))
            elif args.get("current_amount") is not None:
                new_curr = max(0.0, float(args["current_amount"]))
            else:
                new_curr = float(existing["current_amount"])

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
            }
        else:
            target = float(args.get("target_amount") or 50000)
            curr = float(args.get("current_amount") or args.get("add_amount") or 0)
            await conn.execute(
                "INSERT INTO savings_goals (user_id, name, target_amount, current_amount) VALUES ($1, $2, $3, $4)",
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
            }
        return {"ok": True, **card}, card

    if tool_name == "update_financial_profile":
        field = str(args.get("field") or "")
        if field not in ALLOWED_PROFILE_FIELDS:
            raise ValueError(f"Unsupported profile field: {field}")
        col = ALLOWED_PROFILE_FIELDS[field]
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

    raise ValueError(f"Unknown tool: {tool_name}")


async def run_nemo_agent(
    conn: asyncpg.Connection,
    user_id: str,
    session_id: str,
    user_message: str,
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
        LIMIT 16
        """,
        session_id,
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
        "user_name": snapshot["user_name"],
        "currency": snapshot["currency"],
        "currency_symbol": sym,
        "month": snapshot["month_key"],
        "profile": user_profile_meta,
        "summary": summary,
        "derived_metrics": derived_metrics,
        "overall_budget": overall_budget,
        "category_budgets": snapshot["category_budgets"],
        "expense_breakdown": snapshot["expense_breakdown"],
        "recurring_subscriptions": [
            {"description": t["description"], "amount": t["amount"], "category": t["category"]}
            for t in snapshot["recurring_transactions"]
        ],
        "savings_goals": snapshot["savings_goals"],
        "recent_transactions": snapshot["recent_transactions"][:10],
    }

    system_prompt = f"""You are Nemo, a sharp, friendly, trustworthy personal finance AI companion.
Today's date is {today.isoformat()} ({days_left} days left in this month). Always format money with `{sym}` (user currency: {snapshot['currency']}).

STRICT GROUNDING & ACCURACY RULES:
1. Use **ONLY** figures present in the LIVE FINANCIAL SNAPSHOT JSON below. NEVER invent transactions, merchants, balances, or percentages.
2. Always distinguish provenance accurately: label figures as `(actual)`, `(estimated)`, or `(calculated)` when reporting income, expenses, or balance.
3. Rely on `derived_metrics` for percentages, daily spend, and recurring totals instead of estimating mentally.
4. When data is missing (e.g., no transactions or no budget set), say so clearly and ask one crisp clarifying question or offer to set it up.
5. Whenever the user asks to log income/expenses, update budgets, create/contribute to savings goals, update profile numbers, or check affordability, IMMEDIATELY invoke the matching tool.

MARKDOWN FORMATTING RULES (VERY IMPORTANT):
- Format answers with clean, scannable **Markdown** so they look great on mobile:
  - Start with a concise **1–2 line direct answer** (headline + bold key figure).
  - Use a compact **Markdown table** (`| Category | Amount | Share |`) whenever comparing 2+ categories, budgets, goals, or subscriptions.
  - Use `### Section` headings sparingly for multi-part answers.
  - Use concise `-` bullet points for action steps or highlights.
  - Use a single `> Tip:` or `> Heads up:` blockquote for the #1 takeaway or warning.
  - Never write dense paragraphs or generic motivational fluff. Keep it crisp, personal, and tied to their goals/challenges.
  - End with **1 specific next step** the user can ask you to execute right now (e.g., "Want me to set a {sym}... budget?").

RECENT PAST CONVERSATIONS (cross-session memory):
{chr(10).join(past_topics) if past_topics else 'None yet.'}

LIVE FINANCIAL SNAPSHOT JSON:
{json.dumps(compact_context)}"""

    messages = [{"role": "system", "content": system_prompt}, *history, {"role": "user", "content": user_message}]

    # 2. First LLM call (with tools enabled)
    first_resp = await groq_client.chat.completions.create(
        model=settings.GROQ_MODEL,
        messages=messages,
        tools=NEMO_TOOLS,
        tool_choice="auto",
        temperature=0.25,
        max_tokens=900,
    )
    assistant_msg = first_resp.choices[0].message
    tool_actions: list[dict] = []
    did_mutate_finance = False

    # 3. Execute requested tool calls and run grounded follow-up response
    if assistant_msg.tool_calls:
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
                if tc.function.name != "check_affordability":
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

        second_resp = await groq_client.chat.completions.create(
            model=settings.GROQ_MODEL,
            messages=messages,
            temperature=0.25,
            max_tokens=850,
        )
        reply_text = (second_resp.choices[0].message.content or "").strip()
    else:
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