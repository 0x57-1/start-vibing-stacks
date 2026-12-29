# Tier 2 Launch & Distribution Kit — `start-vibing-stacks`

Ready-to-publish copy for organic developer discovery (`0 → 50 ⭐` seed wave → global launch wave). Every claim matches verified codebase behavior; zero hype adjectives, zero "please star" asks.

---

## 1. TabNews (PT-BR) — Onda Semente

**Título sugerido:**
> Como parei de duplicar regras entre Claude Code, Codex CLI e Cursor (e cortei 83% do contexto de boot com um router local `<1ms`)

**Corpo:**

```markdown
Quem usa mais de um agente de código no mesmo repositório (Claude Code no terminal, Cursor no IDE, Codex CLI ou Grok/Kimi em paralelo) costuma bater em dois problemas bem concretos:

1. **Configuração fragmentada e contexto inflado:** cada ferramenta espera um layout diferente (`.claude/`, `.agents/skills/`, `.cursor/{rules,mcp.json,hooks.json}`, `.codex/config.toml`, `.grok/`, `.kimi-code/`, `AGENTS.md`). Se você joga dezenas de skills e regras no arquivo principal, o modelo já nasce consumindo ~140 KB de instruções irrelevantes para a tarefa atual.
2. **Duas sessões no mesmo worktree pisando uma na outra:** rodar dois agentes simultaneamente sem abrir worktrees separados quase sempre termina em `git add -A` misturando commits ou um agente sobrescrevendo o arquivo que o outro acabou de editar.

Para resolver isso nos meus projetos (PHP/Laravel, Node.js, Python, Rust, React Native, iOS, Android e macOS), construí e publiquei o **[start-vibing-stacks](https://github.com/0x57-1/start-vibing-stacks)** (`npx start-vibing-stacks`, MIT, TypeScript estrito, sem tocar no código da aplicação).

### As 3 decisões técnicas que mais fizeram diferença

#### 1. Roteamento determinístico local (`<1ms`) em vez de carregar tudo no boot
Em vez de injetar todas as skills no `CLAUDE.md` / `AGENTS.md`, um hook local (`prompt-router.ts`) analisa o prompt do usuário e o diff/stack do projeto em menos de 1ms (zero chamada de rede, zero modelo extra) e injeta apenas o ponteiro das skills relevantes para aquela tarefa. Na prática, o contexto sempre carregado caiu de **~143 KB para ~24 KB**, mantendo o catálogo completo disponível sob demanda.

#### 2. Leases de arquivo + commits isolados sem `git add -A`
Cada sessão ativa registra os arquivos que tocou em `.claude/state/` (escrita atômica `.tmp` + `rename`, permissões `0o600`). Quando duas sessões de CLIs diferentes trabalham no mesmo worktree:
- Um lease avisa quando outro agente está mexendo no mesmo arquivo.
- O commit usa `scope.ts commit` (`git commit -o <arquivos-da-sessão>`), commitando apenas o que aquela sessão realmente modificou — sem puxar mudanças staged de outra sessão.

#### 3. Coordenação entre CLIs diferentes via `svs-peers` (stdio MCP zero-dep)
O pacote também inclui um servidor MCP local (`npx -y start-vibing-stacks mcp`, zero dependências externas) com 7 ferramentas (`list_peers`, `list_locks`, `notify_peer`, `ask_peer`, `reply_thread`, `peer_history`, `handoff_work`). Ele consegue acordar sessões ociosas nativamente quando o harness suporta IPC:
- Claude Code via `CLAUDE_CODE_MESSAGING_SOCKET`
- Codex CLI via `codex queue --thread`
- Grok Build via `~/.grok/leader.sock` (ACP)
- Kimi Code via KAP REST local
- Cursor Cloud via API (e no **Cursor IDE local**, que não expõe IPC de wake externo, cai de forma transparente para uma inbox local entregue no próximo `postToolUse` / `postToolUseFailure` — sem perder mensagens).

### Limites honestos / trade-offs
- **Worktrees ainda vencem em refactors massivos:** `git commit -o` + file leases funcionam muito bem para trabalho paralelo em arquivos distintos no mesmo checkout, mas se dois agentes precisarem rodar migrations conflitantes ou alterar o mesmo arquivo ao mesmo tempo, `git worktree` separado continua sendo mais seguro.
- **Cursor local IDE não tem wake ativo:** enquanto não houver IPC público no Cursor desktop, mensagens de peers ficam na fila local e são entregues na próxima chamada de ferramenta.
- **Atualizações:** `npx start-vibing-stacks migrate --apply` faz diff por semver de cada `SKILL.md` / hook e preserva skills customizadas criadas pelo usuário, além de existir um `svs doctor` 100% offline.

O código e os 13 suites de teste offline (rodando em Linux, macOS e Windows no CI) estão no GitHub:
https://github.com/0x57-1/start-vibing-stacks

Fico por aqui nos comentários se alguém quiser discutir o formato `.agents/skills/`, o esquema de hooks cross-CLI ou trade-offs de file leases vs. worktrees.
```

---

## 2. Dev.to / Hashnode (EN) — Seed Wave

**Title:**
> Syncing `.agents/skills/`, MCP, Hooks, and File Leases Across 5 Coding CLIs Without Touching App Code

**Tags:** `ai`, `devtools`, `mcp`, `opensource`

**Body:**

```markdown
If you bounce between **Claude Code**, **Cursor**, **Codex CLI**, **Kimi Code**, and **Grok** inside the same repository, configuration drift happens fast:

- Every tool expects its own config surface (`.claude/`, `.agents/skills/`, `.cursor/{rules,mcp.json,hooks.json}`, `.codex/config.toml`, `.grok/`, `.kimi-code/`, `AGENTS.md`).
- Stuffing every engineering rule into always-loaded markdown bloats boot context (~143 KB) before you even ask a question.
- Running two agents in the same git checkout without worktrees leads to overwritten edits and `git add -A` bundling a peer's staged files.

I built **[start-vibing-stacks](https://github.com/0x57-1/start-vibing-stacks)** (`npx start-vibing-stacks`, MIT, Node.js ≥ 20, strict TypeScript) to solve those three problems without modifying a single line of application code.

### 1. `<1ms` Deterministic Local Prompt Routing
Instead of front-loading every skill into `CLAUDE.md` / `AGENTS.md`, a local hook (`prompt-router.ts`) matches the user prompt against stack-scoped skills in under 1ms (no network call, no secondary LLM) and injects only the relevant skill pointers. Always-loaded boot context drops from **~143 KB to ~24 KB**.

### 2. Idempotent Multi-Target Sync & Upgrades
One run detects the repo's stack across 8 ecosystems (PHP/Laravel, Node.js, Python, Rust, React Native/Expo, iOS, Android, macOS), generates non-destructive configs across all 5 harnesses, and tracks drift via semver frontmatter:

```bash
npx --yes start-vibing-stacks@latest
npx --yes start-vibing-stacks@latest migrate --apply
npx --yes start-vibing-stacks@latest doctor
```

User-created skills and unrelated MCP servers are preserved on every migrate.

### 3. Same-Worktree File Leases & Zero-Dep `svs-peers` MCP
Each session records touched files atomically under `.claude/state/` (`0o600`, `.tmp` + `rename`) and commits strictly its own files via `scope.ts commit` (`git commit -o`).

The bundled zero-dependency stdio MCP server (`npx -y start-vibing-stacks mcp`) exposes 7 tools (`list_peers`, `list_locks`, `notify_peer`, `ask_peer`, `reply_thread`, `peer_history`, `handoff_work`) and wakes idle peers natively where the harness supports IPC (Claude Code messaging socket, Codex `codex queue`, Grok `leader.sock`, Kimi local KAP REST, Cursor Cloud API). On **Cursor local IDE**, where no external wake IPC exists, messages queue losslessly in the SVS inbox and deliver on the next `postToolUse` / `postToolUseFailure` hook.

### Honest Trade-offs
- **When to still use `git worktree`:** file leases + `git commit -o` work great when parallel agents touch disjoint files, but heavy concurrent refactors on the same files or competing DB migrations still belong in separate worktrees.
- **No magic auto-wake for local Cursor IDE:** bounded by Cursor's hook schema, so local IDE sessions receive peer messages on tool events rather than interrupting an idle chat.

Everything is MIT-licensed with 13 offline test suites passing across Linux, macOS, and Windows:
https://github.com/0x57-1/start-vibing-stacks
```

---

## 3. Developer Discords (`#showcase` / `#share-your-work`)

### Claude Developers Discord
> Built an open-source CLI (`npx start-vibing-stacks`, MIT) that detects 8 stacks and configures `.claude/` alongside Cursor, Codex CLI, Kimi, and Grok without touching app code. Key pieces: `<1ms` local prompt routing (`~143 KB → ~24 KB` boot context), semver `migrate --apply`, offline `svs doctor`, same-worktree file leases (`git commit -o`), and a zero-dep stdio MCP server (`svs-peers`) that wakes idle peers via `CLAUDE_CODE_MESSAGING_SOCKET`. Repo: https://github.com/0x57-1/start-vibing-stacks

### Cursor Discord
> Built a free MIT CLI (`npx start-vibing-stacks`) that generates and keeps `.cursor/{rules/svs-policy.mdc,mcp.json,hooks.json}`, `.agents/skills/`, and `AGENTS.md` in sync with Claude Code, Codex CLI, Kimi, and Grok — non-destructively (never wipes custom rules or existing MCP entries). Also adds same-worktree file leases and a lossless peer inbox for Cursor IDE via `postToolUse` hooks when running another CLI in parallel. Repo: https://github.com/0x57-1/start-vibing-stacks

### Official MCP Discord
> Shipped `svs-peers`, a zero-dependency stdio MCP server bundled with `start-vibing-stacks` (`npx -y start-vibing-stacks mcp`, MIT) for coordinating multiple coding-agent sessions in the same git worktree. Exposes 7 tools (`list_peers`, `list_locks`, `notify_peer`, `ask_peer`, `reply_thread`, `peer_history`, `handoff_work`), uses native wake IPC where available (Claude socket, Codex queue, Grok leader.sock, Kimi KAP, Cursor Cloud) with lossless inbox fallback, and ships passive diagnostics via `svs doctor --wake`. Repo: https://github.com/0x57-1/start-vibing-stacks

### OpenAI Codex Discord
> Built an MIT CLI (`npx start-vibing-stacks`) that generates and syncs `.codex/{config.toml,hooks.json}`, `.agents/skills/`, and `AGENTS.md` alongside Claude Code, Cursor, Kimi, and Grok without touching application code. Includes `<1ms` local skill routing, idempotent `migrate --apply`, file leases + session-scoped commits (`git commit -o`), and cross-CLI peer wake-up using `codex queue --thread` via the bundled `svs-peers` MCP server. Repo: https://github.com/0x57-1/start-vibing-stacks

---

## 4. Free Developer Newsletters (Email / Tip Pitch)

**Targets:**
- **Console.dev:** `hello@console.dev` (subject: `Tool submission: start-vibing-stacks (MIT CLI for multi-agent config sync & MCP peer coordination)`)
- **Node Weekly / JavaScript Weekly (Cooperpress):** `peter@cooperpress.com` / `node@cooperpress.com`
- **TLDR Dev / TLDR AI:** `dan@tldrnewsletter.com`
- **Changelog News:** https://changelog.com/news/submit (requires quick sign-in)

**Short email pitch (4 sentences, no fluff):**

```text
Subject: Tool submission: start-vibing-stacks (MIT CLI for multi-agent config sync & peer coordination)

Hi team,

Sharing start-vibing-stacks (https://github.com/0x57-1/start-vibing-stacks), an MIT-licensed Node.js/TypeScript CLI (`npx start-vibing-stacks`) that detects 8 stacks and generates/syncs `.agents/skills/`, `.claude/`, `.cursor/`, `.codex/`, `.grok/`, `.kimi-code/`, MCP configs, and hooks without editing application code.

Two engineering bits readers might find useful:
1. A `<1ms` deterministic local prompt router that trims always-loaded boot context from ~143 KB to ~24 KB while keeping semver-versioned skills upgradeable via `migrate --apply`.
2. Same-worktree coordination across multiple coding CLIs via atomic file leases, session-scoped commits (`git commit -o`), and a zero-dependency stdio MCP server (`svs-peers`) that wakes idle peers over native IPC sockets/REST with a lossless inbox fallback.

Zero telemetry, 13 offline test suites passing on Linux/macOS/Windows.

Thanks,
Luis (0x57-1)
```

---

## 5. Global Launch Wave (After ~30–50 ⭐ — Tue–Thu, 10:00–12:00 BRT)

### Show HN

**Title (77 chars, problem-first):**
> `Show HN: Sync .agents/skills, MCP, hooks, and file leases across 5 coding CLIs`

**URL:** `https://github.com/0x57-1/start-vibing-stacks`

**Author First Comment:**

```text
Hi HN, I built start-vibing-stacks because I kept running Claude Code, Cursor, and Codex CLI in the same repository and hitting three recurring issues:

1. Config drift across harnesses (.claude/, .agents/skills/, .cursor/, .codex/, .grok/, .kimi-code/, AGENTS.md) where upgrading rules meant hand-editing six folders.
2. Boot context bloat — dumping every framework/security rule into always-loaded markdown eats ~140 KB before the first prompt.
3. Parallel sessions stomping each other in a single git worktree (overwritten edits and `git add -A` sweeping in another agent's staged files).

What `npx start-vibing-stacks` does (MIT, Node >= 20, zero edits to app code):
- Detects 8 stacks (PHP/Laravel, Node.js, Python, Rust, React Native, iOS, Android, macOS) and generates/syncs non-destructive configs across all 5 targets, with semver-tracked upgrades via `migrate --apply` and offline checks via `svs doctor`.
- Routes skills locally in <1ms via a deterministic hook (`prompt-router.ts`), keeping always-loaded context at ~24 KB instead of ~143 KB.
- Tracks per-session file leases under `.claude/state/` (`0o600`, atomic rename) and commits only the current session's touched files (`git commit -o`).
- Bundles a zero-dep stdio MCP server (`svs-peers`, `npx -y start-vibing-stacks mcp`) with 7 tools for cross-CLI Q&A, handoffs, and native wake-up (Claude messaging socket, Codex `codex queue`, Grok `leader.sock`, Kimi local KAP REST, Cursor Cloud API).

Honest limitations:
- File leases + `git commit -o` are great when two agents edit disjoint files in one checkout, but `git worktree` is still strictly safer for overlapping refactors or competing DB migrations.
- Cursor local IDE does not expose an external wake IPC, so messages fall back to a lossless local inbox delivered on the next `postToolUse` / `postToolUseFailure` hook.
- The repo includes security baselines and offline CVE floor checks in `svs doctor`, which complement (not replace) `npm audit` / ecosystem scanners.

Happy to answer questions about the cross-harness hook bridge, prompt routing vs. full context loading, or multi-agent git workflows.
```

### Reddit (Space 2–3 days apart; tailor to each subreddit; never ask for stars)

- **`r/ClaudeAI`** — Title: `I built a zero-app-edit CLI to cut Claude Code boot context (~143 KB → ~24 KB) and sync skills/MCP/hooks with Cursor & Codex`
  - Focus on `CLAUDE.md` size cap, `<1ms` local `prompt-router.ts`, `CLAUDE_CODE_MESSAGING_SOCKET` peer wake-up + `crossSessionInbound`, and `migrate --apply`.
- **`r/cursor`** — Title: `Keeping .cursor/rules, mcp.json, hooks.json, and .agents/skills in sync when you also use Claude Code or Codex CLI`
  - Focus on non-destructive `.cursor/mcp.json` normalization (`${env:VAR}`, `${workspaceFolder}`), preserving user rules, and the honest Cursor local IDE `postToolUse` inbox bridge.
- **`r/mcp`** — Title: `svs-peers: zero-dependency stdio MCP server for same-worktree coordination and wake-up across Claude Code, Codex, Cursor, Kimi, and Grok`
  - Focus on the 7 MCP tools, `threads.jsonl`, `svs doctor --wake`, and native IPC wake adapters.
- **`r/opensource`** — Title: `start-vibing-stacks (MIT): Cross-CLI config sync, <1ms skill routing, and same-worktree file leases for AI coding agents`
  - Focus on MIT open-source design, 3-OS CI, 13 offline test suites, and `good first issue` onboarding.

---

## 6. 25-Second Split-Terminal Demo Video Script (X / LinkedIn / Bluesky)

Record at `1920×1080` (dark terminal, 18pt JetBrains Mono, 2 panes side by side — **Left:** Claude Code, **Right:** Codex CLI or Grok Build in the same repo):

| Time | Visual / Command | Caption Overlay |
|---|---|---|
| **0:00–0:05** | Left pane runs `npx --yes start-vibing-stacks@latest` on a sample Node.js repo; shows stack detection + synced `.claude/`, `.cursor/`, `.codex/`, `.agents/skills/`. | `1 command → 5 coding agents configured. Zero app code edits.` |
| **0:05–0:11** | Left pane edits `src/api.ts`; Right pane runs `list_locks` via `svs-peers` MCP and sees the active lease held by Left pane. | `Same git checkout. File leases prevent agents from stomping each other.` |
| **0:11–0:18** | Left pane calls `ask_peer` via `svs-peers` MCP; Right pane wakes up live without manual copy-paste and replies to the thread. | `Zero-dep stdio MCP wakes idle peers natively across CLIs.` |
| **0:18–0:25** | Left pane runs `scope.ts commit` (commits only `src/api.ts`, leaving Right pane's changes untouched); ends on repo URL card (`github.com/0x57-1/start-vibing-stacks`). | `Session-scoped git commit -o (no git add -A). MIT · npx start-vibing-stacks` |
