---
name: python-astral-toolchain
version: 1.0.0
description: >
  Modern Python Astral toolchain — uv dependency/lockfile/PEP-723 script
  workflows (uv add, uv sync --frozen, uv run --script), ruff linting and
  formatting (ruff check --diff, ruff format --diff), and ty fast static type
  checking ([tool.ty.environment]). Use when configuring pyproject.toml,
  running Python checks, or fixing lint/type/dependency issues.
---

# Python Astral Toolchain (`uv` + `ruff` + `ty`)

## Critical Rules (Top — Post-Compact Safe)

1. **Use `uv` exclusively for dependencies and execution:** never run bare `pip install` or hand-edit `uv.lock`; manage deps with `uv add` / `uv add --dev` / `uv remove`, reproduce CI with `uv sync --frozen`, and run single-file automations via `uv run --script <file>.py` (PEP 723 inline metadata).
2. **One linter + formatter (`ruff`):** replace legacy `flake8` + `isort` + `black` stacks with `ruff check` and `ruff format` configured in `[tool.ruff]` inside `pyproject.toml`; inspect diffs cleanly with `ruff check --diff` / `ruff format --diff` before auto-fixing (`--fix`).
3. **Fast static type checking (`ty` alongside or in place of `mypy`):** when the project uses Astral's `ty` (`uvx ty check` / `uv run ty check`), configure `[tool.ty.environment]` in `pyproject.toml` (Python version + extra paths) and fix real type errors rather than silencing them with blanket `# type: ignore`.
4. **Never commit `.venv/` or unpinned lockfiles:** commit `pyproject.toml` and `uv.lock`; keep `.venv/` gitignored.

## 1. Recommended `pyproject.toml` Baseline

```toml
[project]
name = "my-service"
version = "0.1.0"
requires-python = ">=3.13"

[tool.ruff]
line-length = 100
target-version = "py313"

[tool.ruff.lint]
select = ["E", "F", "I", "B", "UP", "S", "ASYNC", "SIM", "RUF"]
ignore = ["S101"] # allow assert in tests via per-file-ignores if preferred

[tool.ruff.lint.per-file-ignores]
"tests/**/*.py" = ["S101", "S105", "S106"]

[tool.ty.environment]
python-version = "3.13"
```

## 2. Daily Agent & CI Commands

```bash
# Dependencies & isolated execution
uv add httpx pydantic
uv add --dev pytest hypothesis ruff ty
uv sync --frozen

# Fast lint + format + typecheck gate
uv run ruff check .
uv run ruff format --check .
uv run ty check            # or `uv run mypy .` if repo standardizes on mypy

# Standalone PEP 723 automation scripts
uv run --script scripts/sync_report.py
```

- Enable `S` (`flake8-bandit`) and `ASYNC` rules in Ruff so unsafe subprocess calls, weak hashes, hardcoded temp paths, and blocking calls inside `async def` are caught immediately before `check-python-security.mjs`.

## See Also

- `python-patterns` — Python 3.13+ idioms, PEP 723 local automations, SQLite WAL, and packaging
- `pytest-testing` — `uv run pytest`, async fixtures, and Hypothesis property testing
- `api-security-python` — security checks and `node scripts/check-python-security.mjs`
