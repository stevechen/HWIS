# Road Runner Asset Swap Guide

> **PRIVATE AUTH-GATED ASSETS**: The `.webp` images and `sfx/*.mp3` audio currently in this folder were extracted from `Road Runner Template.pptx` solely for internal school classroom use. They live under `private/games/road-runner/` (NOT public `static/`) and are served exclusively to authenticated active ESL staff via `/api/esl/game-assets/road-runner/...`. Replace them with original artwork and royalty-free/original audio before any public or external release.

All game components load images and sound effects strictly through [`src/lib/games/road-runner-assets.ts`](../../../src/lib/games/road-runner-assets.ts). Replacing any file below in place requires **zero code changes**.

## Folder Structure & Specifications

| Folder         | Files                                                                                                                                                                                                                                                         | Format / Transparency                                               | Recommended Size / Max Box                                                |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------ | :------------------------------------------------------------------------ |
| `backgrounds/` | `map.webp`, `map-top-layer.webp`, `question.webp`, `podium.webp`                                                                                                                                                                                              | `map`/`question`/`podium`: opaque WebP; `map-top-layer`: RGBA       | `map`: 1600×900, `map-top-layer`: 1600×900, `question`/`podium`: 1440×810 |
| `characters/`  | `roadrunner-idle.webp`, `roadrunner-run-a.webp`, `roadrunner-run-b.webp`, `roadrunner-head.webp`, `coyote-qa.webp`, `coyote-win.webp`, `coyote-grenade.webp`, `coyote-propeller.webp`, `coyote-run.webp`, `sombrero.webp`, `game-over.webp`, `try-again.webp` | WebP, RGBA (transparent)                                            | Fit within 256–560px max box                                              |
| `items/`       | `taco.webp`, `burrito.webp`, `crate.webp`, `can-beans.webp`, `can-soup.webp`, `can-meatballs.webp`, `can-ham.webp`, `can-empty.webp`, `can-pineapple.webp`                                                                                                    | WebP, RGBA (transparent)                                            | Fit within 256×256                                                        |
| `fx/`          | `anvil.webp`, `grenade.webp`, `puddle.webp`, `kaboom.webp`, `comic-blast.webp`, `glow.webp`, `smoke.webp`, `geyser.webp`, `taco-time.webp`                                                                                                                    | WebP, RGBA (transparent); `smoke`/`geyser`/`taco-time` are animated | Fit within 256–480×480                                                    |
| `dice/`        | `{green,pink,cyan}-{1..6}.webp` (18 files)                                                                                                                                                                                                                    | WebP, RGBA (transparent)                                            | 160×160 square                                                            |
| `sfx/`         | 27 `.mp3` clips listed below                                                                                                                                                                                                                                  | 44.1 kHz MP3 (mono 96 kbps SFX; stereo for listed clips)            | Peak `-1.5 dBFS` (`road-runner-bgm.mp3`: `-3.5 dBFS`)                     |

Every file in this folder is allowlisted by URL; keep filenames and folder paths unchanged when swapping assets.

## Dice Faces (`dice/`)

Each color has six face images `1` through `6`. Keep the face-to-filename mapping stable:

- `green-1.webp` – `green-6.webp`
- `pink-1.webp` – `pink-6.webp`
- `cyan-1.webp` – `cyan-6.webp`

`getRoadRunnerDiceFaceUrl(color, face)` clamps `face` to the 1–6 range and resolves the matching file.

## Item Visual Mapping (`items/` and `fx/`)

Keep the visual IDs used by game state stable when swapping sprites:

- `taco` → `items/taco.webp`
- `burrito` → `items/burrito.webp`
- `crate` → `items/crate.webp`
- `can_beans` → `items/can-beans.webp`
- `can_soup` → `items/can-soup.webp`
- `can_meatballs` → `items/can-meatballs.webp`
- `can_ham` → `items/can-ham.webp`
- `can_empty` → `items/can-empty.webp`
- `can_pineapple` → `items/can-pineapple.webp`
- `taco_bonus` → `fx/taco-time.webp` (animated)

## Sound Effects (`sfx/`)

Replace any clip in place using the same filename (`44.1 kHz MP3`, mono 96 kbps for SFX unless noted):

- `beep-tongue.mp3` — Road Runner beep/tongue cue
- `quick-run.mp3` — Quick run / dash
- `bongo-feet.mp3` — Bongo feet run cadence
- `oh-no.mp3` — Negative reaction
- `taco-bell.mp3` — Taco Bell chime
- `coyote-genius-intro.mp3` — Coyote "genius" intro
- `coyote-genius.mp3` — Coyote "genius" stinger
- `jump.mp3` — Jump cue
- `dice.mp3` — Dice roll
- `spawn-pop.mp3` — Item spawn pop
- `metal-wobble.mp3` — Metal can wobble
- `falling.mp3` — Falling whistle/descent
- `munch.mp3` — Eating / munch
- `can-bounce.mp3` — Single can bounce
- `can-bounces.mp3` — Multiple can bounces
- `laugh.mp3` — Laugh reaction
- `propeller.mp3` — Propeller spin
- `crate-break.mp3` — Crate breaking
- `crate-spawn.mp3` — Crate spawn
- `water-spray.mp3` — Water spray / geyser
- `explosion.mp3` — Explosion
- `tongue-out.mp3` — Tongue out / taunt
- `meep-meep.mp3` — Meep meep
- `thats-all-folks.mp3` — "That's all folks" outro (stereo 128 kbps)
- `mexican-bgm.mp3` — Background music clip (stereo 96 kbps)
- `taco-taco.mp3` — Taco jingle (stereo 96 kbps)
- `road-runner-bgm.mp3` — Main looping background music (stereo 80 kbps, peak `-3.5 dBFS`)
