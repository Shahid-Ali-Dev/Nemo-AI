# backend/app/api/finance.py
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from app.core.security import get_current_user_id
from app.db.database import get_pool
from app.services.finance_service import compute_financial_snapshot, compute_monthly_trends

router = APIRouter(prefix="/api/finance", tags=["finance"])


class TransactionIn(BaseModel):
    type: str = Field(pattern="^(income|expense)$")
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=60)
    description: str = ""
    txn_date: str | None = None
    frequency: str = "one_time"
    is_recurring: bool = False


class BudgetUpsertIn(BaseModel):
    category: str = Field(min_length=1, max_length=60)  # 'overall' or category name
    monthly_limit: float = Field(ge=0)
    month_key: str | None = None


class GoalIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target_amount: float = Field(gt=0)
    current_amount: float = Field(default=0, ge=0)
    target_date: str | None = None
    icon: str = "target"


class GoalUpdateIn(BaseModel):
    name: str | None = None
    target_amount: float | None = Field(default=None, gt=0)
    current_amount: float | None = Field(default=None, ge=0)
    add_amount: float | None = None  # Quick "+ Add ₹1,000" contribution
    target_date: str | None = None


def _parse_date(val: str | None) -> date:
    if not val:
        return date.today()
    try:
        return date.fromisoformat(val[:10])
    except ValueError:
        return date.today()


def _serialize_txn(r) -> dict:
    return {
        "id": str(r["id"]),
        "type": r["type"],
        "amount": float(r["amount"]),
        "category": r["category"],
        "description": r["description"],
        "txn_date": r["txn_date"].isoformat(),
        "frequency": r["frequency"] or "one_time",
        "source": r["source"],
        "is_actual": bool(r["is_actual"]),
        "is_recurring": bool(r["is_recurring"]),
    }


@router.get("/dashboard")
async def get_dashboard(
    month: str | None = Query(default=None),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        return await compute_financial_snapshot(conn, user_id, month)


@router.get("/trends")
async def get_trends(
    months: int = Query(default=6, ge=2, le=12),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        return await compute_monthly_trends(conn, user_id, months)


# --- TRANSACTIONS (INCOME & EXPENSES) ---

@router.get("/transactions")
async def list_transactions(
    txn_type: str | None = Query(default=None, alias="type"),
    category: str | None = Query(default=None),
    month: str | None = Query(default=None),
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    clauses = ["user_id = $1"]
    params: list = [user_id]

    if txn_type in ("income", "expense"):
        params.append(txn_type)
        clauses.append(f"type = ${len(params)}")
    if category and category != "All":
        params.append(category)
        clauses.append(f"category = ${len(params)}")
    if month and month != "all":
        params.append(month)
        clauses.append(f"to_char(txn_date, 'YYYY-MM') = ${len(params)}")

    sql = f"""
        SELECT id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
        FROM transactions
        WHERE {' AND '.join(clauses)}
        ORDER BY txn_date DESC, created_at DESC
        LIMIT 200
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *params)
    return {"transactions": [_serialize_txn(r) for r in rows]}


@router.post("/transactions", status_code=status.HTTP_201_CREATED)
async def create_transaction(
    payload: TransactionIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    parsed_date = _parse_date(payload.txn_date)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO transactions
                (user_id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual', TRUE, $8)
            RETURNING id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
            """,
            user_id,
            payload.type,
            payload.amount,
            payload.category.strip(),
            payload.description.strip(),
            parsed_date,
            payload.frequency,
            payload.is_recurring,
        )
    return {"transaction": _serialize_txn(row)}


@router.put("/transactions/{txn_id}")
async def update_transaction(
    txn_id: str,
    payload: TransactionIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    parsed_date = _parse_date(payload.txn_date)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE transactions
            SET type = $3, amount = $4, category = $5, description = $6,
                txn_date = $7, frequency = $8, is_recurring = $9
            WHERE id = $1 AND user_id = $2
            RETURNING id, type, amount, category, description, txn_date, frequency, source, is_actual, is_recurring
            """,
            txn_id,
            user_id,
            payload.type,
            payload.amount,
            payload.category.strip(),
            payload.description.strip(),
            parsed_date,
            payload.frequency,
            payload.is_recurring,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return {"transaction": _serialize_txn(row)}


@router.delete("/transactions/{txn_id}")
async def delete_transaction(
    txn_id: str,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        res = await conn.execute(
            "DELETE FROM transactions WHERE id = $1 AND user_id = $2", txn_id, user_id
        )
    if res == "DELETE 0":
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return {"deleted": True, "id": txn_id}


# --- BUDGETS ---

@router.post("/budgets")
async def upsert_budget(
    payload: BudgetUpsertIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    month_key = payload.month_key or date.today().strftime("%Y-%m")
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO budgets (user_id, category, monthly_limit, month_key)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id, category, month_key)
            DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit
            RETURNING id, category, monthly_limit, month_key
            """,
            user_id,
            payload.category.strip(),
            payload.monthly_limit,
            month_key,
        )
    return {
        "budget": {
            "id": str(row["id"]),
            "category": row["category"],
            "monthly_limit": float(row["monthly_limit"]),
            "month_key": row["month_key"],
        }
    }


@router.delete("/budgets/{budget_id}")
async def delete_budget(budget_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM budgets WHERE id = $1 AND user_id = $2", budget_id, user_id
        )
    return {"deleted": True}


# --- SAVINGS GOALS ---

@router.post("/goals", status_code=status.HTTP_201_CREATED)
async def create_goal(payload: GoalIn, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    target_dt = _parse_date(payload.target_date) if payload.target_date else None
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO savings_goals (user_id, name, target_amount, current_amount, target_date, icon)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, name, target_amount, current_amount, target_date, icon
            """,
            user_id,
            payload.name.strip(),
            payload.target_amount,
            payload.current_amount,
            target_dt,
            payload.icon,
        )
    return {
        "goal": {
            "id": str(row["id"]),
            "name": row["name"],
            "target_amount": float(row["target_amount"]),
            "current_amount": float(row["current_amount"]),
            "target_date": row["target_date"].isoformat() if row["target_date"] else None,
            "icon": row["icon"],
        }
    }


@router.put("/goals/{goal_id}")
async def update_goal(
    goal_id: str,
    payload: GoalUpdateIn,
    user_id: str = Depends(get_current_user_id),
):
    pool = get_pool()
    async with pool.acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT * FROM savings_goals WHERE id = $1 AND user_id = $2", goal_id, user_id
        )
        if not existing:
            raise HTTPException(status_code=404, detail="Savings goal not found.")

        new_name = payload.name.strip() if payload.name is not None else existing["name"]
        new_target = payload.target_amount if payload.target_amount is not None else float(existing["target_amount"])
        if payload.add_amount is not None:
            new_current = max(0.0, float(existing["current_amount"]) + payload.add_amount)
        elif payload.current_amount is not None:
            new_current = payload.current_amount
        else:
            new_current = float(existing["current_amount"])

        new_target_date = (
            _parse_date(payload.target_date)
            if payload.target_date is not None and payload.target_date.strip()
            else existing["target_date"]
        )

        row = await conn.fetchrow(
            """
            UPDATE savings_goals
            SET name = $3, target_amount = $4, current_amount = $5, target_date = $6
            WHERE id = $1 AND user_id = $2
            RETURNING id, name, target_amount, current_amount, target_date, icon
            """,
            goal_id,
            user_id,
            new_name,
            new_target,
            new_current,
            new_target_date,
        )
    return {
        "goal": {
            "id": str(row["id"]),
            "name": row["name"],
            "target_amount": float(row["target_amount"]),
            "current_amount": float(row["current_amount"]),
            "target_date": row["target_date"].isoformat() if row["target_date"] else None,
            "icon": row["icon"],
        }
    }


@router.delete("/goals/{goal_id}")
async def delete_goal(goal_id: str, user_id: str = Depends(get_current_user_id)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM savings_goals WHERE id = $1 AND user_id = $2", goal_id, user_id
        )
    return {"deleted": True}