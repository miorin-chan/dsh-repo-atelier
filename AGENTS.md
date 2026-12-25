# Agent Guidelines

Bundle-specific rules for `@miorin/dsh-repo-atelier`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, `plugins/AGENTS.md`, and `.agents/skills/`.

## Scope

This plugin is the thin DSH adapter for Repo Atelier (`@miorin/repo-atelier`, `packages/repo-atelier` in the workspace).
The panel’s experience, engine, and UI belong to that repository: read its `DESIGN.md`
and `IMPLEMENTATION.md` and change panel behavior there.
This repository owns only the host port, turn tracking, registration, and DSH entry points (sidebar tab,
guide card, turn-tail banner, and shortcuts).
When the implementation falls short of the product design, record the gap and propose a fix;
changing a product goal needs user authorization.

## Documentation and locales

- Read [DESIGN.md](DESIGN.md) before changing product behavior, and index implementation notes
  and verification records in [docs/README.md](docs/README.md).
- Write design and development documents in Chinese.
  [IMPLEMENTATION.md](IMPLEMENTATION.md) covers the host port, registration, client seams, and build.
- [TODO.md](TODO.md) and task records hold status, plans, and debugging notes;
  give each task a scope and completion criteria.
- Screenshots are defined in `scripts/shots.mts`; refresh them with `npx @miorin/dsh-plugin-shots --write`.

## Structure and boundaries

- The build bundles the package into `lib/repo-atelier.js` through [src/lib/repo-atelier.ts](src/lib/repo-atelier.ts).
  After changing Repo Atelier, run `npm run build` in that package and then rebuild this plugin.
- Import DSH packages as types only, with service declarations collected in [src/dsh.d.ts](src/dsh.d.ts).
  The one runtime exception is the client entry’s optional `try/catch` read of `@deepseek-ai/dsh-client-ui-primitives`
  from the host module table; without it, the panel uses its own primitives.
- Name things by what callers care about: one meaning per word within a module,
  the same word for the same meaning across modules, and transitional states after the event they wait for.
  Keep the original spelling of Git, Jujutsu, and other external protocol fields and terms.

## Build, check, and format

- Tests that rely on real file events are skipped, with the reason,
  where files cannot be watched (such as the Claude Code sandbox).
  Run them outside the sandbox after changing watcher code.
- Test installing, upgrading, and removing with `dsh plugin` under a fake `DSH_HOME`, never on a real profile.
- For checks in a running DSH, follow “新会话从这里开始” in [TODO.md](TODO.md)
  to prepare the fixture repository and disposable profile.
  Confirm that the panel shows the fixture repository before any write, and restore temporary state
  and test viewports afterwards.
- Keep the development source, the profile’s `link:` installation, and the running app separate.
