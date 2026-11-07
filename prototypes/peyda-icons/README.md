# PROTOTYPE (throwaway): Peyda icon set

Answers "What does the Peyda icon set (PWA icons, favicon, badge) look like?" (GitHub #430, map #422).
Never merged. The build slice regenerates production assets; it does not copy these files.

- `peyda-icons-prototype.html`: self-contained context sheet, `?variant=A|B|C|D`, ←/→ to switch.
- `gen.py`: generator (Pillow). `python3 gen.py docs/brand/peyda-logo-2000.webp <outdir>` from the repo root.
- `variant-B/`: the chosen variant's generated files.

Verdict (owner, 2026-11-07): **variant B**: full art on a cream tile for app icons, the 8-point star for favicon and badge.
