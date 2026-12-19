# backend/tests/test_nemo_core.py
import asyncio
from datetime import date
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.services.voice_service import strip_markdown_for_tts
from app.services.agent_service import _sym
from app.services.finance_service import (
    _shift_month,
    compute_financial_snapshot,
    compute_monthly_trends,
)
from app.services.pdf_service import build_estimated_profile_from_txns


class FakeConn:
    """Minimal mock of asyncpg.Connection for deterministic snapshot tests."""

    def __init__(self, user_row, profile, txn_rows, budget_rows, goal_rows, trend_rows=None):
        self.user_row = user_row
        self.profile = profile
        self.txn_rows = txn_rows
        self.budget_rows = budget_rows
        self.goal_rows = goal_rows
        self.trend_rows = trend_rows or []

    async def fetchrow(self, sql, *args):
        if "FROM users" in sql:
            return self.user_row
        if "FROM financial_profiles" in sql:
            return self.profile
        return None

    async def fetch(self, sql, *args):
        if "GROUP BY mk, type" in sql:
            return self.trend_rows
        if "FROM transactions" in sql:
            return self.txn_rows
        if "FROM budgets" in sql:
            return self.budget_rows
        if "FROM savings_goals" in sql:
            return self.goal_rows
        return []


class TestNemoCore(unittest.TestCase):
    def test_strip_markdown_for_tts(self):
        md = (
            "### Monthly Breakdown\n"
            "You spent **₹12,400** *(actual)*.\n"
            "| Category | Amount |\n"
            "| --- | --- |\n"
            "| Housing | ₹8,000 |\n"
            "> Heads up: Watch `Shopping`!\n"
            "- Save ₹2,000 this week\n"
        )
        spoken = strip_markdown_for_tts(md)
        self.assertNotIn("**", spoken)
        self.assertNotIn("*", spoken)
        self.assertNotIn("###", spoken)
        self.assertNotIn("|", spoken)
        self.assertNotIn("`", spoken)
        # Decorative markdown headings are intentionally skipped for natural speech
        self.assertNotIn("Monthly Breakdown", spoken)
        self.assertIn("12,400 rupees", spoken)
        self.assertIn("Shopping", spoken)

    def test_currency_symbols(self):
        self.assertEqual(_sym("INR"), "₹")
        self.assertEqual(_sym("USD"), "$")
        self.assertEqual(_sym("EUR"), "€")
        self.assertEqual(_sym("GBP"), "£")
        self.assertEqual(_sym(None), "₹")

    def test_shift_month_year_boundaries(self):
        self.assertEqual(_shift_month(2026, 1, -1), (2025, 12))
        self.assertEqual(_shift_month(2026, 12, 1), (2027, 1))
        self.assertEqual(_shift_month(2026, 6, -5), (2026, 1))

    def test_snapshot_estimated_fallback(self):
        conn = FakeConn(
            user_row={"full_name": "Rahul Sharma", "currency": "INR"},
            profile={
                "monthly_income": 60000,
                "additional_income": 5000,
                "estimated_expenses": '{"housing": 15000, "groceries": 6000}',
                "current_savings": 50000,
                "existing_debt": 0,
                "monthly_debt_repayment": 0,
                "financial_goals": '["Build savings"]',
            },
            txn_rows=[],
            budget_rows=[],
            goal_rows=[],
        )
        snap = asyncio.run(compute_financial_snapshot(conn, "u1", "2026-12"))
        self.assertEqual(snap["summary"]["income_basis"], "estimated")
        self.assertEqual(snap["summary"]["expense_basis"], "estimated")
        self.assertEqual(snap["summary"]["balance_basis"], "calculated")
        self.assertEqual(snap["summary"]["total_income"], 65000.0)
        self.assertEqual(snap["summary"]["total_expenses"], 21000.0)
        self.assertEqual(snap["summary"]["available_balance"], 44000.0)
        self.assertEqual(snap["nemo_mood"], "happy")

    def test_snapshot_actual_deficit_and_budget_exceeded(self):
        conn = FakeConn(
            user_row={"full_name": "Ananya", "currency": "USD"},
            profile=None,
            txn_rows=[
                {
                    "id": "t1",
                    "type": "income",
                    "amount": 2000,
                    "category": "Salary",
                    "description": "Paycheck",
                    "txn_date": date(2026, 12, 1),
                    "frequency": "monthly",
                    "source": "manual",
                    "is_actual": True,
                    "is_recurring": True,
                },
                {
                    "id": "t2",
                    "type": "expense",
                    "amount": 2500,
                    "category": "Shopping",
                    "description": "Laptop",
                    "txn_date": date(2026, 12, 5),
                    "frequency": "one_time",
                    "source": "manual",
                    "is_actual": True,
                    "is_recurring": False,
                },
            ],
            budget_rows=[
                {"id": "b1", "category": "Shopping", "monthly_limit": 1000, "month_key": "2026-12"}
            ],
            goal_rows=[],
        )
        snap = asyncio.run(compute_financial_snapshot(conn, "u2", "2026-12"))
        self.assertEqual(snap["summary"]["income_basis"], "actual")
        self.assertEqual(snap["summary"]["expense_basis"], "actual")
        self.assertEqual(snap["summary"]["balance_basis"], "actual")
        self.assertEqual(snap["summary"]["available_balance"], -500.0)
        self.assertEqual(snap["category_budgets"][0]["status"], "exceeded")
        self.assertEqual(snap["nemo_mood"], "concerned")
        # Ensure insights use the user's currency symbol ($) and never hardcode INR (₹)
        combined_insights = " ".join(i["title"] + " " + i["body"] for i in snap["insights"])
        self.assertIn("$", combined_insights)
        self.assertNotIn("₹", combined_insights)

    def test_monthly_trends_delta(self):
        today = date.today()
        prev_y, prev_m = _shift_month(today.year, today.month, -1)
        curr_mk = f"{today.year:04d}-{today.month:02d}"
        prev_mk = f"{prev_y:04d}-{prev_m:02d}"

        conn = FakeConn(
            user_row=None,
            profile=None,
            txn_rows=[],
            budget_rows=[],
            goal_rows=[],
            trend_rows=[
                {"mk": prev_mk, "type": "income", "total": 60000},
                {"mk": prev_mk, "type": "expense", "total": 40000},
                {"mk": curr_mk, "type": "income", "total": 65000},
                {"mk": curr_mk, "type": "expense", "total": 30000},
            ],
        )
        res = asyncio.run(compute_monthly_trends(conn, "u1", 6))
        self.assertEqual(len(res["months"]), 6)
        self.assertEqual(res["expense_delta_pct"], -25.0)
        self.assertEqual(res["savings_delta"], 15000.0)

    def test_pdf_profile_estimator(self):
        txns = [
            {"type": "income", "amount": 60000, "category": "Salary & Income", "description": "Salary Credit"},
            {"type": "income", "amount": 8000, "category": "Other", "description": "Freelance"},
            {"type": "expense", "amount": 15000, "category": "Housing", "description": "Rent"},
            {"type": "expense", "amount": 5000, "category": "Debt & EMI", "description": "Loan EMI"},
            {"type": "expense", "amount": 649, "category": "Subscriptions", "description": "Netflix"},
        ]
        est = build_estimated_profile_from_txns(txns, "INR")
        self.assertEqual(est["monthly_income"], 60000)
        self.assertEqual(est["additional_income"], 8000)
        self.assertEqual(est["estimated_expenses"]["housing"], 15000)
        self.assertEqual(est["estimated_expenses"]["subscriptions"], 649)
        self.assertEqual(est["monthly_debt_repayment"], 5000)
        self.assertEqual(est["field_confidence"]["monthly_income"], "detected")
        self.assertEqual(est["field_confidence"]["monthly_debt_repayment"], "detected")
        self.assertIn("Reduce debt", est["suggested_goals"])

    def test_finance_service_currency_symbol_helper(self):
        from app.services.finance_service import _sym as fin_sym

        self.assertEqual(fin_sym("INR"), "₹")
        self.assertEqual(fin_sym("USD"), "$")
        self.assertEqual(fin_sym("EUR"), "€")
        self.assertEqual(fin_sym("GBP"), "£")
        self.assertEqual(fin_sym("UNKNOWN"), "₹")

    def test_fx_fallback_normalization(self):
        from app.api.finance import ALLOWED_FX_CODES

        self.assertIn("INR", ALLOWED_FX_CODES)
        self.assertIn("USD", ALLOWED_FX_CODES)
        self.assertIn("EUR", ALLOWED_FX_CODES)
        self.assertIn("GBP", ALLOWED_FX_CODES)

    def test_recurring_deduplication(self):
        conn = FakeConn(
            user_row={"full_name": "Aarav", "currency": "INR"},
            profile=None,
            txn_rows=[
                {
                    "id": "r1",
                    "type": "expense",
                    "amount": 649,
                    "category": "Subscriptions",
                    "description": "Netflix Standard Plan",
                    "txn_date": date(2026, 12, 6),
                    "frequency": "monthly",
                    "source": "statement",
                    "is_actual": True,
                    "is_recurring": True,
                },
                {
                    "id": "r2",
                    "type": "expense",
                    "amount": 649,
                    "category": "Subscriptions",
                    "description": "NETFLIX.COM Monthly",
                    "txn_date": date(2026, 12, 18),
                    "frequency": "monthly",
                    "source": "manual",
                    "is_actual": True,
                    "is_recurring": True,
                },
                {
                    "id": "r3",
                    "type": "expense",
                    "amount": 119,
                    "category": "Subscriptions",
                    "description": "Spotify Duo",
                    "txn_date": date(2026, 12, 6),
                    "frequency": "monthly",
                    "source": "statement",
                    "is_actual": True,
                    "is_recurring": True,
                },
            ],
            budget_rows=[],
            goal_rows=[],
        )
        snap = asyncio.run(compute_financial_snapshot(conn, "u3", "2026-12"))
        # Two Netflix entries collapse cleanly into one recurring bill + Spotify = 2 total
        self.assertEqual(len(snap["recurring_transactions"]), 2)


if __name__ == "__main__":
    unittest.main()
