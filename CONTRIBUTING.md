# Contributing to start-vibing-stacks

This repository builds the `start-vibing-stacks` CLI (`npx --yes start-vibing-stacks@latest`). Keep PRs focused, tested, and faithful to the repository invariants below.

## Local Development

**Requirements:** Node.js `>= 20.17.0` (CI runs Node 24 on Ubuntu, macOS, and Windows).

```bash
git clone https://github.com/0x57-1/start-vibing-stacks.git
cd start-vibing-stacks
npm ci
npm run build                         # TypeScript strict compile -> dist/
npm test                              # 13 offline test suites
node scripts/check-npm-package.mjs    # Fail-closed npm tarball & secret gate
```

- Run the CLI from source with `npm run dev` (`tsx src/index.ts`).
- Smoke-test generated output in a throwaway directory:
  ```bash
  mkdir -p /tmp/svs-test && cd /tmp/svs-test && npm init -y
  node /path/to/start-vibing-stacks/dist/index.js
  ```
- If you edit `stacks/rust/` or `scripts/check-rust-snippets.mjs`, run `node scripts/check-rust-snippets.mjs --require` (requires stable `rustfmt` + `clippy`).

## Adding or Updating a Skill

1. **Choose the right scope**
   - `stacks/_shared/skills/<slug>/SKILL.md` — loads in every project; **must be polyglot** with multi-language examples.
   - `stacks/<stack>/skills/<slug>/SKILL.md` — loads for one stack (`php`, `nodejs`, `python`, `rust`, `react-native`, `ios`, `android`, `macos`).
   - `stacks/frontend/<fe>/skills/<slug>/SKILL.md` — loads for a frontend track (`react`, `angular`, `vue`, `svelte`, `react-api`, `react-inertia`).

2. **Required YAML frontmatter**
   ```yaml
   ---
   name: my-skill-slug
   description: Narrow, specific trigger describing exact tools/problems and when to load this skill.
   version: 1.0.0
   ---
   ```
   - Keep `description:` narrow — it is the runtime auto-load trigger.
   - Always set or bump a valid semver `version:` so `svs migrate` detects upgrades.

3. **Content & licensing rules**
   - Write **MIT-clean original prose**. Never copy non-MIT third-party skill text; if bundling an MIT upstream, include its license and commit SHA.
   - Do not duplicate topics owned by an existing skill — cross-reference it instead.
   - Keep `SKILL.md` lean (`<= 20 KB`; place long reference material in companion files inside the same skill folder).

4. **Wire across targets & tests**
   - Register the slug in `stacks/<stack>/stack.json` (and shared-skill wiring in `src/setup.ts` / `src/migrate.ts` when shared across stacks without duplicating folders).
   - Add on-demand routing rules in `stacks/_shared/hooks/prompt-router.ts` (bump `// @sv-version:` and add positive + wrong-stack tests in `test/prompt-router.test.ts`).
   - Update curated lists in `src/targets/grok-skills.ts` and bump target pack versions (`grok-skills.ts`, `agents-skills.ts`, `kimi-skills.ts`) when curated sets change so `migrate --apply` refreshes all 5 targets.

## Repository Invariants (Checked in CI)

- **Hook paths:** every generated hook command must use `$CLAUDE_PROJECT_DIR` (never relative paths).
- **No machine paths or secrets:** never hardcode `/Users/...` or `/home/...` paths, tokens, or `.env` values (`check-npm-package.mjs` rejects them).
- **Never edit or commit `dist/`:** it is gitignored and built automatically on release via `prepublishOnly`.
- **Keep root `CLAUDE.md` `<= 20 KB`:** check with `wc -c -l CLAUDE.md`.
- **Do not bump `package.json` `version` in PRs:** pushing a version bump to `main` triggers `.github/workflows/auto-release.yml` to tag and publish to npm.

## High-Value Contributions

- Reproducible bug fixes in harness hooks, MCP config export, or cross-CLI wake transports (`_wake.ts`, `svs-bridge.mjs`, `svs-mcp.mjs`).
- Stack/framework detection improvements (`src/detector.ts`) and offline `svs doctor` checks (`src/doctor.ts`).
- Narrow, high-signal stack skills with regression tests in `test/prompt-router.test.ts` and `test/setup-migrate.test.ts`.

## Issues, Discussions & Security

- **Bugs:** open a [GitHub Issue](https://github.com/0x57-1/start-vibing-stacks/issues) with OS, Node version, stack, target CLI/IDE, command run, and `svs doctor --json` output when relevant.
- **New stacks, targets, or workflow ideas:** start a thread in [GitHub Discussions](https://github.com/0x57-1/start-vibing-stacks/discussions) before opening a large PR.
- **Security reports:** do **not** file a public issue — follow [`SECURITY.md`](SECURITY.md).
