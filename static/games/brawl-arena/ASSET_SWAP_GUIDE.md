# Brawl Arena Asset Swap Guide

> **TEMPORARY TEST ASSETS**: The `.webp` images currently in this folder were extracted from `Brawl Stars Template copy.pptx` solely for internal classroom testing. Replace them with original AI-generated artwork before any external or production release.

All game components load images strictly through [`src/lib/games/brawl-assets.ts`](../../../src/lib/games/brawl-assets.ts). Replacing any file below in place requires **zero code changes**.

## Folder Structure & Specifications

| Folder | Files | Format / Transparency | Recommended Max Size |
| :--- | :--- | :--- | :--- |
| `brand/` | `logo.webp`, `wordmark.webp` | WebP, RGBA (transparent) | `logo`: 360×360, `wordmark`: 480×270 |
| `mascots/` | `mascot-01.webp` – `mascot-13.webp` | WebP, RGBA (transparent portrait) | 256×256 square |
| `backgrounds/` | `board.webp`, `podium.webp`, `question-01.webp` – `question-06.webp`, `minigame-{mystery,wheel,minesweeper,soccer,bounty,fishing,basketball,stones}.webp` | WebP, opaque 16:9 | 1440×810 |
| `tiles/` | `badge-01.webp` – `badge-16.webp` | WebP, RGBA (transparent shield/emblem) | 160×160 square |
| `sprites/` | Rewards, boxes, bombs, sports balls, fishing items, stones (`stone-01`–`stone-05`), explosions (`explosion-green`, `explosion-fire`), reactions (`cry-pin`, `cry-spike`), `burnt-mark` | WebP, RGBA (transparent) | 256×256 (`explosion-*`: 384×384) |
| `sprites/` | `poster-01.webp` – `poster-07.webp` | WebP, opaque 16:9 card | 440×248 |

## Mascot ID Mapping

Keep the 13 mascot IDs stable when swapping art so saved sessions and presets continue working:

- `mascot-01.webp` → `blaze`
- `mascot-02.webp` → `nova`
- `mascot-03.webp` → `pip`
- `mascot-04.webp` → `volt`
- `mascot-05.webp` → `roxy`
- `mascot-06.webp` → `rex`
- `mascot-07.webp` → `tank`
- `mascot-08.webp` → `koi`
- `mascot-09.webp` → `jinx`
- `mascot-10.webp` → `rocket`
- `mascot-11.webp` → `milo`
- `mascot-12.webp` → `echo`
- `mascot-13.webp` → `zest`
