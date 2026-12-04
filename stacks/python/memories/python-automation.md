---
name: python-automation
version: 1.0.0
description: Fast-path Python workflow for local automations (uv PEP 723 scripts) and structured scale-up to modular ETL or FastAPI/SQLAlchemy services.
---

# Python Local Automation & Scale-Up

- **Default fast path for local automations:** write a self-contained **PEP 723** script runnable with `uv run --script <file>.py` (`httpx`, `typer`, `rich`, `tenacity`, `pydantic-settings`). Always include `--dry-run`, `--limit`, atomic file writes, SQLite WAL checkpoints for idempotency, and `fcntl.flock` single-instance locking for scheduled jobs.
- **Scale-up path (multi-module / API / DB):** bootstrap with `uv init` + `uv.lock`, use `fastapi-patterns` + `sqlalchemy-alembic` (SQLAlchemy 2.0 async + Alembic) + `pytest-testing`.
- **Security & quality gates:** run `node scripts/check-python-security.mjs`, `ruff check .`, `mypy .` (or `pyright`), and `pytest` before finishing. Never use `pickle.loads`, unsafe `yaml.load`, `subprocess(..., shell=True)`, `verify=False`, `Fernet` (AES-128), or `python-jose` (use `PyJWT >= 2.14.0` + `cryptography >= 51.0.0`).
