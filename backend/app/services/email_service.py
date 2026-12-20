# backend/app/services/email_service.py
"""Professional transactional email delivery via Brevo REST API."""
import hashlib
import hmac
import html
import logging
import secrets
from datetime import datetime, timedelta, timezone
import asyncpg
import httpx
from fastapi import HTTPException
from app.core.config import settings

logger = logging.getLogger("nemo.email")

BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"


def _is_brevo_configured() -> bool:
    return bool(settings.BREVO_API_KEY.strip() and settings.BREVO_SENDER_EMAIL.strip())


def _hash_code(email: str, purpose: str, code: str) -> str:
    msg = f"{email.lower().strip()}:{purpose}:{code.strip()}".encode("utf-8")
    return hmac.new(settings.JWT_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _legal_links() -> tuple[str, str, str]:
    base = (settings.APP_PUBLIC_URL or "https://nemo-ai-8u4a.onrender.com").rstrip("/")
    terms = (settings.TERMS_URL or f"{base}/legal/terms").strip()
    privacy = (settings.PRIVACY_URL or f"{base}/legal/privacy").strip()
    support = (settings.SUPPORT_EMAIL or settings.BREVO_SENDER_EMAIL or "").strip()
    return terms, privacy, support


def _render_email_shell(
    *,
    badge_text: str,
    badge_bg: str,
    badge_color: str,
    heading: str,
    greeting: str,
    body_html: str,
    preheader: str,
    footer_note: str,
) -> str:
    safe_preheader = html.escape(preheader)
    safe_badge = html.escape(badge_text)
    safe_heading = html.escape(heading)
    safe_greeting = html.escape(greeting)
    safe_footer = html.escape(footer_note)
    terms_url, privacy_url, support_email = _legal_links()
    safe_terms = html.escape(terms_url, quote=True)
    safe_privacy = html.escape(privacy_url, quote=True)
    support_html = (
        f'<span style="color:#CBD5E1;padding:0 2px;">&middot;</span>'
        f'<a href="mailto:{html.escape(support_email, quote=True)}" '
        f'style="display:inline-block;padding:4px 6px;color:#0F766E;text-decoration:none;font-weight:600;">Support</a>'
        if support_email
        else ""
    )
    year = datetime.now(timezone.utc).year

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no" />
  <title>{safe_heading}</title>
</head>
<body style="margin:0;padding:0;background-color:#EFF6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F2942;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{safe_preheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#EFF6FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#FFFFFF;border-radius:20px;border:1px solid #D9EAEF;overflow:hidden;box-shadow:0 8px 28px rgba(15,41,66,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#0B1F35 0%,#0E4A56 100%);background-color:#0F2942;padding:20px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align:middle;white-space:nowrap;">
                    <span style="display:inline-block;width:9px;height:9px;border-radius:5px;background-color:#2DD4BF;margin-right:7px;vertical-align:middle;"></span>
                    <span style="font-size:15.5px;font-weight:800;letter-spacing:0.6px;color:#FFFFFF;text-transform:uppercase;vertical-align:middle;">Nemo AI</span>
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:{badge_bg};color:{badge_color};font-size:10.5px;font-weight:700;letter-spacing:0.3px;">{safe_badge}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 22px 22px 22px;">
              <h1 style="margin:0 0 10px 0;font-size:21px;line-height:28px;font-weight:800;color:#0F2942;letter-spacing:-0.3px;">{safe_heading}</h1>
              <p style="margin:0 0 14px 0;font-size:14px;line-height:22px;color:#475569;">{safe_greeting}</p>
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 22px 22px 22px;background-color:#F8FBFD;border-top:1px solid #E6F0F4;text-align:center;">
              <p style="margin:0 0 12px 0;font-size:12px;line-height:18px;color:#64748B;">{safe_footer}</p>
              <p style="margin:0 0 10px 0;font-size:12px;line-height:20px;">
                <a href="{safe_terms}" style="display:inline-block;padding:4px 6px;color:#0F766E;text-decoration:none;font-weight:600;">Terms of Service</a>
                <span style="color:#CBD5E1;padding:0 2px;">&middot;</span>
                <a href="{safe_privacy}" style="display:inline-block;padding:4px 6px;color:#0F766E;text-decoration:none;font-weight:600;">Privacy Policy</a>
                {support_html}
              </p>
              <p style="margin:0;font-size:11px;line-height:16px;color:#94A3B8;">&copy; {year} Nemo AI &middot; Personal finance companion</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _code_box_html(code: str, expire_minutes: int, accent: str = "#0D9488", bg: str = "#F0FDFA", border: str = "#99F6E4") -> str:
    # Keep the digits contiguous (no spaces in the DOM text!) so Gmail's
    # "Copy code" pill, iOS/Android OTP autofill, and manual copy-paste all work.
    clean_code = "".join(ch for ch in (code or "") if ch.isdigit())
    return f"""
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 18px 0;">
      <tr>
        <td align="center" style="background-color:{bg};border:1.5px solid {border};border-radius:16px;padding:18px 14px;">
          <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:1.1px;color:{accent};margin-bottom:8px;">One-time verification code</div>
          <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;line-height:40px;font-weight:800;letter-spacing:8px;padding-left:8px;color:#0F2942;-webkit-user-select:all;user-select:all;">{html.escape(clean_code)}</div>
          <div style="font-size:12px;line-height:18px;color:#64748B;margin-top:10px;">Tap or copy code &middot; Expires in <strong>{expire_minutes} min</strong></div>
        </td>
      </tr>
    </table>"""


async def send_email_via_brevo(
    *,
    to_email: str,
    to_name: str,
    subject: str,
    html_content: str,
    text_content: str,
    strict: bool = False,
) -> bool:
    """Send an email via Brevo v3 SMTP API. Returns True if delivered to Brevo."""
    if not _is_brevo_configured():
        logger.warning(
            "Brevo is not configured (set BREVO_API_KEY and BREVO_SENDER_EMAIL in backend/.env). "
            "Skipped email to %s | Subject: %s | Body: %s",
            to_email,
            subject,
            text_content.replace("\n", " "),
        )
        return False

    payload = {
        "sender": {
            "name": settings.BREVO_SENDER_NAME or "Nemo AI",
            "email": settings.BREVO_SENDER_EMAIL.strip(),
        },
        "to": [{"email": to_email, "name": to_name or to_email}],
        "subject": subject,
        "htmlContent": html_content,
        "textContent": text_content,
    }
    headers = {
        "api-key": settings.BREVO_API_KEY.strip(),
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            res = await client.post(BREVO_API_URL, json=payload, headers=headers)
        if res.status_code not in (200, 201, 202):
            logger.error("Brevo send failed (%s): %s", res.status_code, res.text[:300])
            if strict:
                raise HTTPException(
                    status_code=502,
                    detail="Could not send email right now. Please try again shortly.",
                )
            return False
        logger.info("Sent email via Brevo to %s (%s)", to_email, subject)
        return True
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Brevo request error for %s: %s", to_email, str(exc)[:200])
        if strict:
            raise HTTPException(
                status_code=502,
                detail="Could not send email right now. Please try again shortly.",
            )
        return False


async def issue_email_code(
    conn: asyncpg.Connection,
    *,
    email: str,
    purpose: str,
    user_id: str | None = None,
    enforce_cooldown: bool = True,
) -> str | None:
    """Create a fresh hashed 6-digit OTP in DB with cooldown & previous-code invalidation."""
    clean_email = email.lower().strip()
    now = datetime.now(timezone.utc)

    latest = await conn.fetchrow(
        """
        SELECT created_at FROM email_verification_codes
        WHERE email = $1 AND purpose = $2
        ORDER BY created_at DESC
        LIMIT 1
        """,
        clean_email,
        purpose,
    )
    cooldown = max(10, int(settings.EMAIL_CODE_RESEND_SECONDS))
    if latest and latest["created_at"] is not None:
        elapsed = (now - latest["created_at"]).total_seconds()
        if elapsed < cooldown:
            if enforce_cooldown:
                wait_s = max(1, int(cooldown - elapsed))
                raise HTTPException(
                    status_code=429,
                    detail=f"Please wait {wait_s} seconds before requesting another code.",
                )
            return None

    # Invalidate any older unconsumed codes for this email + purpose
    await conn.execute(
        """
        UPDATE email_verification_codes
        SET consumed_at = NOW()
        WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL
        """,
        clean_email,
        purpose,
    )

    code = _generate_otp()
    expires_at = now + timedelta(minutes=int(settings.EMAIL_CODE_EXPIRE_MINUTES))
    code_hash = _hash_code(clean_email, purpose, code)

    await conn.execute(
        """
        INSERT INTO email_verification_codes (user_id, email, purpose, code_hash, expires_at)
        VALUES ($1, $2, $3, $4, $5)
        """,
        user_id,
        clean_email,
        purpose,
        code_hash,
        expires_at,
    )
    return code


async def verify_email_code(
    conn: asyncpg.Connection,
    *,
    email: str,
    purpose: str,
    code: str,
) -> str | None:
    """Validate and consume a 6-digit OTP. Returns user_id (or None) on success; raises HTTPException on failure."""
    clean_email = email.lower().strip()
    clean_code = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(clean_code) != 6:
        raise HTTPException(status_code=400, detail="Enter the 6-digit code sent to your email.")

    row = await conn.fetchrow(
        """
        SELECT id, user_id, code_hash, attempts, expires_at, consumed_at
        FROM email_verification_codes
        WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
        """,
        clean_email,
        purpose,
    )
    if not row:
        raise HTTPException(status_code=400, detail="No active code found. Please request a new code.")

    now = datetime.now(timezone.utc)
    if row["expires_at"] < now:
        await conn.execute(
            "UPDATE email_verification_codes SET consumed_at = NOW() WHERE id = $1", row["id"]
        )
        raise HTTPException(status_code=400, detail="This code has expired. Please request a new one.")

    if int(row["attempts"]) >= 5:
        await conn.execute(
            "UPDATE email_verification_codes SET consumed_at = NOW() WHERE id = $1", row["id"]
        )
        raise HTTPException(
            status_code=429,
            detail="Too many incorrect attempts. Please request a new code.",
        )

    expected = _hash_code(clean_email, purpose, clean_code)
    if not hmac.compare_digest(expected, row["code_hash"]):
        new_attempts = int(row["attempts"]) + 1
        if new_attempts >= 5:
            await conn.execute(
                "UPDATE email_verification_codes SET attempts = $2, consumed_at = NOW() WHERE id = $1",
                row["id"],
                new_attempts,
            )
            raise HTTPException(
                status_code=429,
                detail="Too many incorrect attempts. Please request a new code.",
            )
        await conn.execute(
            "UPDATE email_verification_codes SET attempts = $2 WHERE id = $1",
            row["id"],
            new_attempts,
        )
        remaining = 5 - new_attempts
        raise HTTPException(
            status_code=400,
            detail=f"Incorrect verification code. {remaining} attempt{'s' if remaining != 1 else ''} left.",
        )

    await conn.execute(
        "UPDATE email_verification_codes SET consumed_at = NOW() WHERE id = $1", row["id"]
    )
    return str(row["user_id"]) if row["user_id"] else None


async def send_verification_email(to_email: str, full_name: str, code: str) -> bool:
    first = (full_name or "there").split()[0]
    exp = int(settings.EMAIL_CODE_EXPIRE_MINUTES)
    body = f"""
    <p style="margin:0;font-size:14.5px;line-height:22px;color:#475569;">
      Welcome to Nemo AI! Enter the code below in the app to verify your email address and unlock your personalized finance dashboard.
    </p>
    {_code_box_html(code, exp)}
    <p style="margin:0;font-size:13px;line-height:20px;color:#64748B;">
      Verifying your email helps keep your budgets, bank statement imports, and Nemo conversations securely tied to you.
    </p>"""
    html_doc = _render_email_shell(
        badge_text="Verify Email",
        badge_bg="rgba(45,212,191,0.18)",
        badge_color="#5EEAD4",
        heading="Confirm your email address",
        greeting=f"Hi {first},",
        body_html=body,
        preheader=f"Your Nemo AI verification code is {code}. It expires in {exp} minutes.",
        footer_note="Didn't create a Nemo AI account? You can safely ignore this email — no account will be activated without this code.",
    )
    terms_url, privacy_url, _ = _legal_links()
    text_doc = (
        f"Your Nemo AI verification code is {code}.\n"
        f"Hi {first},\n\n"
        f"Enter {code} in the app to verify your email address. It expires in {exp} minutes.\n\n"
        "If you did not create a Nemo AI account, you can safely ignore this email.\n\n"
        f"Terms of Service: {terms_url}\nPrivacy Policy: {privacy_url}"
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject=f"{code} is your Nemo AI verification code",
        html_content=html_doc,
        text_content=text_doc,
        strict=True,
    )


async def send_password_reset_email(to_email: str, full_name: str, code: str) -> bool:
    first = (full_name or "there").split()[0]
    exp = int(settings.EMAIL_CODE_EXPIRE_MINUTES)
    body = f"""
    <p style="margin:0;font-size:14.5px;line-height:22px;color:#475569;">
      We received a request to reset (or set) the password for your Nemo AI account. Enter this code in the app to choose a new password.
    </p>
    {_code_box_html(code, exp, accent="#4F46E5", bg="#EEF2FF", border="#C7D2FE")}
    <p style="margin:0;font-size:13px;line-height:20px;color:#64748B;">
      If you normally sign in with Google, completing this reset will also let you sign in directly with your email and new password.
    </p>"""
    html_doc = _render_email_shell(
        badge_text="Password Reset",
        badge_bg="rgba(165,180,252,0.22)",
        badge_color="#C7D2FE",
        heading="Reset your password",
        greeting=f"Hi {first},",
        body_html=body,
        preheader=f"Use code {code} to reset your Nemo AI password.",
        footer_note="If you didn't request a password reset, you can safely ignore this email — your password has not changed.",
    )
    terms_url, privacy_url, _ = _legal_links()
    text_doc = (
        f"Your Nemo AI password reset code is {code}.\n"
        f"Hi {first},\n\n"
        f"Enter {code} in the app to choose a new password. It expires in {exp} minutes.\n\n"
        "If you did not request this, you can safely ignore this email.\n\n"
        f"Terms of Service: {terms_url}\nPrivacy Policy: {privacy_url}"
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject=f"{code} is your Nemo AI password reset code",
        html_content=html_doc,
        text_content=text_doc,
        strict=True,
    )


async def send_password_changed_email(to_email: str, full_name: str) -> bool:
    first = (full_name or "there").split()[0]
    timestamp = datetime.now(timezone.utc).strftime("%b %d, %Y at %H:%M UTC")
    body = f"""
    <p style="margin:0 0 14px 0;font-size:14.5px;line-height:22px;color:#475569;">
      Your Nemo AI password was successfully updated on <strong>{html.escape(timestamp)}</strong>.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:14px 0;">
      <tr>
        <td style="background-color:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:14px 16px;font-size:13px;line-height:20px;color:#166534;">
          You can now sign in with your email address and your updated password (and Google sign-in continues to work as usual if linked).
        </td>
      </tr>
    </table>"""
    html_doc = _render_email_shell(
        badge_text="Security Alert",
        badge_bg="rgba(52,211,153,0.2)",
        badge_color="#6EE7B7",
        heading="Your password was updated",
        greeting=f"Hi {first},",
        body_html=body,
        preheader="Security confirmation: your Nemo AI password was updated.",
        footer_note="If you did not make this change, please reset your password immediately from the login screen.",
    )
    text_doc = (
        f"Hi {first},\n\n"
        f"Your Nemo AI password was updated on {timestamp}.\n"
        "If this wasn't you, please reset your password right away from the login screen."
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject="Your Nemo AI password was updated",
        html_content=html_doc,
        text_content=text_doc,
        strict=False,
    )


async def send_delete_account_code_email(
    to_email: str, full_name: str, code: str, grace_days: int
) -> bool:
    first = (full_name or "there").split()[0]
    exp = int(settings.EMAIL_CODE_EXPIRE_MINUTES)
    body = f"""
    <p style="margin:0;font-size:14.5px;line-height:22px;color:#475569;">
      We received a request to schedule your Nemo AI account for deletion. Enter the code below to confirm this request.
    </p>
    {_code_box_html(code, exp, accent="#DC2626", bg="#FEF2F2", border="#FECACA")}
    <p style="margin:0;font-size:13px;line-height:20px;color:#64748B;">
      Your data will <strong>not</strong> be deleted immediately — you'll have a <strong>{grace_days}-day grace period</strong> to change your mind and restore everything simply by logging back in.
    </p>"""
    html_doc = _render_email_shell(
        badge_text="Confirm Action",
        badge_bg="rgba(251,113,133,0.22)",
        badge_color="#FECDD3",
        heading="Confirm account deletion request",
        greeting=f"Hi {first},",
        body_html=body,
        preheader=f"Verification code to schedule Nemo AI account deletion: {code}",
        footer_note="Didn't request account deletion? Do not share this code — consider updating your password right away.",
    )
    terms_url, privacy_url, _ = _legal_links()
    text_doc = (
        f"Your Nemo AI confirmation code is {code}.\n"
        f"Hi {first},\n\n"
        f"Enter {code} in the app to schedule account deletion. It expires in {exp} minutes.\n\n"
        f"Your account will have a {grace_days}-day grace period before data is permanently erased.\n\n"
        f"Terms of Service: {terms_url}\nPrivacy Policy: {privacy_url}"
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject=f"{code} is your Nemo AI confirmation code",
        html_content=html_doc,
        text_content=text_doc,
        strict=True,
    )


async def send_deletion_scheduled_email(
    to_email: str, full_name: str, scheduled_for: datetime, grace_days: int
) -> bool:
    first = (full_name or "there").split()[0]
    date_label = scheduled_for.strftime("%B %d, %Y")
    body = f"""
    <p style="margin:0 0 14px 0;font-size:14.5px;line-height:22px;color:#475569;">
      As requested, your Nemo AI account is scheduled for permanent deletion on <strong>{html.escape(date_label)}</strong> ({grace_days} days from now).
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0;">
      <tr>
        <td style="background-color:#FFF7ED;border:1px solid #FED7AA;border-radius:14px;padding:16px 18px;">
          <div style="font-size:12px;font-weight:800;color:#C2410C;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">What happens on {html.escape(date_label)}</div>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:21px;color:#7C2D12;">
            <li>Your financial profile, transactions, budgets &amp; savings goals will be permanently erased.</li>
            <li>All Nemo AI conversation threads &amp; saved documents will be wiped.</li>
            <li>This action cannot be undone after {html.escape(date_label)}.</li>
          </ul>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 6px 0;">
      <tr>
        <td style="background-color:#F0FDFA;border:1px solid #99F6E4;border-radius:14px;padding:14px 18px;">
          <div style="font-size:13.5px;font-weight:800;color:#0F766E;margin-bottom:4px;">Changed your mind?</div>
          <div style="font-size:13px;line-height:20px;color:#115E59;">
            No problem at all. Simply <strong>log back into Nemo AI</strong> anytime before {html.escape(date_label)} (or tap <em>Cancel Deletion</em> in Settings) and your account will be restored immediately with all your data intact.
          </div>
        </td>
      </tr>
    </table>"""
    html_doc = _render_email_shell(
        badge_text=f"{grace_days}-Day Grace",
        badge_bg="rgba(251,146,60,0.22)",
        badge_color="#FED7AA",
        heading="Account deletion scheduled",
        greeting=f"Hi {first},",
        body_html=body,
        preheader=f"Your Nemo AI account will be deleted on {date_label} unless you sign back in.",
        footer_note="If you did not request this deletion, log in immediately to cancel it and change your password.",
    )
    text_doc = (
        f"Hi {first},\n\n"
        f"Your Nemo AI account is scheduled for permanent deletion on {date_label} ({grace_days}-day grace period).\n\n"
        "Changed your mind? Simply log back into Nemo AI before that date (or cancel in Settings) to restore your account and keep all your data."
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject=f"Your Nemo AI account is scheduled for deletion ({date_label})",
        html_content=html_doc,
        text_content=text_doc,
        strict=False,
    )


async def send_deletion_cancelled_email(to_email: str, full_name: str) -> bool:
    first = (full_name or "there").split()[0]
    body = """
    <p style="margin:0 0 14px 0;font-size:14.5px;line-height:22px;color:#475569;">
      Great news — the scheduled deletion for your Nemo AI account has been <strong>cancelled</strong>.
    </p>
    <p style="margin:0;font-size:14px;line-height:22px;color:#475569;">
      All of your transactions, budgets, savings goals, documents, and Nemo chat history remain safe and untouched.
    </p>"""
    html_doc = _render_email_shell(
        badge_text="Restored",
        badge_bg="rgba(45,212,191,0.18)",
        badge_color="#5EEAD4",
        heading="Welcome back — deletion cancelled",
        greeting=f"Hi {first},",
        body_html=body,
        preheader="Your Nemo AI account deletion has been cancelled and your data is safe.",
        footer_note="If you didn't cancel this deletion, please update your password in Settings.",
    )
    text_doc = (
        f"Hi {first},\n\n"
        "Your scheduled Nemo AI account deletion has been cancelled. All of your data remains safe and intact."
    )
    return await send_email_via_brevo(
        to_email=to_email,
        to_name=full_name,
        subject="Welcome back — your Nemo AI deletion was cancelled",
        html_content=html_doc,
        text_content=text_doc,
        strict=False,
    )
