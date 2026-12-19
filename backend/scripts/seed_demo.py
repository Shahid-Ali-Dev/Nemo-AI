# backend/scripts/seed_demo.py
"""
Seeds a rich 3-month showcase account for demo videos and judge APK evaluation.

Usage:
    cd backend
    python scripts/seed_demo.py
"""
import asyncio
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import asyncpg
import bcrypt
from app.core.config import settings


def _shift_month(y: int, m: int, delta: int) -> tuple[int, int]:
    idx = (y * 12 + (m - 1)) + delta
    return idx // 12, (idx % 12) + 1


async def main():
    email = "demo@nemoai.app"
    password = os.getenv("DEMO_PASSWORD", "nemo1234")
    pw_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    conn = await asyncpg.connect(settings.DATABASE_URL)
    try:
        existing = await conn.fetchval("SELECT id FROM users WHERE email = $1", email)
        if existing:
            await conn.execute("DELETE FROM users WHERE id = $1", existing)

        user_id = await conn.fetchval(
            """
            INSERT INTO users (email, password_hash, full_name, currency, onboarding_completed, onboarding_step)
            VALUES ($1, $2, 'Aarav Mehta', 'INR', TRUE, 5)
            RETURNING id
            """,
            email,
            pw_hash,
        )

        await conn.execute(
            """
            INSERT INTO financial_profiles (
                user_id, age_range, employment_status, occupation,
                monthly_income, primary_income_source, additional_income, pay_frequency,
                estimated_expenses, current_savings, existing_debt,
                monthly_debt_repayment, other_commitments,
                financial_goals, financial_challenges, statement_uploaded
            ) VALUES (
                $1, '25-34', 'Full-time', 'Product Designer',
                72000, 'Salary', 12000, 'monthly',
                $2::jsonb, 145000, 90000, 6500, 2000,
                $3::jsonb, $4::jsonb, TRUE
            )
            """,
            user_id,
            json.dumps(
                {
                    "housing": 18000,
                    "groceries": 6500,
                    "transportation": 3200,
                    "utilities": 2800,
                    "shopping": 4500,
                    "entertainment": 2000,
                    "subscriptions": 1468,
                    "healthcare": 1200,
                    "other": 1500,
                }
            ),
            json.dumps(["Build savings", "Reduce unnecessary spending"]),
            json.dumps(["Spending more than planned", "Not knowing how to allocate a paycheck"]),
        )

        today = date.today()
        for delta in (-2, -1, 0):
            y, m = _shift_month(today.year, today.month, delta)
            txns = [
                ("income", 72000, "Salary", "Monthly Salary Credit", date(y, m, 1), "monthly", "statement", True),
                ("income", 12000 if delta != -1 else 8000, "Freelance", "UI Consulting Project", date(y, m, 12), "one_time", "manual", False),
                ("expense", 18000, "Housing", "Apartment Rent", date(y, m, 2), "monthly", "statement", True),
                ("expense", 6150 + delta * 250, "Groceries", "FreshMart & Blinkit", date(y, m, 5), "one_time", "statement", False),
                ("expense", 649, "Subscriptions", "Netflix Standard", date(y, m, 6), "monthly", "statement", True),
                ("expense", 119, "Subscriptions", "Spotify Duo", date(y, m, 6), "monthly", "statement", True),
                ("expense", 700, "Subscriptions", "iCloud+ & Notion Plus", date(y, m, 7), "monthly", "statement", True),
                ("expense", 2950 - delta * 200, "Transportation", "Metro & Uber Rides", date(y, m, 9), "one_time", "statement", False),
                ("expense", 4120 if delta == 0 else 5400, "Food & Dining", "Restaurants & Coffee", date(y, m, 10), "one_time", "manual", False),
                ("expense", 5850 if delta == 0 else 3900, "Shopping", "Myntra & Electronics", date(y, m, 11), "one_time", "manual", False),
                ("expense", 2780, "Utilities & Bills", "Electricity & Fiber", date(y, m, 14), "monthly", "statement", True),
                ("expense", 6500, "Debt & EMI", "Education Loan EMI", date(y, m, 15), "monthly", "statement", True),
            ]
            for t_type, amt, cat, desc, dt, freq, src, rec in txns:
                await conn.execute(
                    """
                    INSERT INTO transactions
                        (user_id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)
                    """,
                    user_id, t_type, amt, cat, desc, dt, freq, src, rec,
                )

        curr_mk = today.strftime("%Y-%m")
        for cat, limit in [
            ("overall", 60000),
            ("Housing", 18000),
            ("Groceries", 7000),
            ("Food & Dining", 5000),
            ("Shopping", 4500),  # Intentionally over-budget for demo alert!
            ("Subscriptions", 2000),
        ]:
            await conn.execute(
                """
                INSERT INTO budgets (user_id, category, monthly_limit, month_key)
                VALUES ($1, $2, $3, $4)
                """,
                user_id, cat, limit, curr_mk,
            )

        await conn.execute(
            """
            INSERT INTO savings_goals (user_id, name, target_amount, current_amount, target_date, icon)
            VALUES
                ($1, 'Emergency Fund', 200000, 145000, $2, 'shield'),
                ($1, 'Japan Trip 2027', 120000, 42000, $3, 'plane')
            """,
            user_id,
            date(today.year + 1, 6, 30),
            date(today.year + 1, 10, 15),
        )

        # Sample chat thread showing formatted Markdown response
        s_id = await conn.fetchval(
            "INSERT INTO chat_sessions (user_id, title) VALUES ($1, 'Monthly spending check-in') RETURNING id",
            user_id,
        )
        await conn.execute(
            "INSERT INTO chat_messages (session_id, role, content) VALUES ($1, 'user', 'Where is most of my money going this month?')",
            s_id,
        )
        await conn.execute(
            """
            INSERT INTO chat_messages (session_id, role, content, mood)
            VALUES ($1, 'assistant', $2, 'concerned')
            """,
            s_id,
            (
                "### Top Spending Breakdown\n"
                "Your **Housing** and **Debt & EMI** are your biggest fixed items, while **Shopping** has crossed its monthly cap.\n\n"
                "| Category | Amount | Status |\n"
                "| --- | --- | --- |\n"
                "| Housing | ₹18,000 | On track |\n"
                "| Debt & EMI | ₹6,500 | Fixed |\n"
                "| Groceries | ₹6,150 | 88% used |\n"
                "| Shopping | ₹5,850 | **Over limit** |\n\n"
                "> Heads up: Shopping is **₹1,350 over** your ₹4,500 budget (actual).\n\n"
                "- Pause discretionary shopping for the rest of the month to protect your **Emergency Fund** streak.\n"
                "- Want me to adjust your Shopping limit or audit your **₹1,468/mo** subscriptions?"
            ),
        )

        print(f"Demo user seeded successfully!\n  Email: {email}\n  Password: {password}")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
