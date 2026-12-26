# AUCTIFEX Global theme rules (W.F 72)

Users can change colours, font, roundness and text size (Menu → Theme & colours). `theme.js` writes CSS variables onto `:root`; every screen must read them.

## Use these, never hard-code
| Need | Variable |
|---|---|
| Page / card / raised card | `--bg` / `--card` / `--card-2` |
| Text / muted text | `--text` / `--muted` |
| Borders | `--line` |
| Buttons and highlights | `--accent`, `--accent-hi`, `--accent-lo`, text on them `--on-accent` |
| Light accent wash / hover | `--tint` / `--soft` |
| Status | `--success` `--danger` `--amber` |
| Shape | `--radius` (cards), `--r-sm`, `--r-xs` |
| Font | `--font` (inherit it; do not set font-family) |
| Shadow | `--shadow` |

## Rules for every new feature
1. No hex or rgb colours, font-family or fixed radii in new CSS. Use the variables above.
2. Use `.primary-btn`, `.secondary-btn`, `.message`, cards and inputs that already exist.
3. Before pushing, view the new screen in a dark preset (Silver) and a light one (Snow).
4. Bump the `?v=` numbers and the service worker cache when files change.
