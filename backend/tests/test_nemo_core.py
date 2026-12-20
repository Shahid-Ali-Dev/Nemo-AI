# backend/tests/test_nemo_core.py
import asyncio
from datetime import date
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.services.voice_service import strip_markdown_for_tts
from app.api.chat import _strip_markdown_preview
from app.api.documents import clean_doc_summary, format_doc_display_name
from app.services.agent_service import _normalize_reply_markdown, _sym
from app.services.pdf_export_service import (
    compute_health_score_report,
    generate_dashboard_report_pdf,
    generate_transactions_pdf,
)
from app.services.email_service import (
    _code_box_html,
    _generate_otp,
    _hash_code,
    _render_email_shell,
)
from app.services.finance_service import (
    _shift_month,
    compute_financial_snapshot,
    compute_monthly_trends,
)
from app.services.pdf_service import build_estimated_profile_from_txns, normalize_currency_code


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

    def test_sanitize_table_moves_prose_out_of_amount_column(self):
        raw = (
            "You can’t afford a ₹20,000 phone right now\n\n"
            "| Item | Amount (₹) |\n"
            "| --- | ---: |\n"
            "| Current available balance (incl. safe-daily spend) | 24,300 |\n"
            "| Overall budget – remaining for the month | 18,500 |\n"
            "| Balance after the phone purchase | \u20111,500 (over budget) |\n"
            "| Savings goal – “Build savings” remaining amount | 35,000 |\n"
            "| Impact on savings goal if you still buy | You’d need an extra ₹1,500 just to break even, pushing the goal farther out |\n"
        )
        cleaned = _normalize_reply_markdown(raw)
        # Numeric amount column keeps only clean numbers
        self.assertIn("| Balance after the phone purchase (over budget) | -1,500 |", cleaned)
        self.assertIn("| Current available balance (incl. safe-daily spend) | 24,300 |", cleaned)
        # Prose impact row moved out of the table into a bullet below
        self.assertNotIn("| Impact on savings goal if you still buy |", cleaned)
        self.assertIn(
            "- **Impact on savings goal if you still buy:** You’d need an extra ₹1,500 just to break even, pushing the goal farther out",
            cleaned,
        )

    def test_sanitize_table_leaves_clean_and_text_tables_intact(self):
        clean_md = (
            "| Category | Monthly Cap |\n"
            "| --- | ---: |\n"
            "| Housing | ₹15,000 |\n"
            "| Groceries | ₹6,000 |\n"
        )
        self.assertEqual(_normalize_reply_markdown(clean_md), clean_md.strip())

        text_md = (
            "| Item | Status |\n"
            "| --- | --- |\n"
            "| Phone | Delayed until next month surplus is available |\n"
        )
        self.assertEqual(_normalize_reply_markdown(text_md), text_md.strip())

    def test_email_otp_generation_and_hash_isolation(self):
        code = _generate_otp()
        self.assertEqual(len(code), 6)
        self.assertTrue(code.isdigit())

        h_verify = _hash_code("user@example.com", "verify_email", code)
        h_verify_upper = _hash_code("USER@Example.com", "verify_email", code)
        h_reset = _hash_code("user@example.com", "reset_password", code)
        # Same email/purpose normalizes case; different purpose yields a distinct hash
        self.assertEqual(h_verify, h_verify_upper)
        self.assertNotEqual(h_verify, h_reset)

    def test_email_html_template_renders_safely(self):
        box = _code_box_html("123456", 10)
        # Contiguous code text ensures Gmail "Copy code" chip & manual paste work
        self.assertIn(">123456<", box)
        self.assertNotIn("1 2 3 4 5 6", box)
        self.assertIn("10 min", box)
        doc = _render_email_shell(
            badge_text="Verify Email",
            badge_bg="#000",
            badge_color="#fff",
            heading="Confirm <script>alert(1)</script>",
            greeting="Hi Alex,",
            body_html=box,
            preheader="Code 123456",
            footer_note="Ignore if unrequested.",
        )
        self.assertNotIn("<script>alert(1)</script>", doc)
        self.assertIn("Nemo AI", doc)
        self.assertIn("Terms of Service", doc)
        self.assertIn("Privacy Policy", doc)

    def test_chat_preview_strips_markdown(self):
        raw = "✅ **New goal created:** iPhone purchase — target ₹80,000\n| Item | Amount |\n| --- | ---: |\n| Saved | ₹5,000 |"
        preview = _strip_markdown_preview(raw)
        self.assertNotIn("**", preview)
        self.assertNotIn("| --- |", preview)
        self.assertIn("New goal created: iPhone purchase", preview)

    def test_documents_humanize_uuid_and_clean_summary(self):
        from datetime import datetime, timezone

        ts = datetime(2026, 12, 20, tzinfo=timezone.utc)
        name = format_doc_display_name(
            "e352a301-0ca8-4c96-863c-710f717deddf.pdf",
            "statement",
            "Unknown · October 2026 - November 2026 · 21 txns",
            ts,
        )
        self.assertEqual(name, "Bank Statement · October 2026 - November 2026")
        self.assertNotIn("e352a301", name)

        raw_sum = "- **Document type:** Bank Statement - **Merchant / sender / bank name:** SAMPLE (Relationship Checking) - **Total amount and currency:** - Beginning balance: $69.96"
        cleaned = clean_doc_summary(raw_sum)
        self.assertNotIn("**", cleaned)
        self.assertNotIn("Document type:", cleaned)
        self.assertIn("Bank Statement", cleaned)
        self.assertIn("SAMPLE", cleaned)

        self.assertEqual(
            clean_doc_summary("Unknown · October 2026 - November 2026 · 21 txns"),
            "October 2026 - November 2026 · 21 txns",
        )

    def test_generate_transactions_pdf_multipage(self):
        txns = [
            {
                "txn_date": f"2026-12-{(i % 28) + 1:02d}",
                "type": "income" if i % 5 == 0 else "expense",
                "category": "Salary" if i % 5 == 0 else "Food & Dining",
                "description": f"Sample Entry {i + 1}",
                "amount": 1000.0 + i * 25,
                "is_recurring": (i % 7 == 0),
            }
            for i in range(45)
        ]
        pdf_bytes = generate_transactions_pdf(
            period_label="December 2026",
            currency="INR",
            income=10000.0,
            expense=5500.0,
            net=4500.0,
            transactions=txns,
            user_name="Alex",
        )
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4"))
        self.assertIn(b"%%EOF", pdf_bytes)
        self.assertIn(b"/Count 2", pdf_bytes)  # 45 rows spans 2 clean A4 pages
        # Vector ₹ glyph drawn via PDF curve path instead of ugly "Rs." fallback
        self.assertNotIn(b"Rs.", pdf_bytes)
        self.assertIn(b"1 J 1 j", pdf_bytes)

    def test_normalize_currency_code(self):
        self.assertEqual(normalize_currency_code("$"), "USD")
        self.assertEqual(normalize_currency_code("us dollar"), "USD")
        self.assertEqual(normalize_currency_code("USD ($)"), "USD")
        self.assertEqual(normalize_currency_code("₹"), "INR")
        self.assertEqual(normalize_currency_code("Rs."), "INR")
        self.assertEqual(normalize_currency_code("indian rupee"), "INR")
        self.assertEqual(normalize_currency_code("€"), "EUR")
        self.assertEqual(normalize_currency_code("£"), "GBP")
        self.assertEqual(normalize_currency_code("sgd"), "SGD")
        self.assertEqual(normalize_currency_code("AED"), "AED")
        self.assertEqual(normalize_currency_code(None, fallback=None), None)
        self.assertEqual(normalize_currency_code("unknown", fallback=None), None)
        self.assertEqual(normalize_currency_code("", fallback="INR"), "INR")

    def test_generate_dashboard_report_pdf_full(self):
        snapshot = {
            "month_key": "2026-12",
            "user_name": "Priya Patel",
            "currency": "INR",
            "nemo_mood": "happy",
            "summary": {
                "total_income": 85000.0,
                "income_basis": "actual",
                "total_expenses": 48500.0,
                "expense_basis": "actual",
                "available_balance": 36500.0,
                "balance_basis": "actual",
                "savings_amount": 180000.0,
                "savings_basis": "actual",
                "existing_debt": 120000.0,
                "monthly_debt_repayment": 8000.0,
            },
            "overall_budget": {
                "category": "overall",
                "monthly_limit": 55000.0,
                "spent": 48500.0,
                "remaining": 6500.0,
                "percent_used": 88.2,
                "status": "warning",
            },
            "category_budgets": [
                {"category": "Housing", "monthly_limit": 20000.0, "spent": 18000.0, "remaining": 2000.0, "percent_used": 90.0, "status": "warning"},
                {"category": "Food & Dining", "monthly_limit": 6000.0, "spent": 7500.0, "remaining": -1500.0, "percent_used": 125.0, "status": "exceeded"},
            ],
            "expense_breakdown": [
                {"category": "Housing", "amount": 18000.0, "percentage": 37.1, "color": "#0B162C"},
                {"category": "Food & Dining", "amount": 7500.0, "percentage": 15.5, "color": "#F97316"},
                {"category": "Groceries", "amount": 9000.0, "percentage": 18.6, "color": "#0EA5A4"},
                {"category": "Debt & EMI", "amount": 8000.0, "percentage": 16.5, "color": "#64748B"},
                {"category": "Subscriptions", "amount": 6000.0, "percentage": 12.3, "color": "#EF4444"},
            ],
            "recurring_transactions": [
                {"description": "Apartment Rent", "category": "Housing", "amount": 18000.0},
                {"description": "Netflix Plan", "category": "Subscriptions", "amount": 649.0},
            ],
            "savings_goals": [
                {"name": "Emergency Fund", "current_amount": 180000.0, "target_amount": 300000.0, "progress_pct": 60.0, "target_date": "2027-06-30"},
            ],
            "insights": [
                {"type": "warning", "title": "Food & Dining budget exceeded", "body": "You exceeded your monthly limit by 1,500."},
                {"type": "positive", "title": "Strong monthly surplus", "body": "You retained 43% of your income this month."},
            ],
        }
        trends = {
            "months": [
                {"month_key": "2026-07", "label": "Jul", "income": 80000, "expenses": 52000, "savings": 28000},
                {"month_key": "2026-08", "label": "Aug", "income": 82000, "expenses": 50000, "savings": 32000},
                {"month_key": "2026-09", "label": "Sep", "income": 82000, "expenses": 49000, "savings": 33000},
                {"month_key": "2026-10", "label": "Oct", "income": 85000, "expenses": 51000, "savings": 34000},
                {"month_key": "2026-11", "label": "Nov", "income": 85000, "expenses": 47000, "savings": 38000},
                {"month_key": "2026-12", "label": "Dec", "income": 85000, "expenses": 48500, "savings": 36500},
            ],
            "expense_delta_pct": 3.2,
            "days_left_in_month": 12,
        }
        txns = [
            {"txn_date": "2026-12-01", "type": "income", "category": "Salary & Income", "description": "TechCorp Payroll", "amount": 85000.0, "is_recurring": True},
            {"txn_date": "2026-12-02", "type": "expense", "category": "Housing", "description": "Apartment Rent", "amount": 18000.0, "is_recurring": True},
            {"txn_date": "2026-12-05", "type": "expense", "category": "Food & Dining", "description": "Swiggy Orders", "amount": 7500.0, "is_recurring": False},
        ]

        health = compute_health_score_report(snapshot)
        self.assertGreaterEqual(health["total"], 70)
        self.assertIn(health["grade"], ("Solid", "Thriving"))

        pdf_bytes = generate_dashboard_report_pdf(
            snapshot=snapshot,
            trends=trends,
            transactions=txns,
            period_label="December 2026",
            include_visuals=True,
            include_budgets_goals=True,
            include_recommendations=True,
            include_transactions=True,
        )
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4"))
        self.assertIn(b"%%EOF", pdf_bytes)
        self.assertIn(b"/Count 3", pdf_bytes)  # Summary+Visuals, Trends+Plan+Recs, Ledger
        self.assertNotIn(b"Rs.", pdf_bytes)
        self.assertIn(b"EXECUTIVE FINANCIAL REPORT", pdf_bytes)
        self.assertIn(b"Financial Health Score", pdf_bytes)
        self.assertIn(b"6-Month Cashflow Trend", pdf_bytes)

        # Toggle everything optional off -> compact 1-page summary PDF
        minimal_pdf = generate_dashboard_report_pdf(
            snapshot=snapshot,
            trends=trends,
            transactions=txns,
            period_label="December 2026",
            include_visuals=False,
            include_budgets_goals=False,
            include_recommendations=False,
            include_transactions=False,
        )
        self.assertTrue(minimal_pdf.startswith(b"%PDF-1.4"))
        self.assertIn(b"/Count 1", minimal_pdf)


if __name__ == "__main__":
    unittest.main()
