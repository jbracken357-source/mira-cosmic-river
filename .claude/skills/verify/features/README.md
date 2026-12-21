# Mira Cosmic River verification map

Read this index, then the feature file. The dev server is `http://127.0.0.1:5173`, started with `npm run dev:verify`.

## Baseline preconditions

- Doctor reports `doctor ok http://127.0.0.1:5173/`.
- The server is the one this run started. Port 5175 belongs to the e2e suite.
- A return visit has `localStorage['mira:seen-opening'] = '1'` before the first load.
- `?quality=low` keeps the scene light enough for software rendering.

## Driving conventions

- Prefer `data-testid` handles. The commands below use Playwright locators on those handles.
- A wheel on the canvas is the viewer's first drag or zoom. Presses on the top bar do not count.
- Do not call `page.waitForTimeout`.

## Proof and skip reporting

- Capture the action and the state after it. A screenshot of a loading veil is not proof.
- Write shots under `test-results/verify/`. Cleanup does not delete them.
- If a path cannot be reached, report the command and the missing precondition. Do not mark a different path as that feature.

## Feature entry contract

Each feature file has an H1, one paragraph, then four H2 sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with Playwright`, `Gotchas`.

## Features

- [Direct entry](./direct-entry.md) is the return visit that skips the full opening.
- [Info card](./info-card.md) opens the relationship line for Mira A.
- [Tonight's Mira](./tonights-mira.md) locks the current view after the first zoom.
- [Ambient sound](./ambient-sound.md) stays silent until the viewer turns it on.
