# Design

The values every screen is built from. They live in `web/src/site.css`. Change both together.

## Direction

- **Concept:** a strip of numbered market messages with one missing. The home page opens on the strip and every page ends on one.
- **Qualities:** exact, blunt, legible from across a desk.
- **Avoid:** card grids, icons as decoration, a list of features beside a list of limits, any number that was not measured.
- **Signature:** the market map, drawn from the recording itself. It runs edge to edge on the home page, stands beside each sample, and grows while a market is being recorded.

## Colour

Colour carries meaning first. Bids are blue and offers are orange everywhere, and pink only ever means missing or in doubt.

| Role | Token | Value | Contrast |
|---|---|---|---|
| Text, message strip | `--ink` | `#111318` | 18.6 on white |
| Second voice | `--quiet` | `#525866` | 7.1 on white |
| Bids, main action, links | `--blue` | `#1a3fd6` | 7.7 on white |
| Pressed blue | `--blue-down` | `#0b2494` | |
| Offers | `--orange` | `#c9410b` | 4.9 on white |
| Missing or in doubt | `--pink` | `#a3004d` | 7.9 on white |
| Ground under what is missing | `--blush` | `#ffd3e4` | |
| Sound | `--green` | `#0b6b3a` | 6.6 on white |
| Hairlines | `--line` | `#d5d8e0` | |

Doubt is always striped as well as pink, so it does not depend on seeing colour.

## Type

Archivo, wide for headings, and Martian Mono for prices, times, numbers and code only.

| Role | Size |
|---|---|
| Home headline | 38 to 96 px, 6.1% of the window |
| Statement | 32 to 62 px |
| Page headline | 34 to 54 px |
| Home section | 28 to 46 px |
| Section | 28 px |
| Small heading | 20 px |
| Lead | 18 px |
| Text | 16 px |
| Labels, notes | 15 px |

## Space and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 72. Two or three pixels only between the cells of a strip.
- Page edge: 18 px or 4% of the window, whichever is larger. Content stops at 1,500 px.
- Controls are 44 px tall with 4 px corners. Bands, strips and maps have square corners and no shadow.
- Below 900 px columns stack and the strip becomes a list. Below 700 px tables lose their least useful columns.

## Motion

Motion shows what caused what, and nothing moves by itself.

- A button shrinks to 96% in 70 ms and springs back in 220 ms. Links and cells change colour in 120 ms.
- A level's bar grows or shrinks to its new size in 240 ms, so the eye can follow which one changed.
- Pointing at a market map reads the time, best offer and best bid there.
- With reduced motion, sizes change at once and colours still answer.

## Words

- Plain sentences, sentence case, no slogans and no invented users, quotes or logos.
- Samples are always called generated. A figure comes from `scripts/measure.ts` or from the recording on screen.
- A sentence that only repeats its heading is removed.
