# Brawl Arena Asset Swap Guide

> **PRIVATE AUTH-GATED ASSETS**: The `.webp` images and `sfx/*.mp3` sound effects currently in this folder were extracted from `Brawl Stars Template copy.pptx` solely for internal school classroom use. They live under `private/games/brawl-arena/` (NOT public `static/`) and are served exclusively to authenticated active ESL staff via `/api/esl/game-assets/brawl-arena/...`. Replace them with original artwork and royalty-free/original audio before any public or external release.

All game components load images and sound effects strictly through [`src/lib/games/brawl-assets.ts`](../../../src/lib/games/brawl-assets.ts). Replacing any file below in place requires **zero code changes**.

## Folder Structure & Specifications

| Folder         | Files                                                                                                                                                                                  | Format / Transparency                                          | Recommended Max Size                       |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :----------------------------------------- |
| `brand/`       | `logo.webp`, `wordmark.webp`                                                                                                                                                           | WebP, RGBA (transparent)                                       | `logo`: 360×360, `wordmark`: 480×270       |
| `mascots/`     | `mascot-01.webp` – `mascot-13.webp`                                                                                                                                                    | WebP, RGBA (transparent portrait)                              | 256×256 square                             |
| `backgrounds/` | `board.webp`, `podium.webp`, `question-01.webp` – `question-06.webp`, `minigame-{mystery,wheel,minesweeper,soccer,bounty,fishing,basketball,stones}.webp`                              | WebP, opaque 16:9                                              | 1440×810                                   |
| `tiles/`       | `badge-01.webp` – `badge-16.webp`                                                                                                                                                      | WebP, RGBA (transparent shield/emblem)                         | 160×160 square                             |
| `sprites/`     | Rewards, boxes, bombs, sports balls, fishing items, stones (`stone-01`–`stone-05`), explosions (`explosion-green`, `explosion-fire`), reactions (`cry-pin`, `cry-spike`), `burnt-mark` | WebP, RGBA (transparent)                                       | 256×256 (`explosion-*`: 384×384)           |
| `sprites/`     | `poster-01.webp` – `poster-07.webp`                                                                                                                                                    | WebP, opaque 16:9 card                                         | 440×248                                    |
| `sfx/`         | 21 `.mp3` clips listed below                                                                                                                                                           | 44.1 kHz MP3 (mono 96 kbps SFX; stereo 128 kbps `victory.mp3`) | Peak `-1.5 dBFS` (`swap.mp3`: `-3.5 dBFS`) |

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

## Sound Effects (`sfx/`)

Replace any clip in place using the same filename (`44.1 kHz MP3`, mono 96 kbps for SFX / stereo 128 kbps for `victory.mp3`):

- `tile.mp3` — Board tile selection
- `correct.mp3` — Correct answer chime
- `wrong.mp3` — Wrong answer buzz
- `miss.mp3` — Soccer shot miss / saved follow-up
- `tick.mp3` — Short UI/wheel tick cue
- `wheel-spin.mp3` — Spin the Wheel rotation (~2.4s to match CSS spin)
- `reward.mp3` — Positive reward / gem pickup
- `bomb.mp3` — Negative point penalty / bomb
- `lose-all.mp3` — Mystery Box "Lose All Points" stinger
- `mine-blast.mp3` — Minesweeper bomb blast
- `stone-trap.mp3` — Stepping Stones trap crumble
- `swap.mp3` — Switch Points warp
- `timer-warn.mp3` — 5-second countdown warning ping
- `victory.mp3` — Podium victory fanfare (~5.5s stereo fade-out)
- `splash.mp3` — Fishing line splash
- `kick.mp3` — Soccer ball kick
- `goal.mp3` — Soccer goal celebration follow-up
- `swish.mp3` — Basketball made shot swish
- `rim-out.mp3` — Basketball missed shot bounce
- `hop.mp3` — Stepping Stones safe hop
- `poster-flip.mp3` — Bounty poster reveal whoosh
