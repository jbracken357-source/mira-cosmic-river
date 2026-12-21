# Ambient sound

The sky is silent until the viewer turns sound on. The button's words are the real state.

## Sub-features

- `silent-start` shows `点按开启环境音` and `aria-pressed` is false.
- `turn-on` leaves the silent label.
- `turn-off` returns to the silent label and does not start again by itself.

## How to get to it (user POV)

- On explore, the top bar has the ambient control from the first look.
- Choose it once to ask for sound. Choose it again to turn sound off.

## Driving it with Playwright

Preconditions:

- A return visit is on screen.
- `localStorage` has no `mira:ambient-sound` key.
- The page is `/?quality=low`.

- **Read the resting label.** `[data-testid="ambient-toggle"]` is visible and its text is `点按开启环境音`.
- **Ask for sound.** Activate that button. The text is no longer `点按开启环境音`. A browser may stop on `正在开启环境音…` until a gesture settles.
- **Turn it off.** Activate the button again. The text is `点按开启环境音`.

## Gotchas

- A remembered `mira:ambient-sound` value of `1` does not mean sound is playing. The browser can still be waiting for a gesture.
- Do not assert `playing` unless the button's `data-ambient-phase` attribute is `playing`.
- The compact English labels (`Tap for sound`) appear only on a narrow English bar. This recipe is the Chinese wide bar.
