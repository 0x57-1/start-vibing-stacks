---
name: tool-resilience
version: 1.4.0
description: >
  Recover from TOOL failures (not app errors): taxonomy including hook-block,
  silent fail-open hooks, subagent-unavailable, provider safety gate, stale
  skill install, Cursor IDE buffer sync, HTTP/access-control recovery.
  Invoke when a tool fails, Stop blocks, spawn_subagent errors, or Cursor asks
  Save file to continue.
---

# Tool Resilience

**Invoke whenever a TOOL call fails** — a file read/edit error, a shell non-zero exit, a web fetch returning a non-2xx status, a timeout, or an empty/blocked response. This skill is about the agent recovering from its own tool failures, NOT about the `error-handling` skill (which is for application code you write).

> A failed tool call is a signal, not a dead end. Classify it, apply the matching recovery, retry at most twice **per approach**, then switch tools, sources, fixtures, or implementation routes. Report a blocker only after meaningful safe alternatives; never loop on the same failing call.

---

## Golden Rules

1. **Read the error fully** — status code, stderr, exception message. The recovery depends on the class.
2. **Classify before retrying.** Transient → retry. Permanent → fix the input, authenticate when appropriate, or change method instead of repeating the call.
3. **Max 2 retries per approach, not per task.** Then switch to another tool/source, a local fixture, an inline routine, or independent work. Never enter a retry loop.
4. **Change one variable per retry** (the UA, the string, the path) — not everything at once.
5. **Continue before reporting a blocker.** Exhaust meaningful safe alternatives, then state what failed, what worked, what remains, and the smallest input needed.

---

## Tool Error Taxonomy

| Class | Typical signal | Strategy |
|---|---|---|
| **Transient** | timeout, `ECONNRESET`, 502/503/504, rate-limit 429 | Retry with backoff (max 2) |
| **HTTP edge/access response** | HTTP 444, 520/1020, "Access denied", empty body on 200 | One bounded retry only for transient 444/520; otherwise authorized access or another permitted source/tool (see below) |
| **Permission** | `EACCES`, 401/403, "permission denied" | Do not repeat anonymously; use configured access when authorized, another permitted source/tool, or ask only if access is indispensable |
| **Not-found** | `ENOENT`, 404, "no such file" | Do NOT retry blindly; verify path with `Glob`/`ls` first |
| **Stale/Conflict** | `StrReplace` "string not found", file changed since read | Re-`Read` immediately, recompute, retry once |
| **IDE-buffer-conflict** | `Opened changes in Cursor`, `Save file to continue`, edit Yes/No UI while Bypass is on | Ask user to save/allow-all once; re-Read; retry once (see below) |
| **Parse-failed** | JSON/HTML parse error, empty result where content expected | Inspect raw output; adjust selector/parse; retry once |
| **Too-broad** | `Glob`/`Grep` returns thousands of hits | Narrow the pattern; do NOT process all blindly |
| **Fatal-input** | malformed args, invalid regex | Fix the input; retrying identical args is pointless |
| **Hook-block** | Stop/PreToolUse `BLOCKED:…`; Grok `decision:block`; Kimi exit 2 | **Not a tool failure.** Satisfy the gate (`svs-finalize`). Never disable the hook or ride the cycle-escape |
| **Silent fail-open hook** | hook exits 1 in ~50 ms; no block/output/state | Bridge path: `node .claude/hooks/svs-bridge.mjs <target> <hook>` then `migrate --apply` |
| **Subagent-unavailable** | `Task` / `spawn_subagent` missing or erroring | Read `.claude/agents/<name>.md` (or `.grok/agents/`) and execute inline — do not skip the agent |
| **Provider safety gate** | Provider blocks a concrete unsafe action | Stop only that action; continue independent static/local/defensive work. Memories/`bypassPermissions` cannot lift it; never evade |
| **Stale-install** | skill loads but `reference/` / `TEMPLATE.md` missing | Try `migrate --apply`; otherwise use installed package source, current official docs, or a local minimal implementation consistent with the repo — do not abandon the task |

If the error doesn't fit, treat it as **Transient** for the first retry. If it recurs, diagnose the actual contract and try a different safe approach rather than labeling the whole task fatal.

---

## HTTP 520 / 444 / Access-Control Recovery

A failed page fetch does not establish that a site is down and does not end research. Separate transient edge behavior from authentication and explicit access controls.

### Recovery protocol

1. **520 / 444 / empty successful response:** retry once with ordinary identifying HTTP headers (`User-Agent`, `Accept`, `Accept-Language`) and redirects enabled. This addresses transient origin/header mismatches; it is not permission to defeat an access-control challenge.
2. **401 / 403 / 1020:** do not repeat the same anonymous request or escalate spoofed headers. Use configured credentials when the user is authorized, an official API, another public mirror/source, a search result/cache, or user-supplied content.
3. **JavaScript / CAPTCHA challenge:** do not automate around it. Use a normal interactive browser when the user has ordinary authorized access, or switch to the alternatives above.
4. **For any tool-specific failure:** try a materially different available route (built-in fetch ↔ registered MCP ↔ official docs/repository ↔ local package source). Continue other research and implementation parts while the source is unavailable.

```bash
curl -sS \
  -A "start-vibing-stacks-research/1.0" \
  -H "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" \
  -H "Accept-Language: en-US,en;q=0.9" \
  --compressed -L \
  https://example.com
```

### Quick reference

| Status | Meaning | Action |
|---|---|---|
| **444** | Origin closed connection; possibly transient/header-related | One ordinary-header retry, then another source/tool |
| **520** | Edge received an invalid/unknown origin response | One retry/backoff, then official mirror/repository |
| **401 / 403 / 1020** | Authentication or access-control denial | Authorized credentials or permitted alternative; no evasion |
| **429** | Rate limited | Backoff + `Retry-After`, then retry or switch source |
| **5xx** | Possible upstream failure | Bounded retry/backoff, then mirror/cache/repository |

---

## Default Recovery by Tool

### `Read`
- `ENOENT` → the path is wrong. Use `Glob`/`ls` to locate the file; do not guess repeatedly.
- `EACCES` → permission. Report; suggest the user checks file ownership.
- File larger than expected → read with `offset`/`limit` instead of failing.

### `Edit` / `StrReplace`
- **"string not found" / fuzzy-match fail** → the file changed or your copy is stale.
  **Re-`Read` the exact region immediately**, copy the current bytes, retry once.
- **"not unique"** → add surrounding context to make `old_string` unique, or use `replace_all`.
- Never retry the identical `old_string` that just failed — it will fail again.

### `Bash`
- Non-zero exit → read stderr. Fix the command; don't blindly re-run.
- Timeout → the command is long-running; re-run with a higher `block_until_ms` or background it.
- `command not found` → check the tool is installed; suggest install; don't loop.

### `WebFetch` / `WebSearch`
- 520 / 444 (possible transient edge/header mismatch) → one retry with ordinary `User-Agent` + `Accept` headers, then switch source/tool.
- 1020 / 403 Access Denied or active JS/CAPTCHA challenge → do not escalate spoofed headers; use authorized access, an official API/mirror/repository, another source, or user-supplied content.
- 429 → backoff, respect `Retry-After`, then retry or switch source.
- 5xx (real) → retry with backoff (max 2), then use a mirror/cache/repository and report the upstream limitation if it remains relevant.
- Empty search results → broaden/rephrase, try another engine/source, or inspect the installed package/repository; do not equate one empty result with "no solution".

### `Grep` / `Glob`
- Thousands of hits → narrow the pattern, add a `glob`/`type` filter, or use `head_limit`.
- Zero hits where you expected some → check the path/casing; try a looser pattern once.

---

## Retry with Backoff (when writing code that calls tools/APIs)

When you generate code that calls external tools/APIs, apply the same discipline. See
`error-handling` Pattern 4 for the full `withRetry` implementation. Minimal shape (for owned hosts or transient 520/444 responses — never bypass 1020/403 access-denied WAF blocks on third-party sites):

```ts
async function fetchWithUaFallback(url: string): Promise<Response> {
  const browserUa =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
  let res = await fetch(url, { headers: { 'User-Agent': browserUa }, redirect: 'follow' });
  // 520/444 => transient origin-edge / missing Accept mismatch; one retry with standard headers.
  // Do NOT retry 403/1020 access-denied blocks on third-party sites.
  if ([520, 444].includes(res.status)) {
    res = await fetch(url, {
      headers: {
        'User-Agent': browserUa,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });
  }
  return res;
}
```

```python
import httpx

BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)

def fetch_with_ua_fallback(url: str) -> httpx.Response:
    headers = {"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}
    r = httpx.get(url, headers=headers, follow_redirects=True, timeout=20)
    if r.status_code in (520, 444):
        headers["Accept"] = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        r = httpx.get(url, headers=headers, follow_redirects=True, timeout=20)
    return r
```

---

## Anti-Patterns

| Anti-pattern | Why it's bad | Fix |
|---|---|---|
| Concluding "site is down" on a 520/444 | One edge response is insufficient evidence | Retry once, then use another source/tool |
| Retrying the same failing request | Repeats the same contract failure | Change one meaningful variable or change approach |
| Re-running identical `StrReplace` after "not found" | Stale copy; will fail again | Re-`Read` then recompute |
| Retrying the same approach > 2 times | Loop; wastes turns | Cap at 2, then switch method/source |
| Retrying a 403/permission error anonymously | Not transient | Use authorized access or a permitted alternative |
| Processing thousands of `Glob` hits | Context blow-up | Narrow first |
| Silent give-up after the first failed tool | Alternatives remain unexplored | Switch method/source; report evidence and remaining gap only after meaningful alternatives |
| Treating a hook block as a tool bug | Gate exists because a routine was skipped | Complete the routine (`svs-finalize`), then Stop again |
| "Bypass / memories should allow this" on a provider gate | Memories ≠ provider safety controls | Stop that action; continue independent static/local/defensive work |
| Skipping documenter because spawn failed | Silent memory loss | Read agent md and run inline |
| Assuming an edit landed after IDE-buffer conflict | Write may be silently dropped | Re-`Read` and confirm bytes |

---

## Cursor IDE — Buffer / Opened-Changes Recovery

**Context:** Bypass Permissions skips Claude Code *tool permission* prompts. It does **not** always skip the Cursor bridge when a file is open with an unsaved buffer or an open diff (`Opened changes in Cursor ⧉`, `Save file to continue…`, `Do you want to make this edit?`).

### Protocol

1. Classify as **IDE-buffer-conflict** (not “Bypass is broken”).
2. Do **not** abandon the user’s edit or refuse the task.
3. Ask once: save the tab, choose **Yes, allow all edits during this session** (`shift+tab`), or close the dirty buffer.
4. `Read` the file from disk again; apply a **small** patch; retry **once**.
5. If it keeps happening: point to `.claude/settings.local.example.json` → copy to `settings.local.json` with `acceptEdits` or `bypassPermissions`, and Cursor `files.autoSave: afterDelay`.

Extension tip (Cursor/VS Code Claude Code): both `claudeCode.allowDangerouslySkipPermissions: true` **and** `claudeCode.initialPermissionMode: "bypassPermissions"` are required for Bypass to stick across new chats.

Memory: `cursor-ide-edit-sync.md`.

---

## Residual-Blocker Report Template

When meaningful alternatives still leave a concrete gap, tell the user concisely:

```
Remaining blocker: <specific action/input unavailable>.
- Evidence: <status/message and affected target>
- Tried: <materially different methods/sources, not just repeated retries>
- Completed meanwhile: <independent work delivered>
- Smallest next input: <decision, credential, file, or owner action that unblocks the rest>
```

---

## See Also

- `error-handling` — application-level error taxonomy, Result types, retry/backoff, circuit breaker
- `research-cache` — cached leads plus source/tool rotation when fresh network access fails
- `debugging-patterns` — evidence-driven triage and alternative hypotheses
- `security-assessment-ops` — defensive/OSINT/authorized assessment; provider safety-filter recovery (never evade)
- Memory `security-contextual-calibration.md` — always-on contextual action/scope/lexical calibration
- Memory `cursor-ide-edit-sync.md` — Bypass vs Cursor dirty-buffer prompts
- Config `.claude/settings.local.example.json` — optional acceptEdits / bypassPermissions (never the project default)
- MCP web-scraper — reliable public page fetches when registered
