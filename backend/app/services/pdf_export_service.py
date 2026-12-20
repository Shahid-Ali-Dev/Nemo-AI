# backend/app/services/pdf_export_service.py
"""Zero-dependency pure-Python PDF 1.4 statement generator (A4, multi-page, styled)."""
from datetime import date
import calendar
import math

PAGE_W = 595.0
PAGE_H = 842.0
MARGIN_X = 36.0
CONTENT_W = PAGE_W - MARGIN_X * 2  # 523 pt

# Column X offsets (left-aligned amounts so small & large values share a crisp left edge)
COL_DATE = MARGIN_X + 10.0
COL_DESC = MARGIN_X + 76.0
COL_CAT = MARGIN_X + 268.0
COL_REC = MARGIN_X + 366.0
COL_AMT = MARGIN_X + 406.0  # leaves 117 pt width to right edge (plenty of room for large numbers & header)

_CURRENCY_SYMBOLS = {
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


def _pdf_escape(text: str) -> str:
    """Encode string safely for Type1 Helvetica WinAnsiEncoding PDF literals."""
    s = str(text or "")
    s = (
        s.replace("\u2014", "-")
        .replace("\u2013", "-")
        .replace("\u2011", "-")
        .replace("\u2212", "-")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u00b7", "|")
        .replace("\u2022", "*")
        .replace("\u00a0", " ")
        .replace("\u20b9", "Rs.")
    )
    raw = s.encode("cp1252", errors="replace")
    out = bytearray()
    for b in raw:
        if b in (ord("\\"), ord("("), ord(")")):
            out.extend(b"\\" + bytes([b]))
        elif b < 32:
            out.append(ord(" "))
        else:
            out.append(b)
    return out.decode("latin-1")


def _rgb(hex_color: str) -> str:
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    return f"{r:.3f} {g:.3f} {b:.3f}"


def _truncate(text: str, max_chars: int) -> str:
    clean = " ".join(str(text or "").split())
    if len(clean) <= max_chars:
        return clean
    return clean[: max(1, max_chars - 3)].rstrip() + "..."


def _est_text_w(text: str, font_size: float, bold: bool = False) -> float:
    """Estimate Helvetica / Helvetica-Bold string width conservatively."""
    factor = 0.56 if bold else 0.51
    total = 0.0
    for ch in text:
        if ch in "iIl.,:;|!' ":
            total += font_size * 0.28
        elif ch in "MWmw":
            total += font_size * (0.82 if bold else 0.78)
        elif ch == "₹":
            total += font_size * 0.56
        elif ch.isupper():
            total += font_size * (0.68 if bold else 0.64)
        else:
            total += font_size * factor
    return total


def _rect(
    cmds: list[str],
    x: float,
    y: float,
    w: float,
    h: float,
    fill: str | None = None,
    stroke: str | None = None,
    line_w: float = 0.75,
) -> None:
    if fill:
        cmds.append(f"{_rgb(fill)} rg")
    if stroke:
        cmds.append(f"{line_w:.2f} w {_rgb(stroke)} RG")
    op = "B" if (fill and stroke) else ("f" if fill else "S")
    cmds.append(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re {op}")


def _draw_rupee_glyph(
    cmds: list[str], x: float, y: float, size: float, color: str, bold: bool = False
) -> float:
    """Draw a crisp vector Indian Rupee (₹) glyph matching Helvetica metrics. Returns advance width."""
    h = size * 0.71
    w = size * 0.46
    sw = max(0.65, size * (0.102 if bold else 0.082))

    top_y = y + h
    mid_y = y + h * 0.68
    loop_bottom_y = y + h * 0.36
    gx = x + size * 0.04
    stem_x = gx + w * 0.09
    ctrl_x = gx + w * 0.88
    right_end = gx + w

    cmds.append(
        "q "
        f"{sw:.2f} w 1 J 1 j {_rgb(color)} RG "
        # Top horizontal bar
        f"{gx:.2f} {top_y:.2f} m {right_end:.2f} {top_y:.2f} l S "
        # Second horizontal bar
        f"{gx:.2f} {mid_y:.2f} m {right_end:.2f} {mid_y:.2f} l S "
        # Curved bowl + diagonal leg
        f"{gx + w * 0.24:.2f} {top_y:.2f} m "
        f"{gx + w * 0.62:.2f} {top_y:.2f} {ctrl_x:.2f} {y + h * 0.80:.2f} {gx + w * 0.66:.2f} {mid_y:.2f} c "
        f"{gx + w * 0.62:.2f} {y + h * 0.44:.2f} {gx + w * 0.38:.2f} {loop_bottom_y:.2f} {stem_x:.2f} {loop_bottom_y:.2f} c "
        f"{gx + w * 0.74:.2f} {y:.2f} l S "
        "Q"
    )
    return w + size * 0.18


def _text(
    cmds: list[str],
    x: float,
    y: float,
    value: str,
    size: float = 9.5,
    color: str = "#0F2942",
    bold: bool = False,
    align: str = "left",
) -> None:
    draw_x = x
    if align == "right":
        draw_x = x - _est_text_w(value, size, bold)
    elif align == "center":
        draw_x = x - _est_text_w(value, size, bold) / 2.0

    font_key = "/F2" if bold else "/F1"
    # Render text segments splitting out ₹ so it renders as a sharp vector glyph
    if "₹" not in value:
        safe = _pdf_escape(value)
        cmds.append(
            f"BT {font_key} {size:.1f} Tf {_rgb(color)} rg {draw_x:.2f} {y:.2f} Td ({safe}) Tj ET"
        )
        return

    cursor_x = draw_x
    parts = value.split("₹")
    for idx, part in enumerate(parts):
        if part:
            safe = _pdf_escape(part)
            cmds.append(
                f"BT {font_key} {size:.1f} Tf {_rgb(color)} rg {cursor_x:.2f} {y:.2f} Td ({safe}) Tj ET"
            )
            cursor_x += _est_text_w(part, size, bold)
        if idx < len(parts) - 1:
            cursor_x += _draw_rupee_glyph(cmds, cursor_x, y, size, color, bold=bold)


def _fmt_money(amount: float, currency: str, show_sign: bool = False) -> str:
    code = (currency or "INR").upper()
    symbol = _CURRENCY_SYMBOLS.get(code, f"{code} ")
    abs_val = abs(float(amount or 0.0))
    sign = ""
    if show_sign:
        sign = "+" if amount >= 0 else "-"
    elif amount < 0:
        sign = "-"
    return f"{sign}{symbol}{abs_val:,.2f}"


def _draw_table_header(cmds: list[str], top_y: float) -> float:
    bar_h = 24.0
    _rect(cmds, MARGIN_X, top_y - bar_h, CONTENT_W, bar_h, fill="#E7F4F3")
    y_txt = top_y - 15.0
    _text(cmds, COL_DATE, y_txt, "DATE", 7.8, "#0F766E", bold=True)
    _text(cmds, COL_DESC, y_txt, "DESCRIPTION", 7.8, "#0F766E", bold=True)
    _text(cmds, COL_CAT, y_txt, "CATEGORY", 7.8, "#0F766E", bold=True)
    _text(cmds, COL_REC, y_txt, "REC.", 7.8, "#0F766E", bold=True)
    # Left-aligned with generous space extending to right edge of bar
    _text(cmds, COL_AMT, y_txt, "AMOUNT", 7.8, "#0F766E", bold=True)
    return top_y - bar_h


def generate_transactions_pdf(
    *,
    period_label: str,
    currency: str,
    income: float,
    expense: float,
    net: float,
    transactions: list[dict],
    user_name: str = "",
) -> bytes:
    """Build a crisp, styled, multi-page A4 PDF statement from transaction rows."""
    exported_on = date.today().isoformat()
    pages: list[list[str]] = []

    cmds: list[str] = []
    # Top brand header banner
    hdr_h = 68.0
    hdr_y = PAGE_H - 36.0 - hdr_h
    _rect(cmds, MARGIN_X, hdr_y, CONTENT_W, hdr_h, fill="#0F2942")
    _rect(cmds, MARGIN_X, hdr_y, 6.0, hdr_h, fill="#0EA5A4")
    _text(cmds, MARGIN_X + 20, hdr_y + 44, "NEMO AI", 9.0, "#5EEAD4", bold=True)
    _text(cmds, MARGIN_X + 20, hdr_y + 20, "Transaction Statement", 19.0, "#FFFFFF", bold=True)
    meta_right = f"{period_label} | {len(transactions)} record{'s' if len(transactions) != 1 else ''}"
    _text(cmds, PAGE_W - MARGIN_X - 18, hdr_y + 42, meta_right, 8.8, "#CBD5E1", align="right")
    sub_right = f"Exported {exported_on}" + (f" | {user_name}" if user_name else "")
    _text(cmds, PAGE_W - MARGIN_X - 18, hdr_y + 24, _truncate(sub_right, 44), 8.3, "#94A3B8", align="right")

    # Summary KPI cards
    cards_y = hdr_y - 16.0 - 54.0
    gap = 10.0
    card_w = (CONTENT_W - gap * 2) / 3.0
    kpis = [
        ("TOTAL INCOME", _fmt_money(income, currency), "#059669", "#F0FDF4", "#BBF7D0"),
        ("TOTAL EXPENSES", _fmt_money(expense, currency), "#0F2942", "#F8FAFC", "#E2E8F0"),
        (
            "NET FLOW",
            _fmt_money(net, currency, show_sign=True),
            "#0D9488" if net >= 0 else "#DC2626",
            "#F0FDFA" if net >= 0 else "#FEF2F2",
            "#99F6E4" if net >= 0 else "#FECACA",
        ),
    ]
    for idx, (label, val, fg, bg, bdr) in enumerate(kpis):
        cx = MARGIN_X + idx * (card_w + gap)
        _rect(cmds, cx, cards_y, card_w, 54.0, fill=bg, stroke=bdr, line_w=0.8)
        _text(cmds, cx + 13, cards_y + 35, label, 7.2, "#64748B", bold=True)
        _text(cmds, cx + 13, cards_y + 14, val, 12.6, fg, bold=True)

    y = _draw_table_header(cmds, cards_y - 18.0)
    row_h = 21.0
    bottom_limit = 54.0

    for idx, t in enumerate(transactions):
        if y - row_h < bottom_limit:
            pages.append(cmds)
            cmds = []
            _text(cmds, MARGIN_X, PAGE_H - 36.0, "NEMO AI  |  Transaction Statement (cont.)", 9.0, "#64748B", bold=True)
            _text(cmds, PAGE_W - MARGIN_X, PAGE_H - 36.0, period_label, 9.0, "#64748B", align="right")
            y = _draw_table_header(cmds, PAGE_H - 50.0)

        if idx % 2 == 1:
            _rect(cmds, MARGIN_X, y - row_h, CONTENT_W, row_h, fill="#F8FAFC")
        cmds.append(
            f"0.5 w {_rgb('#E2E8F0')} RG {MARGIN_X:.2f} {y - row_h:.2f} m {PAGE_W - MARGIN_X:.2f} {y - row_h:.2f} l S"
        )

        is_income = t.get("type") == "income"
        amt_val = float(t.get("amount") or 0.0)
        amt_str = _fmt_money(amt_val if is_income else -amt_val, currency, show_sign=True)
        y_txt = y - 13.8

        _text(cmds, COL_DATE, y_txt, _truncate(t.get("txn_date", "")[:10], 10), 8.4, "#475569")
        _text(cmds, COL_DESC, y_txt, _truncate(t.get("description") or t.get("category") or "-", 32), 8.6, "#0F2942")
        _text(cmds, COL_CAT, y_txt, _truncate(t.get("category") or "Other", 16), 8.2, "#475569")
        _text(cmds, COL_REC, y_txt, "Yes" if t.get("is_recurring") else "-", 8.2, "#0F766E" if t.get("is_recurring") else "#94A3B8")
        # Left-aligned amounts line up small & large figures cleanly on the same X origin
        _text(cmds, COL_AMT, y_txt, amt_str, 8.6, "#059669" if is_income else "#0F2942", bold=True)

        y -= row_h

    if not transactions:
        _text(cmds, PAGE_W / 2.0, y - 28, "No transactions recorded for this period.", 10.0, "#64748B", align="center")

    pages.append(cmds)

    total_pages = len(pages)
    for p_idx, p_cmds in enumerate(pages, start=1):
        p_cmds.append(
            f"0.5 w {_rgb('#CBD5E1')} RG {MARGIN_X:.2f} 42.00 m {PAGE_W - MARGIN_X:.2f} 42.00 l S"
        )
        _text(p_cmds, MARGIN_X, 28.0, "Generated by Nemo AI Personal Finance Companion", 7.8, "#94A3B8")
        _text(p_cmds, PAGE_W - MARGIN_X, 28.0, f"Page {p_idx} of {total_pages}", 7.8, "#64748B", bold=True, align="right")

    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    f1_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    f2_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    pages_placeholder_id = add_obj(b"")
    page_ids: list[int] = []

    for p_cmds in pages:
        stream_data = "\n".join(p_cmds).encode("latin-1", errors="replace")
        content_id = add_obj(
            f"<< /Length {len(stream_data)} >>\nstream\n".encode("ascii")
            + stream_data
            + b"\nendstream"
        )
        page_body = (
            f"<< /Type /Page /Parent {pages_placeholder_id} 0 R "
            f"/MediaBox [0 0 {PAGE_W:.0f} {PAGE_H:.0f}] "
            f"/Resources << /Font << /F1 {f1_id} 0 R /F2 {f2_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")
        page_ids.append(add_obj(page_body))

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[pages_placeholder_id - 1] = (
        f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>"
    ).encode("ascii")

    catalog_id = add_obj(f"<< /Type /Catalog /Pages {pages_placeholder_id} 0 R >>".encode("ascii"))

    buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for idx, body in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf.extend(f"{idx} 0 obj\n".encode("ascii"))
        buf.extend(body)
        buf.extend(b"\nendobj\n")

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))

    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(buf)


# =============================================================================
# Detailed Executive Dashboard Report PDF (Visuals, Breakdowns & Recommendations)
# =============================================================================

def _line(
    cmds: list[str], x1: float, y1: float, x2: float, y2: float, color: str = "#E2E8F0", line_w: float = 0.6
) -> None:
    cmds.append(f"q {line_w:.2f} w {_rgb(color)} RG {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S Q")


def _circle_ring(
    cmds: list[str], cx: float, cy: float, r: float, color: str, line_w: float = 8.0, steps: int = 64
) -> None:
    pts = []
    for i in range(steps + 1):
        ang = (2.0 * math.pi * i) / steps
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    seg = [f"{pts[0][0]:.2f} {pts[0][1]:.2f} m"] + [f"{px:.2f} {py:.2f} l" for px, py in pts[1:]]
    cmds.append(f"q {line_w:.2f} w 1 J {_rgb(color)} RG {' '.join(seg)} S Q")


def _arc_stroke(
    cmds: list[str],
    cx: float,
    cy: float,
    r: float,
    start_deg: float,
    end_deg: float,
    color: str,
    line_w: float = 10.0,
    cap: int = 0,
) -> None:
    """Draw a circular arc clockwise from start_deg to end_deg (90 = 12 o'clock)."""
    span = abs(start_deg - end_deg)
    if span <= 0.2:
        return
    steps = max(6, int(span / 4.0))
    pts = []
    for i in range(steps + 1):
        deg = start_deg + (end_deg - start_deg) * (i / steps)
        rad = math.radians(deg)
        pts.append((cx + r * math.cos(rad), cy + r * math.sin(rad)))
    seg = [f"{pts[0][0]:.2f} {pts[0][1]:.2f} m"] + [f"{px:.2f} {py:.2f} l" for px, py in pts[1:]]
    cmds.append(f"q {line_w:.2f} w {cap} J {_rgb(color)} RG {' '.join(seg)} S Q")


def _progress_bar(
    cmds: list[str], x: float, y: float, w: float, h: float, pct: float, fill_color: str, track_color: str = "#E2E8F0"
) -> None:
    _rect(cmds, x, y, w, h, fill=track_color)
    clamped = max(0.0, min(100.0, float(pct or 0.0)))
    if clamped > 0:
        fill_w = max(2.0, w * (clamped / 100.0))
        _rect(cmds, x, y, fill_w, h, fill=fill_color)


def _fmt_compact_money(amount: float, currency: str) -> str:
    code = (currency or "INR").upper()
    sym = _CURRENCY_SYMBOLS.get(code, f"{code} ")
    val = abs(float(amount or 0.0))
    sign = "-" if amount < 0 else ""
    if code == "INR":
        if val >= 10_000_000:
            return f"{sign}{sym}{val / 10_000_000:.1f}Cr"
        if val >= 100_000:
            return f"{sign}{sym}{val / 100_000:.1f}L"
        if val >= 1_000:
            return f"{sign}{sym}{val / 1_000:.1f}k"
    else:
        if val >= 1_000_000:
            return f"{sign}{sym}{val / 1_000_000:.1f}M"
        if val >= 1_000:
            return f"{sign}{sym}{val / 1_000:.1f}k"
    return f"{sign}{sym}{val:,.0f}"


def _wrap_text(text: str, max_width_pt: float, font_size: float, bold: bool = False, max_lines: int = 4) -> list[str]:
    words = " ".join(str(text or "").split()).split(" ")
    if not words or words == [""]:
        return []
    lines: list[str] = []
    curr = words[0]
    for word in words[1:]:
        candidate = f"{curr} {word}"
        if _est_text_w(candidate, font_size, bold) <= max_width_pt:
            curr = candidate
        else:
            lines.append(curr)
            if len(lines) >= max_lines - 1:
                curr = word
            else:
                curr = word
        if len(lines) >= max_lines:
            break
    if len(lines) < max_lines:
        lines.append(curr)
    elif words:
        lines[-1] = _truncate(lines[-1] + "...", max(8, int(max_width_pt / (font_size * 0.52))))
    return lines


def compute_health_score_report(snapshot: dict) -> dict:
    """Mirror mobile HealthScoreCard scoring strictly for report consistency."""
    s = snapshot.get("summary") or {}
    income = max(float(s.get("total_income") or 0), 0.0)
    expenses = max(float(s.get("total_expenses") or 0), 0.0)
    savings = max(float(s.get("savings_amount") or 0), 0.0)
    emi = max(float(s.get("monthly_debt_repayment") or 0), 0.0)

    monthly_saved = income - expenses
    savings_rate = (monthly_saved / income) if income > 0 else 0.0
    if income <= 0:
        savings_score = 0
    elif savings_rate >= 0.30:
        savings_score = 30
    elif savings_rate >= 0.20:
        savings_score = 25
    elif savings_rate >= 0.10:
        savings_score = 18
    elif savings_rate > 0:
        savings_score = 10
    else:
        savings_score = 3

    all_budgets = []
    if snapshot.get("overall_budget"):
        all_budgets.append(snapshot["overall_budget"])
    all_budgets.extend(snapshot.get("category_budgets") or [])
    if all_budgets:
        pts = 0.0
        for b in all_budgets:
            st = b.get("status")
            pts += 1.0 if st == "healthy" else (0.6 if st == "warning" else 0.15)
        budget_score = round((pts / len(all_budgets)) * 25)
    else:
        budget_score = 14

    runway_months = (savings / expenses) if expenses > 0 else (6.0 if savings > 0 else 0.0)
    if runway_months >= 6:
        runway_score = 25
    elif runway_months >= 3:
        runway_score = 19
    elif runway_months >= 1.5:
        runway_score = 12
    elif runway_months > 0:
        runway_score = 6
    else:
        runway_score = 0

    debt_score = 20
    if income > 0 and emi > 0:
        dti = emi / income
        if dti <= 0.15:
            debt_score = 16
        elif dti <= 0.30:
            debt_score = 11
        elif dti <= 0.45:
            debt_score = 6
        else:
            debt_score = 2
    elif income == 0 and emi > 0:
        debt_score = 5

    total = max(0, min(100, savings_score + budget_score + runway_score + debt_score))
    if total >= 80:
        grade, tone = "Thriving", "#10B981"
    elif total >= 65:
        grade, tone = "Solid", "#0EA5A4"
    elif total >= 45:
        grade, tone = "Building", "#F59E0B"
    else:
        grade, tone = "Needs Care", "#EF4444"

    metrics = [
        {"label": "Savings Rate", "score": savings_score, "max": 30, "color": "#10B981"},
        {"label": "Budget Control", "score": budget_score, "max": 25, "color": "#0EA5A4"},
        {"label": "Emergency Runway", "score": runway_score, "max": 25, "color": "#6366F1"},
        {"label": "Debt Load", "score": debt_score, "max": 20, "color": "#F59E0B"},
    ]

    recommendations = []
    if savings_score < 25:
        recommendations.append({
            "priority": "HIGH" if savings_score <= 10 else "MEDIUM",
            "title": "Boost monthly savings rate toward 20%" if income > 0 else "Record monthly income to unlock score",
            "detail": (
                f"Currently saving {round(savings_rate * 100)}% of income. Trimming top discretionary categories frees cash each month."
                if income > 0
                else "Add your salary or income sources so Nemo can measure savings velocity and safe-to-spend limits."
            ),
            "upside": f"+{25 - savings_score} pts",
        })
    if not all_budgets:
        recommendations.append({
            "priority": "MEDIUM",
            "title": "Set monthly category budgets",
            "detail": "Create an overall monthly cap and limits for top spending categories to catch overspending early.",
            "upside": "+11 pts",
        })
    elif budget_score < 22:
        recommendations.append({
            "priority": "HIGH" if budget_score < 14 else "MEDIUM",
            "title": "Rebalance over-limit & warning budgets",
            "detail": "Review categories above 80% usage and shift unspent funds or trim variable expenses.",
            "upside": f"+{25 - budget_score} pts",
        })
    if runway_score < 19:
        recommendations.append({
            "priority": "MEDIUM",
            "title": "Build a 3-month emergency buffer",
            "detail": f"Your current runway covers roughly {runway_months:.1f} months of spending. Automate small recurring transfers.",
            "upside": f"+{19 - runway_score} pts",
        })
    if debt_score < 16:
        recommendations.append({
            "priority": "HIGH",
            "title": "Keep debt/EMI below 15% of income",
            "detail": "Prioritize paying down high-interest balances or refinancing heavy EMIs to free up cashflow.",
            "upside": f"+{16 - debt_score} pts",
        })

    return {
        "total": total,
        "grade": grade,
        "tone": tone,
        "runway_months": round(runway_months, 1),
        "savings_rate_pct": round(savings_rate * 100),
        "metrics": metrics,
        "recommendations": recommendations,
    }


def _section_heading(cmds: list[str], x: float, y: float, title: str, subtitle: str = "") -> float:
    _rect(cmds, x, y - 2.0, 3.5, 13.0, fill="#0EA5A4")
    _text(cmds, x + 9.0, y, title, 11.2, "#0F2942", bold=True)
    if subtitle:
        _text(cmds, PAGE_W - MARGIN_X, y + 0.5, subtitle, 7.6, "#64748B", align="right")
    return y - 16.0


def _draw_report_continuation_header(cmds: list[str], period_label: str, section_label: str) -> float:
    _rect(cmds, MARGIN_X, PAGE_H - 42.0, CONTENT_W, 22.0, fill="#F1F5F9")
    _rect(cmds, MARGIN_X, PAGE_H - 42.0, 4.0, 22.0, fill="#0EA5A4")
    _text(cmds, MARGIN_X + 12.0, PAGE_H - 34.5, f"NEMO AI  |  {section_label}", 8.2, "#0F2942", bold=True)
    _text(cmds, PAGE_W - MARGIN_X - 10.0, PAGE_H - 34.5, period_label, 8.0, "#64748B", align="right")
    return PAGE_H - 58.0


def _finalize_pdf_pages(pages: list[list[str]]) -> bytes:
    total_pages = len(pages)
    for p_idx, p_cmds in enumerate(pages, start=1):
        _line(p_cmds, MARGIN_X, 40.0, PAGE_W - MARGIN_X, 40.0, "#CBD5E1", 0.5)
        _text(p_cmds, MARGIN_X, 26.5, "Generated by Nemo AI Personal Finance Companion  |  Confidential Report", 7.4, "#94A3B8")
        _text(p_cmds, PAGE_W - MARGIN_X, 26.5, f"Page {p_idx} of {total_pages}", 7.6, "#475569", bold=True, align="right")

    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    f1_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    f2_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    pages_placeholder_id = add_obj(b"")
    page_ids: list[int] = []

    for p_cmds in pages:
        stream_data = "\n".join(p_cmds).encode("latin-1", errors="replace")
        content_id = add_obj(
            f"<< /Length {len(stream_data)} >>\nstream\n".encode("ascii")
            + stream_data
            + b"\nendstream"
        )
        page_body = (
            f"<< /Type /Page /Parent {pages_placeholder_id} 0 R "
            f"/MediaBox [0 0 {PAGE_W:.0f} {PAGE_H:.0f}] "
            f"/Resources << /Font << /F1 {f1_id} 0 R /F2 {f2_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")
        page_ids.append(add_obj(page_body))

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[pages_placeholder_id - 1] = (
        f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>"
    ).encode("ascii")
    catalog_id = add_obj(f"<< /Type /Catalog /Pages {pages_placeholder_id} 0 R >>".encode("ascii"))

    buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for idx, body in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf.extend(f"{idx} 0 obj\n".encode("ascii"))
        buf.extend(body)
        buf.extend(b"\nendobj\n")

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(buf)


def generate_dashboard_report_pdf(
    *,
    snapshot: dict,
    trends: dict | None,
    transactions: list[dict],
    period_label: str,
    include_visuals: bool = True,
    include_budgets_goals: bool = True,
    include_recommendations: bool = True,
    include_transactions: bool = True,
) -> bytes:
    """Generate a rich, multi-page A4 executive PDF report with vector charts, breakdowns & recommendations."""
    s = snapshot.get("summary") or {}
    currency = (snapshot.get("currency") or "INR").upper()
    user_name = snapshot.get("user_name") or "Nemo User"
    exported_on = date.today().isoformat()
    health = compute_health_score_report(snapshot)

    total_income = float(s.get("total_income") or 0.0)
    total_expenses = float(s.get("total_expenses") or 0.0)
    balance = float(s.get("available_balance") or 0.0)
    savings_amount = float(s.get("savings_amount") or 0.0)
    income_basis = s.get("income_basis") or "estimated"
    expense_basis = s.get("expense_basis") or "estimated"
    balance_basis = (s.get("balance_basis") or "calculated").upper()
    prov_label = "LIVE" if balance_basis == "ACTUAL" else ("MIXED" if (income_basis == "actual" or expense_basis == "actual") else "ESTIMATED")

    expense_breakdown = snapshot.get("expense_breakdown") or []
    recurring_txns = snapshot.get("recurring_transactions") or []
    overall_budget = snapshot.get("overall_budget")
    category_budgets = snapshot.get("category_budgets") or []
    goals = snapshot.get("savings_goals") or []
    insights = snapshot.get("insights") or []
    trend_months = (trends or {}).get("months") or []
    expense_delta_pct = (trends or {}).get("expense_delta_pct")
    days_left = (trends or {}).get("days_left_in_month")

    pages: list[list[str]] = []

    # =========================================================================
    # PAGE 1: EXECUTIVE SUMMARY, HEALTH SCORE, PAYCHECK SPLIT & DONUT BREAKDOWN
    # =========================================================================
    p1: list[str] = []
    hdr_h = 84.0
    hdr_y = PAGE_H - 34.0 - hdr_h
    _rect(p1, MARGIN_X, hdr_y, CONTENT_W, hdr_h, fill="#0F2942")
    _rect(p1, MARGIN_X, hdr_y, 7.0, hdr_h, fill="#0EA5A4")
    _text(p1, MARGIN_X + 20, hdr_y + 58, "NEMO AI  |  EXECUTIVE FINANCIAL REPORT", 8.2, "#5EEAD4", bold=True)
    _text(p1, MARGIN_X + 20, hdr_y + 30, period_label, 21.0, "#FFFFFF", bold=True)
    _text(p1, MARGIN_X + 20, hdr_y + 13, _truncate(f"Prepared for {user_name}  |  Currency: {currency}", 54), 8.6, "#CBD5E1")

    # Provenance badge in top-right of banner
    badge_bg = "#065F46" if prov_label == "LIVE" else ("#1E40AF" if prov_label == "MIXED" else "#92400E")
    badge_w = 68.0
    _rect(p1, PAGE_W - MARGIN_X - 18 - badge_w, hdr_y + 50, badge_w, 16.0, fill=badge_bg)
    _text(p1, PAGE_W - MARGIN_X - 18 - badge_w / 2.0, hdr_y + 55.2, prov_label, 7.0, "#FFFFFF", bold=True, align="center")
    _text(p1, PAGE_W - MARGIN_X - 18, hdr_y + 32, f"Exported {exported_on}", 8.2, "#CBD5E1", align="right")
    _text(p1, PAGE_W - MARGIN_X - 18, hdr_y + 16, f"{len(transactions)} transaction{'s' if len(transactions) != 1 else ''}", 8.0, "#94A3B8", align="right")

    # 4 KPI Cards Row
    kpi_y = hdr_y - 16.0 - 60.0
    gap = 8.0
    kpi_w = (CONTENT_W - gap * 3) / 4.0
    savings_rate_str = f"{health['savings_rate_pct']}%" if total_income > 0 else "—"
    mom_note = (
        f"{'↓' if expense_delta_pct <= 0 else '↑'} {abs(round(expense_delta_pct))}% vs last mo"
        if expense_delta_pct is not None
        else f"{expense_basis.title()} basis"
    )
    kpis = [
        (
            "AVAILABLE BALANCE",
            _fmt_money(balance, currency),
            "Inflow minus spend",
            "#0D9488" if balance >= 0 else "#DC2626",
            "#F0FDFA" if balance >= 0 else "#FEF2F2",
            "#99F6E4" if balance >= 0 else "#FECACA",
        ),
        ("TOTAL INCOME", _fmt_money(total_income, currency), f"{income_basis.title()} basis", "#059669", "#F0FDF4", "#BBF7D0"),
        ("TOTAL EXPENSES", _fmt_money(total_expenses, currency), mom_note.replace("↓", "-").replace("↑", "+"), "#0F2942", "#F8FAFC", "#CBD5E1"),
        ("SAVINGS RATE", savings_rate_str, f"Saved  {_fmt_compact_money(savings_amount, currency)}", "#4F46E5", "#EEF2FF", "#C7D2FE"),
    ]
    for idx, (lbl, val, sub, fg, bg, bdr) in enumerate(kpis):
        cx = MARGIN_X + idx * (kpi_w + gap)
        _rect(p1, cx, kpi_y, kpi_w, 60.0, fill=bg, stroke=bdr, line_w=0.8)
        _text(p1, cx + 10, kpi_y + 44, lbl, 6.4, "#64748B", bold=True)
        val_size = 11.4 if len(val) <= 12 else (9.8 if len(val) <= 15 else 8.8)
        _text(p1, cx + 10, kpi_y + 24, val, val_size, fg, bold=True)
        _text(p1, cx + 10, kpi_y + 9, _truncate(sub, 22), 6.8, "#64748B")

    y = kpi_y - 20.0

    # Paycheck Split & Safe-to-Spend Bar
    y = _section_heading(
        p1,
        MARGIN_X,
        y,
        "Paycheck Allocation & Pace",
        f"Safe daily: {_fmt_money(max(0.0, (min(balance, overall_budget['remaining']) if overall_budget else balance) / max(days_left or 1, 1)), currency)}"
        if (days_left and total_income > 0 and period_label.endswith(str(date.today().year)))
        else "",
    )
    box_h = 62.0
    _rect(p1, MARGIN_X, y - box_h, CONTENT_W, box_h, fill="#F8FAFC", stroke="#E2E8F0", line_w=0.7)
    rec_total = sum(float(t.get("amount") or 0) for t in recurring_txns)
    fixed_raw = rec_total + (float(s.get("monthly_debt_repayment") or 0) if expense_basis == "estimated" else 0.0)
    fixed_amt = min(max(fixed_raw, 0.0), max(total_expenses, 0.0))
    var_amt = max(total_expenses - fixed_amt, 0.0)
    rem_amt = max(balance, 0.0)
    denom = max(total_income, total_expenses, 1.0)
    fixed_pct = (fixed_amt / denom) * 100.0
    var_pct = (var_amt / denom) * 100.0
    rem_pct = max(0.0, 100.0 - fixed_pct - var_pct) if balance > 0 else 0.0

    bar_x = MARGIN_X + 14.0
    bar_w = CONTENT_W - 28.0
    bar_y = y - 28.0
    _rect(p1, bar_x, bar_y, bar_w, 12.0, fill="#E2E8F0")
    cur_x = bar_x
    if fixed_pct > 0:
        sw = min(bar_w, bar_w * (fixed_pct / 100.0))
        _rect(p1, cur_x, bar_y, sw, 12.0, fill="#6366F1")
        cur_x += sw
    if var_pct > 0:
        sw = min(bar_x + bar_w - cur_x, bar_w * (var_pct / 100.0))
        if sw > 0:
            _rect(p1, cur_x, bar_y, sw, 12.0, fill="#F06449")
            cur_x += sw
    if rem_pct > 0:
        sw = min(bar_x + bar_w - cur_x, bar_w * (rem_pct / 100.0))
        if sw > 0:
            _rect(p1, cur_x, bar_y, sw, 12.0, fill="#14B8A6")

    # Pace marker for current month
    today = date.today()
    month_elapsed_pct = (today.day / max(calendar.monthrange(today.year, today.month)[1], 1)) * 100.0
    spend_ratio = round((total_expenses / total_income) * 100) if total_income > 0 else 0
    _text(p1, bar_x, y - 13.0, f"Spending ratio: {spend_ratio}% of income", 7.8, "#475569", bold=True)
    _text(p1, bar_x + bar_w, y - 13.0, f"Month progress ~{round(month_elapsed_pct)}%", 7.4, "#64748B", align="right")

    # 3-item legend row
    leg_y = y - 47.0
    leg_items = [
        ("#6366F1", f"Fixed & Recurring:  {_fmt_money(fixed_amt, currency)} ({round(fixed_pct)}%)"),
        ("#F06449", f"Variable Spend:  {_fmt_money(var_amt, currency)} ({round(var_pct)}%)"),
        ("#14B8A6", f"Remaining:  {_fmt_money(rem_amt, currency)} ({round(rem_pct)}%)"),
    ]
    for idx, (dot_c, lbl) in enumerate(leg_items):
        lx = bar_x + idx * (bar_w / 3.0)
        _rect(p1, lx, leg_y + 1.0, 7.0, 7.0, fill=dot_c)
        _text(p1, lx + 11.0, leg_y, lbl, 7.5, "#334155", bold=False)

    y -= box_h + 22.0

    # Financial Health Score Card (Ring Gauge + 4 Breakdown Bars)
    y = _section_heading(
        p1,
        MARGIN_X,
        y,
        "Financial Health Score",
        f"Runway: {health['runway_months']:.1f} mo  |  Grade: {health['grade']}",
    )
    h_box = 114.0
    _rect(p1, MARGIN_X, y - h_box, CONTENT_W, h_box, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)

    if include_visuals:
        cx, cy = MARGIN_X + 68.0, y - h_box / 2.0
        _circle_ring(p1, cx, cy, 35.0, "#E2E8F0", line_w=8.5)
        score_sweep = (health["total"] / 100.0) * 360.0
        _arc_stroke(p1, cx, cy, 35.0, 90.0, 90.0 - score_sweep, health["tone"], line_w=8.5, cap=1)
        _text(p1, cx, cy + 2.0, str(health["total"]), 19.0, "#0F2942", bold=True, align="center")
        _text(p1, cx, cy - 11.0, "out of 100", 6.6, "#64748B", align="center")
        _text(p1, cx, cy - 23.0, health["grade"].upper(), 6.8, health["tone"], bold=True, align="center")
        metrics_x = MARGIN_X + 136.0
        metrics_w = CONTENT_W - 156.0
    else:
        _text(p1, MARGIN_X + 18, y - 48, f"Score: {health['total']}/100", 16.0, "#0F2942", bold=True)
        _text(p1, MARGIN_X + 18, y - 66, health["grade"], 10.0, health["tone"], bold=True)
        metrics_x = MARGIN_X + 150.0
        metrics_w = CONTENT_W - 170.0

    row_start_y = y - 22.0
    for idx, m in enumerate(health["metrics"]):
        my = row_start_y - idx * 23.0
        _text(p1, metrics_x, my, m["label"], 8.2, "#0F2942", bold=True)
        _text(p1, metrics_x + metrics_w, my, f"{m['score']} / {m['max']}", 8.0, "#475569", bold=True, align="right")
        _progress_bar(p1, metrics_x, my - 9.0, metrics_w, 5.5, (m["score"] / m["max"]) * 100.0, m["color"])

    y -= h_box + 22.0

    # Expense Category Breakdown (Donut Chart + Ranked Table)
    y = _section_heading(
        p1,
        MARGIN_X,
        y,
        "Expense Category Breakdown",
        f"{len(expense_breakdown)} categories  |  {expense_basis.title()} spending",
    )
    chart_h = 228.0
    _rect(p1, MARGIN_X, y - chart_h, CONTENT_W, chart_h, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)

    if expense_breakdown:
        if include_visuals:
            dcx = MARGIN_X + 106.0
            dcy = y - chart_h / 2.0 + 4.0
            dr = 64.0
            _circle_ring(p1, dcx, dcy, dr, "#F1F5F9", line_w=24.0)
            curr_deg = 90.0
            total_b = sum(float(sl.get("amount") or 0) for sl in expense_breakdown) or 1.0
            for sl in expense_breakdown:
                amt = float(sl.get("amount") or 0)
                if amt <= 0:
                    continue
                sweep = (amt / total_b) * 360.0
                # Small visual gap between slices for polish
                gap_deg = 1.2 if sweep > 5 and len(expense_breakdown) > 1 else 0.0
                _arc_stroke(
                    p1,
                    dcx,
                    dcy,
                    dr,
                    curr_deg - gap_deg / 2.0,
                    curr_deg - sweep + gap_deg / 2.0,
                    sl.get("color") or "#0EA5A4",
                    line_w=24.0,
                    cap=0,
                )
                curr_deg -= sweep
            _text(p1, dcx, dcy + 6.0, "TOTAL SPEND", 6.2, "#64748B", bold=True, align="center")
            _text(p1, dcx, dcy - 8.0, _fmt_compact_money(total_expenses, currency), 11.8, "#0F2942", bold=True, align="center")
            tbl_x = MARGIN_X + 212.0
            tbl_w = CONTENT_W - 226.0
        else:
            tbl_x = MARGIN_X + 16.0
            tbl_w = CONTENT_W - 32.0

        # Table header
        ty = y - 20.0
        _text(p1, tbl_x, ty, "CATEGORY", 7.0, "#64748B", bold=True)
        _text(p1, tbl_x + tbl_w - 68.0, ty, "SHARE", 7.0, "#64748B", bold=True, align="right")
        _text(p1, tbl_x + tbl_w, ty, "AMOUNT", 7.0, "#64748B", bold=True, align="right")
        _line(p1, tbl_x, ty - 5.0, tbl_x + tbl_w, ty - 5.0, "#E2E8F0", 0.6)

        max_rows = 9
        for idx, sl in enumerate(expense_breakdown[:max_rows]):
            ry = ty - 20.0 - idx * 20.5
            if ry < y - chart_h + 14.0:
                break
            _rect(p1, tbl_x, ry + 1.0, 8.0, 8.0, fill=sl.get("color") or "#0EA5A4")
            _text(p1, tbl_x + 13.0, ry + 1.0, _truncate(sl.get("category") or "Other", 20), 8.2, "#0F2942", bold=True)
            _text(p1, tbl_x + tbl_w - 68.0, ry + 1.0, f"{sl.get('percentage', 0):.1f}%", 7.8, "#64748B", align="right")
            _text(p1, tbl_x + tbl_w, ry + 1.0, _fmt_money(float(sl.get("amount") or 0), currency), 8.2, "#0F2942", bold=True, align="right")
            _line(p1, tbl_x, ry - 4.0, tbl_x + tbl_w, ry - 4.0, "#F1F5F9", 0.4)
        if len(expense_breakdown) > max_rows:
            _text(
                p1,
                tbl_x,
                y - chart_h + 10.0,
                f"+ {len(expense_breakdown) - max_rows} more categories included in ledger",
                6.8,
                "#64748B",
            )
    else:
        _text(p1, PAGE_W / 2.0, y - chart_h / 2.0, "No expense breakdown recorded for this period.", 9.5, "#64748B", align="center")

    pages.append(p1)

    # =========================================================================
    # PAGE 2: 6-MONTH TRENDS, BUDGETS, GOALS, RECURRING & RECOMMENDATIONS
    # =========================================================================
    has_p2_content = (
        (include_visuals and len(trend_months) >= 2)
        or (include_budgets_goals and (overall_budget or category_budgets or goals or recurring_txns))
        or (include_recommendations and (insights or health["recommendations"]))
    )
    if has_p2_content:
        p2: list[str] = []
        y = _draw_report_continuation_header(p2, period_label, "Trends, Plan & Recommendations")

        # Helper to safely spill onto an extra page if vertical space runs tight
        def ensure_space(needed_h: float, section_title: str) -> None:
            nonlocal p2, y
            if y - needed_h < 56.0:
                pages.append(p2)
                p2 = []
                y = _draw_report_continuation_header(p2, period_label, section_title)

        # 6-Month Cashflow Grouped Bar Chart
        if include_visuals and len(trend_months) >= 2:
            y = _section_heading(
                p2,
                MARGIN_X,
                y,
                "6-Month Cashflow Trend",
                "Income vs Expenses (grouped bars)",
            )
            tc_h = 176.0
            _rect(p2, MARGIN_X, y - tc_h, CONTENT_W, tc_h, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)

            # Legend top-right
            lx = PAGE_W - MARGIN_X - 134.0
            _rect(p2, lx, y - 18.0, 8.0, 8.0, fill="#10B981")
            _text(p2, lx + 12.0, y - 17.5, "Income", 7.4, "#475569", bold=True)
            _rect(p2, lx + 56.0, y - 18.0, 8.0, 8.0, fill="#F06449")
            _text(p2, lx + 68.0, y - 17.5, "Expenses", 7.4, "#475569", bold=True)

            plot_left = MARGIN_X + 54.0
            plot_right = PAGE_W - MARGIN_X - 18.0
            plot_top = y - 34.0
            plot_bottom = y - 130.0
            plot_w = plot_right - plot_left
            plot_h = plot_top - plot_bottom

            max_val = max(
                [max(float(m.get("income") or 0), float(m.get("expenses") or 0)) for m in trend_months] + [1.0]
            ) * 1.15

            # Horizontal gridlines (4 levels)
            for step in range(4):
                frac = step / 3.0
                gy = plot_bottom + frac * plot_h
                _line(p2, plot_left, gy, plot_right, gy, "#CBD5E1" if step == 0 else "#E2E8F0", 0.5)
                _text(p2, plot_left - 6.0, gy - 2.5, _fmt_compact_money(max_val * frac, currency), 6.5, "#64748B", align="right")

            group_w = plot_w / len(trend_months)
            bar_w = min(18.0, group_w * 0.28)
            for i, m in enumerate(trend_months):
                inc = max(float(m.get("income") or 0), 0.0)
                exp = max(float(m.get("expenses") or 0), 0.0)
                sav = float(m.get("savings") or (inc - exp))
                gx = plot_left + i * group_w + group_w / 2.0
                inc_h = (inc / max_val) * plot_h
                exp_h = (exp / max_val) * plot_h
                if inc_h > 0:
                    _rect(p2, gx - bar_w - 2.0, plot_bottom, bar_w, inc_h, fill="#10B981")
                if exp_h > 0:
                    _rect(p2, gx + 2.0, plot_bottom, bar_w, exp_h, fill="#F06449")
                _text(p2, gx, plot_bottom - 12.0, str(m.get("label") or ""), 7.5, "#0F2942", bold=True, align="center")
                _text(
                    p2,
                    gx,
                    plot_bottom - 23.0,
                    _fmt_compact_money(sav, currency),
                    6.4,
                    "#059669" if sav >= 0 else "#DC2626",
                    align="center",
                )
            _text(p2, plot_left - 6.0, plot_bottom - 23.0, "Net:", 6.4, "#64748B", bold=True, align="right")
            y -= tc_h + 20.0

        # Budgets & Savings Goals Side-by-Side (or stacked cleanly if many)
        if include_budgets_goals:
            budgets_all = ([overall_budget] if overall_budget else []) + category_budgets[:6]
            if budgets_all:
                needed = 32.0 + len(budgets_all) * 24.0
                ensure_space(needed, "Budgets & Pacing")
                y = _section_heading(p2, MARGIN_X, y, "Monthly Budgets & Pacing", f"{len(budgets_all)} active budget{'s' if len(budgets_all) != 1 else ''}")
                _rect(p2, MARGIN_X, y - (14.0 + len(budgets_all) * 24.0), CONTENT_W, 14.0 + len(budgets_all) * 24.0, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)
                by = y - 14.0
                for b in budgets_all:
                    b_cat = "Overall Monthly Budget" if b.get("category") == "overall" else str(b.get("category") or "Category")
                    pct = float(b.get("percent_used") or 0)
                    st = b.get("status") or "healthy"
                    b_col = "#DC2626" if st == "exceeded" else ("#F59E0B" if st == "warning" else "#0EA5A4")
                    _text(p2, MARGIN_X + 12.0, by, _truncate(b_cat, 26), 8.2, "#0F2942", bold=True)
                    _text(
                        p2,
                        PAGE_W - MARGIN_X - 12.0,
                        by,
                        f"{_fmt_money(float(b.get('spent') or 0), currency)} / {_fmt_money(float(b.get('monthly_limit') or 0), currency)} ({round(pct)}%)",
                        7.6,
                        b_col,
                        bold=True,
                        align="right",
                    )
                    _progress_bar(p2, MARGIN_X + 12.0, by - 9.0, CONTENT_W - 24.0, 5.2, pct, b_col)
                    by -= 24.0
                y -= (14.0 + len(budgets_all) * 24.0) + 18.0

            if goals:
                shown_goals = goals[:5]
                g_h = 14.0 + len(shown_goals) * 28.0
                ensure_space(g_h + 24.0, "Savings Goals")
                y = _section_heading(p2, MARGIN_X, y, "Savings Goals", f"{len(goals)} active goal{'s' if len(goals) != 1 else ''}")
                _rect(p2, MARGIN_X, y - g_h, CONTENT_W, g_h, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)
                gy = y - 15.0
                for g in shown_goals:
                    gpct = float(g.get("progress_pct") or 0)
                    tdate = f"  |  Target: {g['target_date']}" if g.get("target_date") else ""
                    _text(p2, MARGIN_X + 12.0, gy, _truncate(str(g.get("name") or "Goal") + tdate, 38), 8.2, "#0F2942", bold=True)
                    _text(
                        p2,
                        PAGE_W - MARGIN_X - 12.0,
                        gy,
                        f"{_fmt_money(float(g.get('current_amount') or 0), currency)} / {_fmt_money(float(g.get('target_amount') or 0), currency)} ({round(gpct)}%)",
                        7.6,
                        "#059669",
                        bold=True,
                        align="right",
                    )
                    _progress_bar(p2, MARGIN_X + 12.0, gy - 9.0, CONTENT_W - 24.0, 5.5, gpct, "#10B981")
                    gy -= 28.0
                y -= g_h + 18.0

            if recurring_txns:
                shown_rec = recurring_txns[:6]
                r_total = sum(float(t.get("amount") or 0) for t in recurring_txns)
                r_h = 14.0 + len(shown_rec) * 18.0
                ensure_space(r_h + 24.0, "Recurring Bills")
                y = _section_heading(
                    p2,
                    MARGIN_X,
                    y,
                    "Recurring Bills & Subscriptions",
                    f"{len(recurring_txns)} items  |  {_fmt_money(r_total, currency)}/mo",
                )
                _rect(p2, MARGIN_X, y - r_h, CONTENT_W, r_h, fill="#FFFFFF", stroke="#E2E8F0", line_w=0.8)
                ry = y - 16.0
                for idx, item in enumerate(shown_rec):
                    if idx % 2 == 1:
                        _rect(p2, MARGIN_X + 1, ry - 4.0, CONTENT_W - 2, 18.0, fill="#F8FAFC")
                    _text(p2, MARGIN_X + 12.0, ry, _truncate(item.get("description") or item.get("category") or "-", 36), 8.0, "#0F2942", bold=True)
                    _text(p2, MARGIN_X + 260.0, ry, _truncate(item.get("category") or "Other", 18), 7.6, "#64748B")
                    _text(p2, PAGE_W - MARGIN_X - 12.0, ry, _fmt_money(float(item.get("amount") or 0), currency), 8.0, "#0F2942", bold=True, align="right")
                    ry -= 18.0
                y -= r_h + 18.0

            # Debt Snapshot Box (only when present)
            existing_debt = float(s.get("existing_debt") or 0)
            monthly_emi = float(s.get("monthly_debt_repayment") or 0)
            if existing_debt > 0 or monthly_emi > 0:
                ensure_space(56.0, "Debt & Commitments")
                _rect(p2, MARGIN_X, y - 34.0, CONTENT_W, 34.0, fill="#F8FAFC", stroke="#CBD5E1", line_w=0.7)
                _text(p2, MARGIN_X + 14.0, y - 20.5, "Debt & Monthly Commitments", 8.5, "#0F2942", bold=True)
                _text(
                    p2,
                    PAGE_W - MARGIN_X - 14.0,
                    y - 20.5,
                    f"Total Debt: {_fmt_money(existing_debt, currency)}   |   Monthly EMI: {_fmt_money(monthly_emi, currency)}",
                    8.2,
                    "#475569",
                    bold=True,
                    align="right",
                )
                y -= 50.0

        # Smart Insights & Actionable Recommendations
        if include_recommendations:
            rec_cards: list[tuple[str, str, str, str, str]] = []  # (badge, title, body, bg, accent)
            for ins in insights:
                itype = ins.get("type") or "info"
                if itype == "warning":
                    rec_cards.append(("ALERT", ins.get("title") or "", ins.get("body") or "", "#FFFBEB", "#D97706"))
                elif itype == "positive":
                    rec_cards.append(("STRENGTH", ins.get("title") or "", ins.get("body") or "", "#F0FDF4", "#059669"))
                else:
                    rec_cards.append(("INSIGHT", ins.get("title") or "", ins.get("body") or "", "#F0FDFA", "#0D9488"))

            for rec in health["recommendations"]:
                rec_cards.append((
                    f"BOOST {rec['upside']}",
                    rec["title"],
                    rec["detail"],
                    "#EEF2FF",
                    "#4F46E5",
                ))

            if rec_cards:
                ensure_space(80.0, "Insights & Recommendations")
                y = _section_heading(p2, MARGIN_X, y, "Smart Insights & Recommendations", f"{len(rec_cards)} tailored action items")
                for badge, title, body, bg, accent in rec_cards[:7]:
                    body_lines = _wrap_text(body, CONTENT_W - 28.0, 7.8, max_lines=3)
                    card_h = 26.0 + max(1, len(body_lines)) * 10.5
                    ensure_space(card_h + 10.0, "Insights & Recommendations")
                    _rect(p2, MARGIN_X, y - card_h, CONTENT_W, card_h, fill=bg, stroke="#E2E8F0", line_w=0.6)
                    _rect(p2, MARGIN_X, y - card_h, 4.0, card_h, fill=accent)
                    _text(p2, MARGIN_X + 12.0, y - 13.0, title, 8.6, "#0F2942", bold=True)
                    _text(p2, PAGE_W - MARGIN_X - 10.0, y - 12.5, badge, 6.4, accent, bold=True, align="right")
                    for li, line_txt in enumerate(body_lines):
                        _text(p2, MARGIN_X + 12.0, y - 25.0 - li * 10.5, line_txt, 7.8, "#475569")
                    y -= card_h + 8.0

        pages.append(p2)

    # =========================================================================
    # PAGE 3+: ITEMIZED TRANSACTION LEDGER
    # =========================================================================
    if include_transactions:
        p3: list[str] = []
        y = _draw_report_continuation_header(p3, period_label, f"Transaction Ledger ({len(transactions)} records)")
        y = _draw_table_header(p3, y)
        row_h = 20.0
        bottom_limit = 54.0

        if transactions:
            for idx, t in enumerate(transactions):
                if y - row_h < bottom_limit:
                    pages.append(p3)
                    p3 = []
                    y = _draw_report_continuation_header(p3, period_label, "Transaction Ledger (cont.)")
                    y = _draw_table_header(p3, y)

                if idx % 2 == 1:
                    _rect(p3, MARGIN_X, y - row_h, CONTENT_W, row_h, fill="#F8FAFC")
                _line(p3, MARGIN_X, y - row_h, PAGE_W - MARGIN_X, y - row_h, "#E2E8F0", 0.45)

                is_income = t.get("type") == "income"
                amt_val = float(t.get("amount") or 0.0)
                amt_str = _fmt_money(amt_val if is_income else -amt_val, currency, show_sign=True)
                y_txt = y - 13.2

                _text(p3, COL_DATE, y_txt, _truncate(str(t.get("txn_date", ""))[:10], 10), 8.2, "#475569")
                _text(p3, COL_DESC, y_txt, _truncate(t.get("description") or t.get("category") or "-", 32), 8.4, "#0F2942")
                _text(p3, COL_CAT, y_txt, _truncate(t.get("category") or "Other", 16), 8.0, "#475569")
                _text(p3, COL_REC, y_txt, "Yes" if t.get("is_recurring") else "-", 8.0, "#0F766E" if t.get("is_recurring") else "#94A3B8")
                _text(p3, COL_AMT, y_txt, amt_str, 8.4, "#059669" if is_income else "#0F2942", bold=True)
                y -= row_h
        else:
            _text(p3, PAGE_W / 2.0, y - 28.0, "No transactions recorded for this period.", 9.5, "#64748B", align="center")

        pages.append(p3)

    return _finalize_pdf_pages(pages)
