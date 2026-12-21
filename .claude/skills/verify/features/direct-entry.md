# Direct entry

A return visit opens on the sky. The full opening does not play. The closing line is already on the lower edge.

## Sub-features

- `return-visit` lands on explore with no 「我自己看」 control.
- `closing-line` shows 「在宇宙的尽头，我们依然相伴。」.
- `replay` is still available as 「完整开场」 for a deliberate second watch.

## How to get to it (user POV)

- Open the site after a previous visit. The app remembers `mira:seen-opening`.
- On a first visit, choose 「我自己看」. The next load is a return visit.

## Driving it with Playwright

Preconditions:

- Doctor is ok at `http://127.0.0.1:5173/`.
- The browser sets `mira:seen-opening` to `1` before navigation.

- **Open the return visit.** Go to `/?quality=low`. Run `node --experimental-strip-types scripts/verify-direct-entry.ts direct-entry`. `explore-ui` is visible and `loading` is gone.
- **Confirm the opening stayed off.** `look-myself` has a count of 0.
- **Read the lower edge.** `lower-edge-closing-line` is visible and its text contains `在宇宙的尽头，我们依然相伴。`.
- **Proof.** The helper writes `test-results/verify/direct-entry.png` after those facts hold.

## Gotchas

- A first visit shows `cinematic-overlay` and `look-myself`. That is the full opening, not direct entry.
- `?quality=low` is the light scene. It does not change who owns the camera.
- Do not reuse a dev server on port 5175. That port belongs to the e2e run.
