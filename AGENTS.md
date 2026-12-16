# Mira Cosmic River

## Done

- Match CI: `npm run lint`, `npx tsc --noEmit -p tsconfig.tests.json`, `npm run build`, and `npm run test:unit`. All exit 0.
- Do not raise Playwright `--workers`.
- Merge only when CI is green.

## Rules

- Use the `CONTEXT.md` vocabulary in UI copy, identifiers, tests, and docs.
- Do not reopen decisions in `docs/adr/` (e.g. ADR-0002: Vercel + GitHub Actions; CloudBase deferred).
- Follow `docs/visual-direction/SPEC.md` for visual work.

## Agent skills

### Issue tracker

GitHub Issues via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glossary in `CONTEXT.md`, decisions in `docs/adr/`. See `docs/agents/domain.md`.

## Agent workflow rules

- Every ticket carries a Finish condition (the command or check that proves the work is done) and Evidence (a screenshot, a recording, or test output). A ticket without them is not `ready-for-agent`.
