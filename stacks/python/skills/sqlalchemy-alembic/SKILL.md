---
name: sqlalchemy-alembic
version: 1.0.0
description: >-
  SQLAlchemy 2.0 async ORM + Alembic migrations for Python 3.13-3.15
  (PostgreSQL via asyncpg/psycopg3, SQLite via aiosqlite): typed Mapped[] /
  mapped_column models, AsyncSession lifecycle, selectinload/joinedload
  anti-N+1, parameterized text() queries (zero SQLi), transactional patterns,
  and safe Alembic autogenerate migrations. Invoke when designing or editing
  Python relational DB models, queries, or migrations.
---

# SQLAlchemy 2.0 Async & Alembic (Python — 2026)

**ALWAYS invoke when creating or refactoring Python relational models,
repositories, queries, or Alembic migrations.**

## Canonical Async Setup (`app/db/session.py`)

```python
from collections.abc import AsyncIterator
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

engine = create_async_engine(
    DATABASE_URL,            # e.g. postgresql+asyncpg://... or sqlite+aiosqlite:///...
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
    pool_recycle=1800,
)

SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

class Base(DeclarativeBase):
    pass

async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
```

- Always set `expire_on_commit=False` on `async_sessionmaker` to avoid `MissingGreenlet` lazy-load crashes after `commit()`.
- Always enable `pool_pre_ping=True` to drop stale DB sockets cleanly.

## Typed Models (`Mapped` + `mapped_column`)

```python
from datetime import datetime
from uuid import UUID, uuid4
from sqlalchemy import ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (Index("ix_orders_tenant_status", "tenant_id", "status"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    tenant_id: Mapped[UUID] = mapped_column(index=True)
    status: Mapped[str] = mapped_column(String(32), default="pending")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    items: Mapped[list["OrderItem"]] = relationship(back_populates="order", lazy="raise")
```

- Prefer `lazy="raise"` on relationships in async apps so accidental N+1 lazy loads fail loudly in tests instead of crashing in production!
- Eager-load explicitly with `selectinload(Order.items)` (one-to-many) or `joinedload(Order.customer)` (many-to-one).

## Queries, Ownership Scoping & SQLi Prevention

```python
from sqlalchemy import select, text
from sqlalchemy.orm import selectinload

# ✅ Scoped by tenant/owner + eager-loaded
stmt = (
    select(Order)
    .options(selectinload(Order.items))
    .where(Order.tenant_id == current_user.tenant_id, Order.id == order_id)
)
order = await session.scalar(stmt)

# ✅ Raw SQL ONLY with bound parameters
rows = await session.execute(
    text("SELECT id, status FROM orders WHERE tenant_id = :tid AND status = :st"),
    {"tid": str(current_user.tenant_id), "st": status},
)
```

## Safe Alembic Migrations

- Use `alembic init -t async migrations` for async engines.
- Always review `alembic revision --autogenerate -m "..."` before committing — autogenerate does not know zero-downtime rules (`database-migrations`: expand/contract, `CREATE INDEX CONCURRENTLY` outside transactions on large Postgres tables).
- Run `alembic upgrade head` in CI/CD before rolling traffic; never run `Base.metadata.create_all()` in production.

## Forbidden

| Action | Why |
|---|---|
| `text(f"SELECT ... {user_input}")` | SQL injection (CWE-89) |
| Implicit lazy loading in `AsyncSession` | `MissingGreenlet` crash + N+1 queries |
| `Base.metadata.create_all()` in production | Bypasses migration history & rollback |
| Unscoped `session.get(Order, order_id)` without owner/tenant check | IDOR (CWE-639) |
| Legacy 1.x `session.query(...)` on greenfield 2.0 code | Deprecated — use `select(...)` |

## See Also

- `database-migrations` — expand/contract zero-downtime checklist
- `postgres-patterns` — Postgres indexes, JSONB, isolation levels
- `fastapi-patterns` + `api-security-python` — FastAPI DI & security overlay
