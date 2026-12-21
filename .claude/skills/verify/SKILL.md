---
name: verify
description: Drive Mira Cosmic River in a local browser and prove one viewer-facing path. Use when a change needs a real session on the dev server, not only unit tests.
---

# Verify Mira Cosmic River

The surface is the local web app. Playwright is the harness. `npm run check` does not launch Chromium. This skill does, on port 5173, so it does not share the e2e server on port 5175.

## Launch

From the repo root:

```text
npm run dev:verify
```

That script is `vite --port 5173 --strictPort --host 127.0.0.1`. Ready when `http://127.0.0.1:5173/` returns HTML whose title is `Mira Cosmic River`. `--strictPort` exits if 5173 is taken. Do not let Vite move to 5174. Do not point this skill at port 5175. On PowerShell, `npm run dev -- --port 5173` does not forward those flags.

Record the process id you started. A second verify session needs its own port and its own browser. Do not drive a server you did not start.

## Doctor

```text
node --experimental-strip-types scripts/verify-direct-entry.ts doctor
```

Pass: stdout is `doctor ok http://127.0.0.1:5173/`. Fail: the process exits 1 and names the reason. A pass means this URL is serving this app. If you did not start that process, stop.

## Drive

One mapped feature is enough for a proof. Direct entry is the one this helper runs:

```text
node --experimental-strip-types scripts/verify-direct-entry.ts direct-entry
```

It sets `mira:seen-opening` the way a return visit already has, opens `/?quality=low`, and waits until the explore UI is on screen, the loading veil is gone, 「我自己看」 is absent, and the closing line reads 「在宇宙的尽头，我们依然相伴。」. `?quality=low` is the same light scene the e2e suite uses when the machine has no GPU. The handles are `data-testid` values: `explore-ui`, `look-myself`, `lower-edge-closing-line`.

The other features in `features/` are driven the same way: a return visit, then the action in that file. Do not invent selectors.

## Evidence

The helper writes `test-results/verify/direct-entry.png` and prints `direct entry ok` plus that path. The picture is the explore screen after the return visit, not a shot taken before the UI is visible. `test-results/` is gitignored. Leave the picture in place after cleanup.

## Cleanup

Stop the dev server process id you recorded. On Windows: `Stop-Process -Id <pid>`. Do not stop every `node` process. Cleanup does not delete `test-results/verify/`.

## Helpers

`scripts/verify-direct-entry.ts` is the doctor and the direct-entry drive. Invoke it with the two commands above.
