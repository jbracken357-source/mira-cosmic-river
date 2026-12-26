# Mira Cosmic River

## Proof

`npm run validate` exits 0. It runs `scripts/inner-loop-guards.ts`, lint, `tsc --noEmit -p tsconfig.tests.json`, the production build, the unit tests, and knip.

Scene or UI work also runs the Playwright spec that covers it: `npx playwright test --project=chromium <spec>`. Reason: `npm run check` does not launch Chromium, and shader work went red on the software-GL suite twice (`541dc3f`, `85a34d8`) while the unit tests stayed green.

Do not pass `--workers` to Playwright. Reason: the guard locks `workers: 1` in `playwright.config.ts` and rejects `--workers` in CI, but it cannot see a one-off local command, one run is about 1.4 GB, and another worker makes the timing tests fail (`38d64cf`).

## Judgments

- Viewer-facing copy and ticket titles use the terms in `CONTEXT.md`. Reason: the avoid-list is the product's voice, and this loop does not rename identifiers such as `introComplete` (`src/hooks/useBinaryStar.ts:80`) or the HTML `footer` element (`src/components/UI/CinematicOverlay.tsx:531`).
- Do not reopen `docs/adr/`. Reason: ADR-0001 through ADR-0004 are closed product decisions: a daily companion, Vercel and GitHub Actions, romantic hybrid visuals, and opt-in ambient sound.
- Visual work follows `docs/visual-direction/SPEC.md`. Reason: a green build or a green end-to-end run does not replace visual acceptance.
- A ticket needs a Finish condition and Evidence before it is `ready-for-agent`. Reason: CI does not read an issue body, and a duration does not prove the work is done.
- An end-to-end assertion waits on a viewer-visible fact that stays true. Reason: CI failed three times on a phase that had already ended (`541dc3f`, `b01947e`, run `49492060887`), the guard rejects a new `waitForTimeout`, and a transient attribute with no sleep is the case this sentence covers.

## Agent skills

- Issue tracker: GitHub Issues via the `gh` CLI. See `docs/agents/issue-tracker.md`.
- Triage labels: the five canonical roles. See `docs/agents/triage-labels.md`.
- Domain docs: single-context, glossary in `CONTEXT.md`, decisions in `docs/adr/`. See `docs/agents/domain.md`.
