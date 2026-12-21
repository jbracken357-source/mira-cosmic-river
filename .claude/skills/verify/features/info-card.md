# Info card

Choosing Mira A opens a card whose first line is the relationship, not the 332-day count.

## Sub-features

- `open-mira-a` shows the card.
- `first-line` reads 「亮度一直在变。你看到的是这一晚。」.
- `close` returns focus to the star trigger.

## How to get to it (user POV)

- From explore, tab to the Mira A control and press Enter.
- A pointer can also hit the star body. The keyboard control is the stable handle.

## Driving it with Playwright

Preconditions:

- A return visit is on screen: `explore-ui` is visible and `look-myself` is absent.
- The page is `/?quality=low`.

- **Focus the star.** Focus `[data-testid="star-trigger-miraA"]` and press Enter.
- **Read the card.** `[data-testid="info-card"]` is visible. `[data-testid="info-card-first-line"]` has text `亮度一直在变。你看到的是这一晚。`.
- **Close it.** Activate `[data-testid="info-card-close"]`. The card is gone.

## Gotchas

- The star triggers are for keyboard and screen-reader entry. They are not the painted star.
- The first line must not contain `332`. The science paragraph may.
- Opening the card during the full cinematic is a different state. Start from explore.
