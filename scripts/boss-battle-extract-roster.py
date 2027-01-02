"""Extract, quantize, animate, and remap Boss Battle hero and boss sprite sheets.

Usage:
    BOSS_BATTLE_SOURCE_DIR=/path/to/sheets \\
        ~/Tools/agent-sprite-forge/.venv/bin/python scripts/boss-battle-extract-roster.py

Optional environment overrides:
    ASF_HOME        Path to the Agent Sprite Forge checkout (default: ~/Tools/agent-sprite-forge)
    ASF_SKILLS_DIR  Path to installed ASF skills (default: ~/.agents/skills)
"""

import colorsys
import json
import os
import pathlib
import shutil
import subprocess
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_ROSTER = ROOT / "temp/boss-battle-roster"
STATIC_DIR = ROOT / "static/games/boss-battle"
ASF_HOME = pathlib.Path(os.environ.get("ASF_HOME", pathlib.Path.home() / "Tools/agent-sprite-forge"))
SKILLS_HOME = pathlib.Path(os.environ.get("ASF_SKILLS_DIR", pathlib.Path.home() / ".agents/skills"))
_SKILL_PIXEL_MOTION = SKILLS_HOME / "video2dsprite/scripts/pixel_motion.py"
PIXEL_MOTION = (
    _SKILL_PIXEL_MOTION
    if _SKILL_PIXEL_MOTION.is_file()
    else ASF_HOME / "skills/video2dsprite/scripts/pixel_motion.py"
)
_VENV_PYTHON = ASF_HOME / ".venv/bin/python"
PYTHON_BIN = _VENV_PYTHON if _VENV_PYTHON.is_file() else pathlib.Path(sys.executable)
SOURCE_DIR = (
    pathlib.Path(os.environ["BOSS_BATTLE_SOURCE_DIR"])
    if "BOSS_BATTLE_SOURCE_DIR" in os.environ
    else None
)

HERO_SOURCE_FILES = {
    "lyra": "lyra_starlight_mage_sheet_1798844195660.jpg",
    "freya": "freya_sun_valkyrie_sheet_1798844198408.jpg",
    "ren": "ren_shinobi_spritesheet_v2_1798844214161.jpg",
    "kael": "kael_ranger_sheet_v2_1798844217570.jpg",
}

def chroma_key(img_rgb: Image.Image) -> Image.Image:
    arr = np.array(img_rgb.convert("RGB"), dtype=np.int16)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    # Border-connected green mask (conservative so teal/cyan survive)
    is_green = ((g > 95) & (g > r + 42) & (g > b + 42)) | (
        (g > 150) & (g > r * 1.35) & (g > b * 1.35)
    )
    labeled, _ = ndimage.label(is_green)
    border_labels = set(np.unique(labeled[0, :])) | set(np.unique(labeled[-1, :])) | set(
        np.unique(labeled[:, 0])
    ) | set(np.unique(labeled[:, -1]))
    border_labels.discard(0)
    bg = np.isin(labeled, list(border_labels))
    # Also remove pure enclosed chroma green holes (safe against Kael's teal & Ren's cyan)
    enclosed_green = (g > 175) & (r < 95) & (b < 95)
    bg = bg | enclosed_green

    alpha = np.where(bg, 0, 255).astype(np.uint8)
    # Remove green fringe spill on boundary pixels (within 2px of transparent background)
    near_bg = ndimage.binary_dilation(bg, iterations=2) & (~bg)
    spill = near_bg & (g > np.maximum(r, b) + 10)
    out = arr.copy()
    max_rb = np.maximum(r, b)
    out[..., 1] = np.where(spill, max_rb, out[..., 1])
    # Slightly darken very pale green anti-aliased edge pixels
    aa_green = near_bg & (g > max_rb + 38)
    alpha = np.where(aa_green, 0, alpha)

    rgba = np.dstack([np.clip(out, 0, 255).astype(np.uint8), alpha])
    return Image.fromarray(rgba, "RGBA")


def find_valley(profile: np.ndarray, approx: int, search_radius: int) -> int:
    lo = max(0, approx - search_radius)
    hi = min(len(profile), approx + search_radius)
    window = profile[lo:hi]
    return int(lo + np.argmin(window))


def split_2x3(im: Image.Image) -> list[Image.Image]:
    arr = np.array(im)
    solid = arr[..., 3] > 0
    row_proj = solid.sum(axis=1)
    col_proj = solid.sum(axis=0)
    h, w = solid.shape
    mid_y = find_valley(row_proj, h // 2, h // 8)
    c1 = find_valley(col_proj, w // 3, w // 10)
    c2 = find_valley(col_proj, (2 * w) // 3, w // 10)
    boxes = [
        (0, 0, c1, mid_y),
        (c1, 0, c2, mid_y),
        (c2, 0, w, mid_y),
        (0, mid_y, c1, h),
        (c1, mid_y, c2, h),
        (c2, mid_y, w, h),
    ]
    crops: list[Image.Image] = []
    for box in boxes:
        cell = np.array(im.crop(box))
        # Remove tiny JPEG specks (< 30 px)
        lbl, n = ndimage.label(cell[..., 3] > 0)
        if n > 0:
            counts = np.bincount(lbl.ravel())
            keep = counts >= 30
            keep[0] = False
            mask = keep[lbl]
            cell[..., 3] = np.where(mask, cell[..., 3], 0)
        ys, xs = np.where(cell[..., 3] > 0)
        assert len(xs) > 0, f"Empty cell for box {box}"
        cropped = cell[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        crops.append(Image.fromarray(cropped, "RGBA"))
    return crops


def quantize_shared(poses: list[Image.Image], colors: int = 44) -> list[Image.Image]:
    # Collect all opaque RGB pixels across poses to build one crisp shared palette
    pixels = []
    for p in poses:
        a = np.array(p)
        opaque = a[a[..., 3] > 0][:, :3]
        pixels.append(opaque)
    all_px = np.vstack(pixels)
    # Construct synthetic image for median-cut quantization
    side = int(np.ceil(np.sqrt(len(all_px))))
    padded = np.zeros((side * side, 3), dtype=np.uint8)
    padded[: len(all_px)] = all_px
    pal_img = Image.fromarray(padded.reshape(side, side, 3), "RGB").quantize(
        colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE
    )
    out: list[Image.Image] = []
    for p in poses:
        a = np.array(p)
        alpha = a[..., 3]
        rgb = Image.fromarray(a[..., :3], "RGB").quantize(
            palette=pal_img, dither=Image.Dither.NONE
        ).convert("RGB")
        rgba = np.dstack([np.array(rgb), alpha])
        out.append(Image.fromarray(rgba, "RGBA"))
    return out


def compute_anchor_x(im: Image.Image) -> int:
    a = np.array(im)[..., 3] > 0
    ys, xs = np.where(a)
    h = ys.max() - ys.min() + 1
    bottom_thresh = ys.max() - max(3, int(h * 0.14))
    foot_xs = xs[ys >= bottom_thresh]
    return int(round(float(np.mean(foot_xs))))


def save_webp(im: Image.Image, path: pathlib.Path) -> int:
    im.save(path, format="WEBP", lossless=True, quality=100, method=6)
    return path.stat().st_size


def remap_hsv_pixels(im: Image.Image, fn) -> Image.Image:
    arr = np.array(im.convert("RGBA"))
    h, w, _ = arr.shape
    out = arr.copy()
    for y in range(h):
        for x in range(w):
            r, g, b, a = arr[y, x]
            if a == 0:
                continue
            nr, ng, nb = fn(int(r), int(g), int(b))
            out[y, x, 0] = nr
            out[y, x, 1] = ng
            out[y, x, 2] = nb
    return Image.fromarray(out, "RGBA")


def remap_sora(r: int, g: int, b: int) -> tuple[int, int, int]:
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    if v < 0.20:
        # Warm dark outline slightly toward espresso
        return (min(255, int(r * 1.05)), int(g * 0.9), int(b * 0.85))
    # Bright amethyst/purple star gem -> blazing solar gold
    if 0.72 <= h <= 0.88 and s > 0.42 and v > 0.55:
        nr, ng, nb = colorsys.hsv_to_rgb(0.11, 0.92, min(1.0, v * 1.15))
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Indigo / royal purple robes & hat -> crimson-scarlet & fiery burnt-orange
    if 0.58 <= h <= 0.88 and s > 0.16:
        new_h = 0.018 if v < 0.52 else 0.045
        new_s = min(0.95, s * 1.18 + 0.12)
        new_v = min(1.0, v * 1.14)
        nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Silver-lavender hair (low sat, bright) -> warm golden-blonde
    if s <= 0.24 and v > 0.48:
        new_h = 0.112
        new_s = max(0.28, min(0.72, 0.72 - (v - 0.52) * 0.75))
        new_v = min(1.0, v * 1.06)
        nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    return (r, g, b)


def remap_glacius(r: int, g: int, b: int) -> tuple[int, int, int]:
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    if v < 0.15:
        # Cold midnight outline
        return (int(r * 0.72), int(g * 0.9), min(255, int(b * 1.25 + 14)))
    # Glowing amber-orange eyes, furnace cracks & rune core -> electric glacial cyan / ice-white
    if 0.01 <= h <= 0.16 and s > 0.45 and v > 0.40:
        new_h = 0.525 if v < 0.85 else 0.505
        new_s = max(0.16, s * (0.55 if v > 0.88 else 0.92))
        new_v = min(1.0, v * 1.14)
        nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Bronze/brown trim & wooden hammer shaft -> frosted silver-ice
    if 0.03 <= h <= 0.16 and s > 0.18:
        nr, ng, nb = colorsys.hsv_to_rgb(0.56, 0.25, min(0.92, v * 1.24 + 0.08))
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Charcoal/obsidian stone armor -> glacier-navy & frosted steel-blue
    nr, ng, nb = colorsys.hsv_to_rgb(0.585, min(0.45, s * 0.7 + 0.24), min(0.92, v * 1.22 + 0.06))
    return (int(nr * 255), int(ng * 255), int(nb * 255))


def remap_malakor(r: int, g: int, b: int) -> tuple[int, int, int]:
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    if v < 0.15:
        return (min(255, int(r * 0.95 + 6)), int(g * 0.65), min(255, int(b * 1.25 + 12)))
    # Glowing amber-orange eyes, furnace cracks & core -> neon magenta-crimson & violet plasma
    if 0.01 <= h <= 0.16 and s > 0.45 and v > 0.40:
        new_h = 0.875 if v > 0.78 else 0.81
        new_s = min(1.0, s * 1.08)
        new_v = min(1.0, v * 1.15)
        nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Bronze trim & shaft -> forged amethyst-silver
    if 0.03 <= h <= 0.16 and s > 0.18:
        nr, ng, nb = colorsys.hsv_to_rgb(0.765, 0.34, min(0.88, v * 1.16 + 0.05))
        return (int(nr * 255), int(ng * 255), int(nb * 255))
    # Charcoal/obsidian stone armor -> abyssal indigo-violet
    nr, ng, nb = colorsys.hsv_to_rgb(0.735, min(0.42, s * 0.7 + 0.28), max(0.08, v * 0.94 + 0.03))
    return (int(nr * 255), int(ng * 255), int(nb * 255))


def main() -> None:
    if SOURCE_DIR is None:
        raise SystemExit(
            "Missing BOSS_BATTLE_SOURCE_DIR.\n"
            "Usage: BOSS_BATTLE_SOURCE_DIR=/path/to/sheets "
            "~/Tools/agent-sprite-forge/.venv/bin/python scripts/boss-battle-extract-roster.py"
        )
    hero_sources = {
        hero_id: SOURCE_DIR / filename for hero_id, filename in HERO_SOURCE_FILES.items()
    }
    missing = [str(path) for path in hero_sources.values() if not path.is_file()]
    if missing:
        raise SystemExit(
            "Missing source sprite sheet(s):\n"
            + "\n".join(f"  - {path}" for path in missing)
            + "\nUsage: BOSS_BATTLE_SOURCE_DIR=/path/to/sheets "
            "~/Tools/agent-sprite-forge/.venv/bin/python scripts/boss-battle-extract-roster.py"
        )

    if OUT_ROSTER.exists():
        shutil.rmtree(OUT_ROSTER)
    OUT_ROSTER.mkdir(parents=True, exist_ok=True)
    STATIC_DIR.mkdir(parents=True, exist_ok=True)

    summary: dict = {"heroes": {}, "bosses": {}, "warnings": []}
    hero_masters: dict[str, Image.Image] = {}
    hero_action_poses: dict[str, list[Image.Image]] = {}

    for hero_id, src in hero_sources.items():
        raw = Image.open(src).convert("RGB")
        keyed = chroma_key(raw)
        poses_hi = split_2x3(keyed)
        # Scale uniformly so Pose 1 height = 72px (matches Aegis!)
        scale = 72.0 / poses_hi[0].height
        poses_lo: list[Image.Image] = []
        for p in poses_hi:
            nw = max(1, int(round(p.width * scale)))
            nh = max(1, int(round(p.height * scale)))
            resized = p.resize((nw, nh), Image.Resampling.BOX)
            arr = np.array(resized)
            arr[..., 3] = np.where(arr[..., 3] >= 118, 255, 0).astype(np.uint8)
            ys, xs = np.where(arr[..., 3] > 0)
            arr = arr[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
            poses_lo.append(Image.fromarray(arr, "RGBA"))

        poses_q = quantize_shared(poses_lo, colors=44)
        master = poses_q[0]
        master_png = OUT_ROSTER / f"hero-{hero_id}-master.png"
        master.save(master_png)
        hero_masters[hero_id] = master
        hero_action_poses[hero_id] = poses_q

        master_bytes = save_webp(master, STATIC_DIR / f"hero-{hero_id}-master.webp")

        # Run ASF pixel_motion.py breath on master
        breath_dir = OUT_ROSTER / f"breath-{hero_id}"
        res = subprocess.run(
            [
                str(PYTHON_BIN),
                str(PIXEL_MOTION),
                "breath",
                "--sprite",
                str(master_png),
                "--name",
                f"{hero_id}_idle",
                "--output-dir",
                str(breath_dir),
                "--key",
                "none",
                "--no-package",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        breath_json = json.loads(res.stdout.strip().splitlines()[-1])
        if breath_json.get("warnings"):
            summary["warnings"].append({f"breath-{hero_id}": breath_json["warnings"]})
        meta = json.loads((breath_dir / "motion.json").read_text())
        bfw, bfh = meta["frameSize"]
        b_frames = sorted((breath_dir / "frames").glob("*.png"))
        if not b_frames:
            b_frames = sorted((breath_dir / "clean").glob("*.png"))
        idle_sheet = Image.new("RGBA", (bfw * len(b_frames), bfh), (0, 0, 0, 0))
        for i, fp in enumerate(b_frames):
            idle_sheet.paste(Image.open(fp).convert("RGBA"), (i * bfw, 0))
        idle_bytes = save_webp(idle_sheet, STATIC_DIR / f"hero-{hero_id}-idle-sheet.webp")

        # Pack 6-pose action sheet bottom-aligned on foot anchor
        anchors = [compute_anchor_x(p) for p in poses_q]
        left_pad = max(anchors) + 2
        right_pad = max(p.width - ax for p, ax in zip(poses_q, anchors)) + 2
        afw = left_pad + right_pad
        afh = max(p.height for p in poses_q) + 2
        actions_sheet = Image.new("RGBA", (afw * 6, afh), (0, 0, 0, 0))
        for i, (p, ax) in enumerate(zip(poses_q, anchors)):
            dx = i * afw + (left_pad - ax)
            dy = afh - 1 - p.height
            actions_sheet.paste(p, (dx, dy))
        actions_bytes = save_webp(
            actions_sheet, STATIC_DIR / f"hero-{hero_id}-actions-sheet.webp"
        )

        summary["heroes"][hero_id] = {
            "master": {"url": f"/games/boss-battle/hero-{hero_id}-master.webp", "size": list(master.size), "bytes": master_bytes},
            "idle": {
                "url": f"/games/boss-battle/hero-{hero_id}-idle-sheet.webp",
                "frameSize": [bfw, bfh],
                "anchor": meta["anchor"],
                "frameCount": len(b_frames),
                "durationsMs": meta["durationsMs"],
                "bytes": idle_bytes,
            },
            "actions": {
                "url": f"/games/boss-battle/hero-{hero_id}-actions-sheet.webp",
                "frameSize": [afw, afh],
                "anchor": [left_pad, afh - 1],
                "frameCount": 6,
                "durationsMs": [100, 140, 160, 180, 180, 180],
                "bytes": actions_bytes,
            },
        }

    # Build Sora (Ember Mage) from Lyra's cleaned sheets
    sora_master = remap_hsv_pixels(hero_masters["lyra"], remap_sora)
    sora_master.save(OUT_ROSTER / "hero-sora-master.png")
    sora_master_bytes = save_webp(sora_master, STATIC_DIR / "hero-sora-master.webp")
    sora_idle = remap_hsv_pixels(
        Image.open(STATIC_DIR / "hero-lyra-idle-sheet.webp"), remap_sora
    )
    sora_idle_bytes = save_webp(sora_idle, STATIC_DIR / "hero-sora-idle-sheet.webp")
    sora_actions = remap_hsv_pixels(
        Image.open(STATIC_DIR / "hero-lyra-actions-sheet.webp"), remap_sora
    )
    sora_actions_bytes = save_webp(sora_actions, STATIC_DIR / "hero-sora-actions-sheet.webp")
    hero_masters["sora"] = sora_master
    hero_action_poses["sora"] = [remap_hsv_pixels(p, remap_sora) for p in hero_action_poses["lyra"]]
    summary["heroes"]["sora"] = {
        "master": {"url": "/games/boss-battle/hero-sora-master.webp", "size": list(sora_master.size), "bytes": sora_master_bytes},
        "idle": {**summary["heroes"]["lyra"]["idle"], "url": "/games/boss-battle/hero-sora-idle-sheet.webp", "bytes": sora_idle_bytes},
        "actions": {**summary["heroes"]["lyra"]["actions"], "url": "/games/boss-battle/hero-sora-actions-sheet.webp", "bytes": sora_actions_bytes},
    }

    # Build Glacius & Malakor from Cinderjaw's 5 WebP assets
    boss_files = [
        ("master", "boss-master.webp"),
        ("idle", "boss-idle-sheet.webp"),
        ("attack", "boss-attack-sheet.webp"),
        ("hurt", "boss-hurt-sheet.webp"),
        ("defeat", "boss-defeat-sheet.webp"),
    ]
    for boss_id, remap_fn in [("glacius", remap_glacius), ("malakor", remap_malakor)]:
        summary["bosses"][boss_id] = {}
        for kind, src_name in boss_files:
            dst_name = src_name.replace("boss-", f"boss-{boss_id}-")
            remapped = remap_hsv_pixels(Image.open(STATIC_DIR / src_name), remap_fn)
            b = save_webp(remapped, STATIC_DIR / dst_name)
            summary["bosses"][boss_id][kind] = {
                "url": f"/games/boss-battle/{dst_name}",
                "size": list(remapped.size),
                "bytes": b,
            }

    # Build visual QA contact sheet (2x crisp scaled previews on dark slate)
    hero_order = ["aegis", "lyra", "kael", "freya", "ren", "sora"]
    hero_masters["aegis"] = Image.open(STATIC_DIR / "hero-master.webp").convert("RGBA")
    cw, ch = 1520, 1180
    sheet = Image.new("RGBA", (cw, ch), (20, 24, 34, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text((24, 16), "Boss Battle Roster QA - 6 Heroes (2x) & 3 Boss Stages (2x)", fill=(253, 224, 71, 255))

    y = 54
    for hid in hero_order:
        draw.text((24, y + 60), hid.upper(), fill=(226, 232, 240, 255))
        if hid == "aegis":
            m = hero_masters["aegis"].resize((hero_masters["aegis"].width * 2, hero_masters["aegis"].height * 2), Image.Resampling.NEAREST)
            sheet.alpha_composite(m, (120, y + 150 - m.height))
            for idx, (lbl, sname) in enumerate([("STRIKE", "hero-strike-sheet.webp"), ("CRIT", "hero-crit-sheet.webp"), ("SHIELD", "hero-shield-sheet.webp")]):
                s = Image.open(STATIC_DIR / sname).convert("RGBA")
                fw = s.width // 8
                fr = s.crop((fw * 4, 0, fw * 5, s.height))
                fr2 = fr.resize((fr.width * 2, fr.height * 2), Image.Resampling.NEAREST)
                sheet.alpha_composite(fr2, (310 + idx * 230, y + 150 - fr2.height))
                draw.text((310 + idx * 230, y + 154), lbl, fill=(148, 163, 184, 255))
        else:
            for i, p in enumerate(hero_action_poses[hid]):
                p2 = p.resize((p.width * 2, p.height * 2), Image.Resampling.NEAREST)
                x = 120 + i * 225
                sheet.alpha_composite(p2, (x, y + 148 - p2.height))
        y += 162 if hid != "sora" else 172

    # Bottom row: 3 Bosses (master + slam frame 5)
    by = 1005
    for idx, (bid, mname, aname) in enumerate([
        ("CINDERJAW", "boss-master.webp", "boss-attack-sheet.webp"),
        ("GLACIUS", "boss-glacius-master.webp", "boss-glacius-attack-sheet.webp"),
        ("MALAKOR", "boss-malakor-master.webp", "boss-malakor-attack-sheet.webp"),
    ]):
        bx = 40 + idx * 490
        draw.text((bx, by - 22), bid, fill=(253, 224, 71, 255))
        bm = Image.open(STATIC_DIR / mname).convert("RGBA")
        bm2 = bm.resize((bm.width * 2 - 20, bm.height * 2 - 20), Image.Resampling.NEAREST)
        sheet.alpha_composite(bm2, (bx, by + 165 - bm2.height))
        ba = Image.open(STATIC_DIR / aname).convert("RGBA")
        bfw = ba.width // 8
        bf = ba.crop((bfw * 5, 0, bfw * 6, ba.height))
        bf2 = bf.resize((bf.width * 2 - 40, bf.height * 2 - 40), Image.Resampling.NEAREST)
        sheet.alpha_composite(bf2, (bx + 190, by + 165 - bf2.height))

    contact_path = OUT_ROSTER / "contact-sheet.png"
    sheet.save(contact_path)
    (OUT_ROSTER / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))
    print("CONTACT_SHEET:", contact_path)


if __name__ == "__main__":
    main()
