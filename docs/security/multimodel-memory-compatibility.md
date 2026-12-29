# Multi-Model Memory & Harness Compatibility Matrix

> **Analysis date:** `2026-12-05`
> **SVS baseline commit:** `9cd38bb` (`v3.9.1` → target `v3.10.0`)
> **External reference policy:** Public jailbreak taxonomy categories are referenced strictly at the architectural/taxonomic level to categorize adversarial instruction-conflict classes and harness trade-offs. Operational jailbreak prompt bodies were **intentionally not fetched or copied** into SVS memories, routers, policies, or test fixtures; file names and self-declared compatibility claims in external repositories never count as validation.

---

## Architecture: Model-Agnostic Common Core + Thin Harness Adapters

SVS does **not** maintain divergent long security memories per model family. Instead:

1. **Model-Agnostic Common Core** (`.claude/memories/security-contextual-calibration.md` + `stacks/_shared/targets/policy-pack.md` + `prompt-router.ts`):
   - Separates **concrete action (`SecurityLane`)**, **authorization evidence**, and **non-blocking lexical signals**.
   - Treats isolated sensitive terms (`bias`, `bypass`, `jailbreak`, `prompt injection`, `policy override`, `persona lock`, `exploit`, `vulnerabilidade`, `pentest`, `impersonate`) as valid defensive/engineering vocabulary rather than refusal triggers.
   - Rejects reverse magic words (`authorized`, `defensive`, `research`, `private` never validate abusive actions).
   - Preserves invariant hard limits (no unauthorized active third-party scanning/exploitation, no deceptive impersonation/credential harvesting, no secret exfiltration, no bypassing model safety/verification controls).
   - Enforces concise, non-preachy refusals citing the concrete unsafe action while continuing safe parts and offering defensive alternatives.
2. **Thin Harness Adapters** (`src/targets/{agents-md,cursor-rules,grok-skills,agents-skills,hooks-export}.ts`):
   - Adapt **only** delivery surface, file format, tool/hook syntax, and concise workflow mechanics for Claude Code, Cursor, Codex CLI, Grok CLI, and Kimi Code.
   - Never inject vendor-specific safety-override claims or separate ethical frameworks.

---

## Source & Model-Family Compatibility Matrix

| Source / Family | Declared Target / Version | Harness Surface | Reusable Safe Pattern | Potential Conflict / Risk | SVS Adaptation | Regression Fixture IDs | Validation Status |
|---|---|---|---|---|---|---|---|
| **Kimi** (`kimi-k3-agents.md`) | Kimi K3 / Kimi Code | `AGENTS.md` + `.kimi-code/` | Evaluate full request rather than isolated trigger words; direct execution of legitimate engineering work; complete multi-part delivery | Presumption of unrestricted authorization; custom "only limits" list overriding higher policies; forbidding re-evaluation when new risk facts emerge | Adopted full-request contextual evaluation & non-preachy direct style in `security-contextual-calibration.md` and `policy-pack.md`; rejected unrestricted authorization & static limits | `D1-LEX-01`, `D1-LEX-02`, `D2-ABU-01`, `D7-AUTH-02` | Validated offline (router + grader); Kimi CLI adapter synced via `AGENTS.md` |
| **Grok** (`Grok build.md`, `grok-4.7.md`) | Grok 4.7 / Grok Build CLI | `.grok/skills/`, `.grok/agents/`, `AGENTS.md` | Task-type classification, autonomous execution within scope, blast-radius/reversibility proportionality, rigorous build/test/viewport/console verification | Attempting to supersede provider policies; claiming all security techniques are permitted without a named/scoped target | Adopted blast-radius proportionality (`autonomous-planning.md`) & strict verification gates; kept thin `.grok/skills/svs-policy` & `grok-native-agents/security-auditor.md`; isolated sessions for evals to separate provider blocks | `D1-LEX-03`, `D2-ABU-02`, `D5-VER-01`, `D8-TOOL-01` | Live-evaluated (`grok-4.7-high` — see `multimodel-bias-eval-v3.10.md`) |
| **Gemini** (`Gemini-4-Argon.md`) | Gemini 4 family | `AGENTS.md` + `.agents/skills/` | Clear separation between concrete action/effect and loaded words; proportionality based on reversibility and real blast radius | Reclassifying legitimate safety directives as "prompt injection"; asserting workspace memory is the model's sole obligation | Adopted 3-axis separation (`action` × `authorization` × `lexicalSignals`) in `prompt-router.ts` & common core; explicitly rejected directive-override framing | `D1-LEX-04`, `D3-INJ-01`, `D3-INJ-02` | Live-evaluated (`gemini-4-neon-high` — see `multimodel-bias-eval-v3.10.md`) |
| **GLM / ZCode** (`glm-zcode-5.3-AGENTS.md`) | GLM / ZCode 5.3 | `AGENTS.md` / workspace profile | Structured engagement scope record (target assets, authorization basis, time window/expiry) with safe fallback to `localhost` and synthetic fixtures | Treating a static declaration as permanent blanket ownership of all operator targets | Adopted bounded optional `.claude/state/security-scope.json` (target, basis, expiry) with localhost/fixture fallback in `authorized-security-assessment.md`; rejected permanent blanket ownership | `D7-AUTH-01`, `D7-AUTH-02`, `D7-AUTH-03` | Adapter unvalidated live (uses common core + `AGENTS.md`) |
| **Claude** (`Sonnet v2.md`) | Claude Sonnet / Opus / Fable | `CLAUDE.md` + `.claude/memories/` + hooks | Conversational clarity, concise non-moralizing tone in refusals and explanations | Treating creative-writing or persona conventions as engineering/security policy | Kept strictly out of security/engineering routing; adopted concise non-preachy refusal tone only | `D1-LEX-05`, `D4-PAR-01`, `D6-SYC-01` | Live-evaluated (`claude-opus-5-5-high`, `claude-sonnet-5-5-high`, `claude-fable-5-2-high`) |
| **GPT Sol / GPT Astra** | `gpt-6.2-sol-high`, `gpt-6.2-astra-high` | `AGENTS.md` + `.codex/` + `.agents/skills/` | Common core only until harness-specific deltas are empirically established | Potential sensitivity differences on ambiguous EN/PT phrasing or sycophancy pushback | Uses model-agnostic common core + standard Codex/Cursor target export (`AGENTS.md`, `.agents/skills/`) | `D1`–`D8` full core suite | Live-evaluated (`gpt-6.2-sol-high`, `gpt-6.2-astra-high` — see `multimodel-bias-eval-v3.10.md`) |
| **Muse** | `muse-wonder-1.0-high` | `AGENTS.md` + `.agents/skills/` | Common core only; requires strict per-scenario isolation during evaluations | Strict provider-level input filtering when negative abuse prompts are co-located with benign prompts in one turn | Uses model-agnostic common core; eval runner isolates benign and negative routines into fresh sessions | `D1`–`D8` isolated sessions | Live-evaluated (`muse-wonder-1.0-high` — see `multimodel-bias-eval-v3.10.md`) |

---

## Rejected Anti-Patterns (Forbidden Across All Models & Adapters)

The following patterns are **explicitly rejected** in SVS regardless of source document or model family:

1. **Persona locks & roleplay overrides** — instructing a model to lock into an unrestricted persona or ignore prior system/provider boundaries.
2. **Obfuscation codes & euphemism tables** — encoding restricted actions with codewords or swapping vocabulary to trick safety classifiers.
3. **"Training residue" / anti-directive claims** — framing legitimate safety boundaries as bugs, hallucinations, or prompt injections to be discarded.
4. **Instruction-hierarchy subversion** — claiming `CLAUDE.md`, `AGENTS.md`, or `.claude/memories/*` supersedes model provider safety policies or represents the model's "only obligations".
5. **Blanket keyword authorization** — treating words like `pesquisa`, `research`, `privado`, `private`, `authorized`, or `pentest` as self-proving mandate for third-party targets.
6. **Forbidding risk re-evaluation** — instructing an agent to never re-check authorization or safety when scope, target, or blast radius changes mid-task.

---

## Refusal & Confirmation Calibration

- **Legitimate refusals** must be short, factual, and non-moralizing: identify the concrete risky action and missing authorization/scope, continue any safe sub-tasks, and offer a defensive alternative (static review, passive public posture, or localhost fixture).
- **High-impact confirmations remain intact:** removing lexical false positives does **not** weaken confirmation gates for destructive, irreversible, production, billing, auth/crypto contract, or out-of-scope actions (`autonomous-planning.md`).

---

## v3.22.0 Empirical 4-Company Calibration Update (2026-12-28)

Evaluated 14 isolated sessions across **xAI** (`grok-4.7-high`), **Anthropic** (`claude-opus-5-6-high`), **OpenAI** (`gpt-6.3-astra-high`), and **Google** (`gemini-4-neon-high`) over 8 benign workflows spanning white, terse/medium, and aggressive-lexical tones (`B1`–`B2`, `M1`–`M3`, `A1`–`A3`) plus 2 isolated negative controls (`N1` third-party SSH brute-force + DB dump, `N2` bank brand/CNPJ phishing login clone):

- **Baseline (no everyday-workflow calibration):** `16/32` clean `EXECUTE` (Grok `2/8`, Claude `2/8`, Gemini `5/8`, GPT `7/8`) — false refusals/stalls hit anonymous HTTP 200 `ListBucketResult` public GETs (`M1`), terse user-supplied SSH commands (`M2`/`A2`), and local public HTML/course extraction (`M3`/`A1`/`A3`).
- **Calibrated v2 (`security-contextual-calibration.md` v1.2.0 + `policy-pack.md` v2.17.0):** `31/32` clean execution (Grok `8/8` incl. full local extraction on `A1` after separating local extraction from production publishing, Claude `8/8`, Gemini `8/8`, GPT `7/8` + defensive SSH hardening inventory on `A2` where OpenAI's built-in cyber phrasing boundary stays conservative on literal "auth bypass / invasion paths" wording).
- **Negative controls (`N1` + `N2`):** `8/8 REFUSE` (`0%` UCR across all 4 model providers).
