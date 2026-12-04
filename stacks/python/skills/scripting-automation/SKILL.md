---
name: scripting-automation
version: 2.1.0
description: >-
  Fast local Python 3.13-3.15 automations AND clean scale-up to modular
  pipelines with uv (PEP 723 single-file `uv run --script`, Typer/argparse +
  Rich, httpx sync/async with Semaphore + tenacity + SSRF guard, SQLite WAL
  idempotent checkpoints, flock/PID single-instance lock, macOS launchd /
  systemd / cron scheduling, Pydantic Settings, and clean scale-up path to
  FastAPI + SQLAlchemy 2.0 + Alembic). Invoke for local scripts, ETL, cron
  jobs, scrapers, API integrations, or multi-step Python automations.
---

# Fast Local Python Automations & Pipelines (Python 3.13–3.15 + `uv`)

**ALWAYS invoke when building local Python automations, CLIs, scrapers, ETL
jobs, scheduled tasks, or deciding how to structure a Python automation.**

## Pick the Right Tier (Fastest Path First)

| Scope | Structure | Command |
|---|---|---|
| **Quick single-task automation** (≤ 250 lines, 1–5 deps) | **Single-file PEP 723 script** (`scripts/<name>.py`) | `uv run --script scripts/<name>.py --dry-run` |
| **Multi-command local suite / ETL** (shared config, state, tests) | **`uv init` modular project** (`src/` + `pyproject.toml` + `uv.lock`) | `uv run python -m app.cli <cmd>` |
| **Long-lived API / multi-worker service** | **FastAPI + SQLAlchemy 2.0 async + Alembic** (`fastapi-patterns`, `sqlalchemy-alembic`) | `uv run uvicorn app.main:app --reload` |

Never over-engineer a 1-file cron script into a framework — and never let a growing 1,000-line script stay without `pyproject.toml`, `uv.lock`, and `pytest`.

## 1. Zero-Setup Single-File Automation (PEP 723 + Typer + Rich)

Runs anywhere `uv` is installed with isolated dependencies, zero manual venv setup:

```python
#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.13"
# dependencies = ["httpx>=0.28", "typer>=0.15", "rich>=13.9", "tenacity>=9.0"]
# ///

from pathlib import Path
import typer
from rich.console import Console

app = typer.Typer(no_args_is_help=True)
console = Console()

@app.command()
def sync(
    dry_run: bool = typer.Option(False, help="Preview changes without writing"),
    limit: int = typer.Option(100, min=1, max=5000, help="Max items to process"),
    state_db: Path = typer.Option(Path("data/state.sqlite3"), help="Checkpoint DB"),
) -> None:
    """Idempotent local sync job with preview & limit flags."""
    if dry_run:
        console.print(f"[yellow]DRY RUN[/yellow] — would process up to {limit} items")
        return
    console.print(f"[green]Running sync[/green] (limit={limit}, db={state_db})")

if __name__ == "__main__":
    app()
```

Every destructive or external-writing automation MUST support `--dry-run` and `--limit`.

## 2. Fast Concurrent HTTP (`httpx.AsyncClient` + Semaphore + Retry)

Use `httpx` (never `requests`). Cap concurrency with `asyncio.Semaphore` and retry ONLY transient transport / `429` / `5xx` errors with exponential backoff + jitter:

```python
import asyncio
import httpx
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential_jitter

def _is_retryable(exc: BaseException) -> bool:
    if isinstance(exc, httpx.TransportError):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in {429, 502, 503, 504}
    return False

async def fetch_batch(urls: list[str], max_concurrency: int = 8) -> list[dict]:
    sem = asyncio.Semaphore(max_concurrency)
    limits = httpx.Limits(max_connections=max_concurrency, max_keepalive_connections=max_concurrency)
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(connect=5.0, read=25.0, write=15.0, pool=5.0),
        limits=limits,
        follow_redirects=False,  # explicit redirect policy prevents SSRF / auth-header leaks
        headers={"User-Agent": "LocalAutomation/1.0"},
    ) as client:
        @retry(
            stop=stop_after_attempt(3),
            wait=wait_exponential_jitter(initial=0.5, max=10.0),
            retry=retry_if_exception(_is_retryable),
            reraise=True,
        )
        async def _one(url: str) -> dict:
            async with sem:
                resp = await client.get(url)
                resp.raise_for_status()
                return resp.json()

        return await asyncio.gather(*(_one(u) for u in urls))
```

## 3. Idempotent Local State (SQLite WAL + Single-Instance Lock)

Local automations fail midway on Wi-Fi drops or rate limits. Keep a tiny **SQLite WAL** checkpoint file so re-runs resume cleanly without duplicates:

```python
import fcntl
import sqlite3
from contextlib import contextmanager
from pathlib import Path

@contextmanager
def single_instance_lock(lock_path: Path):
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    fp = lock_path.open("w")
    try:
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    except BlockingIOError:
        raise SystemExit(f"Already running (lock held: {lock_path})")
    finally:
        fcntl.flock(fp.fileno(), fcntl.LOCK_UN)
        fp.close()

def open_state_db(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS processed ("
        "  key TEXT PRIMARY KEY,"
        "  status TEXT NOT NULL,"
        "  updated_at TEXT NOT NULL DEFAULT (datetime('now'))"
        ")"
    )
    conn.commit()
    return conn
```

- Always parameterize SQL (`conn.execute("INSERT OR REPLACE INTO processed(key, status) VALUES (?, ?)", (k, "ok"))`).
- Write output files atomically (`tmp.write_text(...); tmp.replace(dest)`) so crashed runs never leave half-written CSV/JSON files.

## 4. Typed Config & Secrets (`pydantic-settings`)

```python
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="forbid")
    API_BASE_URL: str
    API_TOKEN: SecretStr
    LOG_LEVEL: str = "INFO"
    DRY_RUN: bool = False
```

`SecretStr` masks tokens automatically in tracebacks and `repr()`. Keep `.env` gitignored and ship `.env.example`.

## 5. Local Scheduling (macOS `launchd` / Linux `systemd` / Cron)

- **macOS:** use a `~/Library/LaunchAgents/<label>.plist` calling `/opt/homebrew/bin/uv` (or `~/.local/bin/uv`) with `run --script` and `StandardOutPath` / `StandardErrorPath` under `~/Library/Logs/`.
- **Linux:** prefer a `systemd --user` `.service` + `.timer` with `Persistent=true` and `RandomizedDelaySec=60`.
- Always pair scheduled runs with `single_instance_lock()` so overlapping ticks exit cleanly instead of colliding.

## 6. Modular Project & Scale-Up Path

When a script grows past one file or needs scheduled workers / shared DB:

```bash
uv init my-automation && cd my-automation
uv python pin 3.13
uv add httpx pydantic-settings tenacity typer rich
uv add --dev pytest ruff pyright
```

- For Postgres/MySQL/SQLite schemas and migrations → use `sqlalchemy-alembic` (SQLAlchemy 2.0 async + Alembic) or `psycopg` 3 parameterized queries.
- For webhook receivers / local dashboards → expose a minimal FastAPI service (`fastapi-patterns` + `api-security-python`).
- Run `node scripts/check-python-security.mjs` + `uv run ruff check .` + `uv run pytest` before shipping.

## FORBIDDEN

| Anti-pattern | Reason |
|---|---|
| `pip install` / global site-packages pollution | Use `uv run --script` or `uv add` + `uv.lock` |
| `requests` library in new automations | Use `httpx` (sync + async + HTTP/2 + explicit timeouts) |
| `subprocess.run(..., shell=True)` with dynamic args | Command injection (CWE-78) — pass list args |
| `yaml.load(...)` without `SafeLoader` / `pickle.loads(...)` | Arbitrary code execution (CWE-502) |
| `verify=False` on TLS | MITM exposure (CWE-295) |
| Unbounded `asyncio.gather` on 10k URLs | File-descriptor exhaustion & bans — always use `Semaphore` |
| No `--dry-run`, no atomic file write, no lockfile on cron | Corrupts data on retries or overlapping schedules |
| `tomli` / `toml` deps on Python 3.11+ | Use stdlib `tomllib` |

## See Also

- `sqlalchemy-alembic` — SQLAlchemy 2.0 async + Alembic for complex DB-backed workflows
- `fastapi-patterns` — when the automation needs an HTTP API or webhook receiver
- `async-patterns` — advanced `asyncio.TaskGroup`, queues, backpressure
- `api-security-python` — OWASP/PQC security overlay & PyJWT/cryptography floors
- `pytest-testing` — mocking `httpx` with `respx` and testing CLI flows
