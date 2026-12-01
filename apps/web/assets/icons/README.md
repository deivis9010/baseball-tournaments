# App icons (sources)

Provisional, own artwork for Pokbol: a shield with two crossed bats and a ball, in navy `#12284c`,
green `#1e7b45` and gold `#f2b705`. It is not any league's logo. To replace it, overwrite the files
listed below in `public/` with the same names and sizes; `test/pwa-manifest.spec.ts` checks them.

| Source              | Output in `public/`                                                 |
| ------------------- | ------------------------------------------------------------------- |
| `icon.svg`          | `icons/icon-192.png`, `icons/icon-512.png` (transparent background) |
| `icon-maskable.svg` | `icons/icon-maskable-512.png`, `apple-touch-icon.png` (180, opaque) |
| —                   | `favicon.svg` is its own source (simplified for 16–32 px)           |

The maskable variant has a full-bleed background and keeps the artwork inside the central 80 % safe zone.

## Rasterizing without extra dependencies

The PNGs were produced with headless Chrome (Edge works the same with `msedge`). For each output, make an
HTML page whose only content is `<img src="file:///…/icon.svg">` sized to the target (for example
`width:192px;height:192px`) with `margin:0` and a transparent or navy background, then run:

```bash
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 \
  --default-background-color=00000000 --window-size=192,192 \
  --screenshot=icon-192.png file:///path/to/page.html
```
