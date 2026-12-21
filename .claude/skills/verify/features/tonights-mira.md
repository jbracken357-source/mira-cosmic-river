# Tonight's Mira

The save control appears after the viewer's first zoom or drag. Opening it locks the frame that was on screen at the press.

## Sub-features

- `graduate` shows `tonight-save` after one wheel on the canvas.
- `open-panel` shows `tonight-panel`.
- `locked-frame` keeps the preview on that press. Changing the date toggle does not take a new picture.

## How to get to it (user POV)

- On a return visit, scroll the wheel over the sky once.
- Choose 「今晚的 Mira」.

## Driving it with Playwright

Preconditions:

- A return visit is on screen and the canvas has a `data-camera-pose` value.
- The page is `/?quality=low`.

- **Zoom once.** Move the pointer to the center of `canvas` and send `mouse.wheel(0, 120)`.
- **See the control.** `[data-testid="tonight-save"]` is visible. Its accessible name is `今晚的 Mira`.
- **Open the panel.** Activate that control. `[data-testid="tonight-panel"]` is visible.

## Gotchas

- Before the first zoom or drag, `tonight-save` is not in the top bar. A press on the bar itself does not graduate it.
- The wheel has to land on the canvas, not on a control.
- Do not treat a second press after export finishes as a stacked save. Wait until the panel is showing the first press.
