# backend/app/services/agent_service.py
import json
from datetime import date
import asyncpg
from groq import AsyncGroq
from app.core.config import settings
from app.services.finance_service import compute_financial_snapshot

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
            "title": f"Logged {'Income' if txn_type == 'income' else 'Expense'}: ₹{amount:,.0f}",
            "subtitle": f"{description} · {category} · {parsed_date.isoformat()}",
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
            "subtitle": f"New monthly limit: ₹{limit_amt:,.0f} ({month_key})",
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
                "subtitle": f"₹{new_curr:,.0f} / ₹{new_target:,.0f} saved",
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
                "subtitle": f"Target ₹{target:,.0f} · Starting at ₹{curr:,.0f}",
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
        display_val = f"₹{val:,.0f}" if is_numeric else val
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
            "title": f"Affordability Check: {item_name} (₹{cost:,.0f})",
            "subtitle": (
                f"Safe to buy · ₹{after_purchase:,.0f} left this month"
                if after_purchase >= 0
                else f"Exceeds monthly safe balance by ₹{abs(after_purchase):,.0f}"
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
    # 1. Load live financial snapshot & prior conversation context
    snapshot = await compute_financial_snapshot(conn, user_id)

    history_rows = await conn.fetch(
        """
        SELECT role, content FROM chat_messages
        WHERE session_id = $1
        ORDER BY created_at DESC
        LIMIT 12
        """,
        session_id,
    )
    history = [{"role": r["role"], "content": r["content"]} for r in reversed(history_rows)]

    # Lightweight cross-session memory: last 3 other thread titles/snippets
    other_threads = await conn.fetch(
        """
        SELECT title, updated_at FROM chat_sessions
        WHERE user_id = $1 AND id <> $2
        ORDER BY updated_at DESC
        LIMIT 3
        """,
        user_id,
        session_id,
    )
    past_topics = [f"- {t['title']} ({t['updated_at'].strftime('%b %d')})" for t in other_threads]

    compact_context = {
        "user_name": snapshot["user_name"],
        "currency": snapshot["currency"],
        "month": snapshot["month_key"],
        "summary": snapshot["summary"],
        "overall_budget": snapshot["overall_budget"],
        "category_budgets": snapshot["category_budgets"],
        "expense_breakdown": snapshot["expense_breakdown"],
        "recurring_subscriptions": [
            {"description": t["description"], "amount": t["amount"], "category": t["category"]}
            for t in snapshot["recurring_transactions"]
        ],
        "savings_goals": snapshot["savings_goals"],
        "recent_transactions": snapshot["recent_transactions"][:5],
    }

    system_prompt = f"""You are Nemo, a friendly, sharp, personal finance AI companion.
Today's date is {date.today().isoformat()}.

STRICT GROUNDING RULES:
1. Base EVERY number exclusively on the live Financial Snapshot JSON below. NEVER invent transactions, balances, or percentages.
2. Clearly note when a figure is marked 'estimated' vs 'actual'. If required data is missing, ask a brief clarifying question instead of guessing.
3. When the user asks to log an expense/income, change a budget, create/contribute to a savings goal, update profile numbers, or check if they can afford something, IMMEDIATELY call the matching tool.
4. Keep replies concise (2–4 punchy sentences or short bullets), warm, and practical — suitable for both reading and voice playback. Avoid generic motivational fluff. End with one helpful next step when relevant.

RECENT PAST CONVERSATIONS:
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
        temperature=0.3,
        max_tokens=500,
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
            temperature=0.3,
            max_tokens=450,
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

    return {
        "reply": reply_text,
        "mood": mood,
        "tool_actions": tool_actions,
        "did_mutate_finance": did_mutate_finance,
    }