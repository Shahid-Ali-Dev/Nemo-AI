# backend/app/api/legal.py
"""Lightweight hosted Terms & Privacy HTML pages for email footer links."""
from datetime import datetime, timezone
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter(prefix="/legal", tags=["legal"])


def _render_legal_page(title: str, subtitle: str, sections: list[tuple[str, list[str]]]) -> str:
    year = datetime.now(timezone.utc).year
    blocks = []
    for heading, bullets in sections:
        li_html = "".join(f"<li>{b}</li>" for b in bullets)
        blocks.append(f'<section class="card"><h2>{heading}</h2><ul>{li_html}</ul></section>')
    body_html = "\n".join(blocks)
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{title} — Nemo AI</title>
  <style>
    body{{margin:0;background:#EFF6FA;color:#0F2942;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:1.6}}
    .wrap{{max-width:700px;margin:0 auto;padding:28px 16px 48px}}
    .hdr{{background:#0F2942;color:#FFF;padding:22px 24px;border-radius:18px;margin-bottom:18px}}
    .brand{{font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#5EEAD4;margin-bottom:6px}}
    h1{{margin:0 0 4px;font-size:24px;line-height:1.25}}
    .sub{{margin:0;font-size:13.5px;color:#CBD5E1}}
    .card{{background:#FFF;border:1px solid #D9EAEF;border-radius:16px;padding:18px 20px;margin-bottom:12px}}
    h2{{margin:0 0 8px;font-size:15.5px;color:#0F2942}}
    ul{{margin:0;padding-left:18px;color:#475569;font-size:14px}}
    li{{margin-bottom:6px}}
    .ftr{{text-align:center;font-size:12px;color:#64748B;margin-top:24px}}
    .ftr a{{color:#0F766E;text-decoration:none;font-weight:600;margin:0 6px}}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <div class="brand">Nemo AI</div>
      <h1>{title}</h1>
      <p class="sub">{subtitle}</p>
    </div>
    {body_html}
    <div class="ftr">
      <a href="/legal/terms">Terms of Service</a> &middot;
      <a href="/legal/privacy">Privacy Policy</a>
      <p style="margin:8px 0 0;color:#94A3B8">&copy; {year} Nemo AI</p>
    </div>
  </div>
</body>
</html>"""


@router.get("/privacy", response_class=HTMLResponse)
async def privacy_policy():
    sections = [
        ("1. Information We Collect", [
            "Account details: name, email address, currency preference, and authentication credentials (bcrypt-hashed password or Google identity).",
            "Financial data you provide: onboarding estimates, logged transactions, budgets, recurring bills, savings goals, and uploaded documents or voice notes.",
        ]),
        ("2. How We Use Your Data", [
            "To power your personalized dashboard, budget tracking, affordability checks, and AI companion responses grounded in your recorded numbers.",
            "To send transactional security emails (verification codes, password resets, and account deletion notices).",
            "We do not sell your personal or financial data to advertisers or data brokers.",
        ]),
        ("3. Security & Account Controls", [
            "Passwords are stored as bcrypt hashes and one-time verification codes are stored as keyed HMAC-SHA256 hashes with expiration and attempt limits.",
            "You can update your password, clear chat history, or schedule account deletion with a 30-day recovery grace period anytime from Settings.",
        ]),
    ]
    return HTMLResponse(_render_legal_page("Privacy Policy", "Effective December 20, 2026", sections))


@router.get("/terms", response_class=HTMLResponse)
async def terms_of_service():
    sections = [
        ("1. Acceptance of Terms", [
            "By creating an account, connecting Google, or using Nemo AI, you agree to these Terms of Service and our Privacy Policy.",
        ]),
        ("2. Informational Guidance Only", [
            "Nemo AI provides personal budgeting tools and AI-generated insights for informational purposes only — not licensed financial, tax, or legal advice.",
            "Always verify extracted statement rows, AI recommendations, and major financial decisions independently.",
        ]),
        ("3. Accounts & Deletion", [
            "Manual accounts require email verification. You are responsible for keeping your password and verification codes confidential.",
            "Scheduled account deletion includes a 30-day grace period during which logging back in automatically cancels deletion and restores your data.",
        ]),
    ]
    return HTMLResponse(_render_legal_page("Terms of Service", "Effective December 20, 2026", sections))
