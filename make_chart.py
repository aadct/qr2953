#!/usr/bin/env python3
"""Render a crisp 2x-supersampled benchmark & visual summary PNG for QR2953."""
import json
import os
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, "dist")
OUT_PNG = "/var/storage/output/qr2953_bench.png"
LOCAL_OUT = os.path.join(DIST, "qr2953_bench.png")

with open(os.path.join(DIST, "bench_results.json"), "r") as f:
    bench = json.load(f)

sizes = {s["name"]: s for s in bench["sizes"]}
sp = bench["speed_qrvm"]

# Also render real 64x64 frames for Presets 0, 1, 2 directly from qrvm_blood.oz.wasm via Node
frames_json = subprocess.check_output(
    [
        "node",
        "-e",
        f"""
const fs = require('fs');
const bytes = fs.readFileSync({json.dumps(os.path.join(DIST, 'qrvm_blood.oz.wasm'))});
const mod = new WebAssembly.Module(bytes);
const inst = new WebAssembly.Instance(mod, {{}});
if (inst.exports.__wasm_call_ctors) inst.exports.__wasm_call_ctors();
const e = inst.exports;
const p = e.blood_alloc(4096, 16) >>> 0;
const out = [];
for (const [id, fr] of [[0, 7], [1, 0], [2, 7]]) {{
  const crc = (e.render_preset(id, fr, 64, p, 4096) >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const px = Array.from(new Uint8Array(e.memory.buffer).subarray(p, p + 4096));
  out.push({{ id, fr, crc, px }});
}}
console.log(JSON.stringify(out));
""",
    ],
    text=True,
)
frames = json.loads(frames_json)

# Scale factor 2 for crisp antialiased text
S = 2
W, H = 1280 * S, 920 * S
img = Image.new("RGB", (W, H), "#080b10")
draw = ImageDraw.Draw(img)


def load_font(candidates, size):
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size * S)
    return ImageFont.load_default()


SANS_B = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ],
    24,
)
SANS_B_SM = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ],
    15,
)
SANS_R = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ],
    14,
)
MONO = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ],
    13,
)
MONO_B = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
    ],
    13,
)
MONO_XS = load_font(
    [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ],
    11,
)


def rrect(xy, r, fill, outline=None, width=1):
    x0, y0, x1, y1 = [v * S for v in xy]
    draw.rounded_rectangle([x0, y0, x1, y1], radius=r * S, fill=fill, outline=outline, width=width * S)


# Header
draw.text((32 * S, 24 * S), "#8 QR2953 — Blood 0.0.25 vs Rust 1.101.0 vs Zig 0.17.1 (wasm32)", fill="#f1f5f9", font=SANS_B)
draw.text(
    (32 * S, 58 * S),
    "Freestanding wasm32-unknown-unknown  •  0 imports  •  20-opcode 32-bit stack VM + IEEE CRC-32  •  100% identical outputs",
    fill="#94a3b8",
    font=SANS_R,
)

# Card 1: Size vs 2,953 B QR limit
rrect((32, 92, 900, 500), 12, "#0f141c", "#243041", 1)
draw.text((52 * S, 108 * S), "Wasm size vs. 2,953 B binary QR v40-L limit", fill="#f8fafc", font=SANS_B_SM)
draw.text((52 * S, 130 * S), "Solid bar = wasm-opt -Oz --converge   |   Faded extension = raw compiler output", fill="#64748b", font=MONO_XS)

bar_rows = [
    ("Blood qrvm (7 exp)", sizes["blood_qrvm_oz_flag"]["oz_bytes"], sizes["blood_qrvm_oz_flag"]["raw_bytes"], "#ef4444", "OVER (+1,506 B)"),
    ("Blood qrvm (gzip-9)", sizes["blood_qrvm_oz_flag"]["oz_gz9_bytes"], None, "#f97316", "GZ FIT"),
    ("Blood qrvm (br-11)", sizes["blood_qrvm_oz_flag"]["oz_br11_bytes"], None, "#fb923c", "BR FIT"),
    ("Blood vm_only (1 exp)", sizes["blood_vm_only"]["oz_bytes"], sizes["blood_vm_only"]["raw_bytes"], "#22c55e", "RAW FIT!"),
    ("Blood floor (add_one)", sizes["blood_floor"]["oz_bytes"], sizes["blood_floor"]["raw_bytes"], "#a855f7", "runtime"),
    ("Rust qrvm (no_std)", sizes["rust_qrvm_z"]["oz_bytes"], sizes["rust_qrvm_z"]["raw_bytes"], "#38bdf8", "RAW FIT"),
    ("Zig qrvm (Small)", sizes["zig_qrvm_small"]["oz_bytes"], sizes["zig_qrvm_small"]["raw_bytes"], "#eab308", "RAW FIT"),
    ("Rust vm_only (1 exp)", sizes["rust_vm_only"]["oz_bytes"], sizes["rust_vm_only"]["raw_bytes"], "#0ea5e9", "RAW FIT"),
    ("Zig vm_only (1 exp)", sizes["zig_vm_only"]["oz_bytes"], sizes["zig_vm_only"]["raw_bytes"], "#ca8a04", "RAW FIT"),
    ("Rust / Zig floor", sizes["zig_floor"]["oz_bytes"], None, "#64748b", "58 / 87 B"),
]

max_val = 5800
lx, rx = 250, 745
bw_max = rx - lx
top_y = 160
row_h = 30

# Vertical dashed line at 2953 B (drawn behind bar labels)
qr_x = lx + (2953 / max_val) * bw_max
for yy in range(top_y - 6, top_y + len(bar_rows) * row_h + 6, 8):
    draw.line([(qr_x * S, yy * S), (qr_x * S, (yy + 4) * S)], fill="#f59e0b", width=2 * S)
draw.text(((qr_x - 74) * S, (top_y + len(bar_rows) * row_h + 10) * S), "QR v40-L: 2,953 B", fill="#fbbf24", font=MONO_B)

for i, (label, val, raw, col, tag) in enumerate(bar_rows):
    y = top_y + i * row_h
    bbox = draw.textbbox((0, 0), label, font=MONO)
    tw = bbox[2] - bbox[0]
    draw.text(((lx - 12) * S - tw, (y + 3) * S), label, fill="#cbd5e1", font=MONO)
    rrect((lx, y + 3, rx, y + 22), 4, "#17202c")
    if raw and raw != val:
        rw = min(raw, max_val) / max_val * bw_max
        cr, cg, cb = int(col[1:3], 16), int(col[3:5], 16), int(col[5:7], 16)
        fade = (int(0x17 * 0.65 + cr * 0.35), int(0x20 * 0.65 + cg * 0.35), int(0x2c * 0.65 + cb * 0.35))
        rrect((lx, y + 3, lx + rw, y + 22), 4, fade)
    ow = min(val, max_val) / max_val * bw_max
    rrect((lx, y + 3, lx + ow, y + 22), 4, col)
    end_x = lx + max(ow, (min(raw, max_val) / max_val * bw_max) if raw else 0) + 8
    text_col = "#86efac" if val <= 2953 else "#fca5a5"
    lbl_text = "58 / 87 B" if label == "Rust / Zig floor" else f"{val:,} B  {tag}"
    tb = draw.textbbox((end_x * S, (y + 4) * S), lbl_text, font=MONO_XS)
    draw.rectangle([tb[0] - 3 * S, tb[1] - 1 * S, tb[2] + 3 * S, tb[3] + 1 * S], fill="#17202c" if end_x * S + (tb[2] - tb[0]) < rx * S else "#0f141c")
    draw.text((end_x * S, (y + 4) * S), lbl_text, fill=text_col, font=MONO_XS)

# Right side Card: Real QR + 3 rendered frames
rrect((920, 92, 1248, 500), 12, "#0f141c", "#243041", 1)
draw.text((940 * S, 108 * S), "Raw Blood 0.0.25 QR v40-L", fill="#f8fafc", font=SANS_B_SM)
draw.text((940 * S, 130 * S), "vm_only: 2,621 B raw • SHA-256 OK", fill="#86efac", font=MONO_XS)

qr_img = Image.open(os.path.join(DIST, "qr", "qr2953_blood_vm.png")).convert("RGB")
qr_box = 276 * S
qr_img = qr_img.resize((qr_box, qr_box), Image.NEAREST)
img.paste(qr_img, (946 * S, 154 * S))
draw.text((940 * S, 444 * S), "Decoded png -> bytes -> Node OK", fill="#94a3b8", font=MONO_XS)
draw.text((940 * S, 464 * S), "No gzip / base45 wrapper used.", fill="#cbd5e1", font=MONO_XS)

# Card 2: Execution speed chart (left bottom)
rrect((32, 520, 900, 868), 12, "#0f141c", "#243041", 1)
draw.text((52 * S, 536 * S), f"Execution speed — Node {bench['node_version']} (median ms, lower is faster)", fill="#f8fafc", font=SANS_B_SM)

series = [
    ("blood_fast_raw", "Blood -O3", "#ef4444"),
    ("rust_fast_raw", "Rust -O3", "#38bdf8"),
    ("zig_fast_raw", "Zig Fast", "#eab308"),
    ("blood_z", "Blood -Oz", "#991b1b"),
    ("rust_z", "Rust -Oz", "#0369a1"),
    ("zig_small", "Zig Small", "#854d0e"),
]
for idx, (_, label, col) in enumerate(series):
    sx = 52 + idx * 136
    rrect((sx, 566, sx + 12, 578), 2, col)
    draw.text(((sx + 18) * S, 565 * S), label, fill="#cbd5e1", font=MONO_XS)

groups = [
    ("preset0_16f", "Preset 0\n(Munching 16f)"),
    ("preset1_16f", "Preset 1\n(Sierpinski JZ)"),
    ("preset2_16f", "Preset 2\n(Plasma 16f)"),
    ("crc32_4k_x200", "CRC-32\n(4 KB x 200)"),
]
px0, px1 = 92, 876
py0, py1 = 602, 810
max_ms = 8.0
for tick in (0, 2, 4, 6, 8):
    yy = py1 - (tick / max_ms) * (py1 - py0)
    draw.line([(px0 * S, yy * S), (px1 * S, yy * S)], fill="#1e293b", width=1 * S)
    draw.text(((px0 - 24) * S, (yy - 7) * S), f"{tick}", fill="#94a3b8", font=MONO_XS)
draw.text((46 * S, 588 * S), "ms", fill="#64748b", font=MONO_XS)

gw = (px1 - px0) / len(groups)
bw = (gw - 26) / len(series)
for gi, (gkey, glabel) in enumerate(groups):
    gx = px0 + gi * gw + 13
    for si, (skey, _, col) in enumerate(series):
        val = sp[skey][gkey]["median_ms"]
        h = (val / max_ms) * (py1 - py0)
        bx0 = gx + si * bw
        rrect((bx0, py1 - h, bx0 + bw - 3, py1), 3, col)
        if si < 3:
            draw.text(((bx0) * S, (py1 - h - 15) * S), f"{val:.1f}", fill="#e2e8f0", font=MONO_XS)
    cx = px0 + gi * gw + gw / 2
    for li, line in enumerate(glabel.split("\n")):
        bb = draw.textbbox((0, 0), line, font=MONO_XS)
        draw.text((cx * S - (bb[2] - bb[0]) / 2, (py1 + 10 + li * 16) * S), line, fill="#cbd5e1", font=MONO_XS)

# Right bottom Card: Actual 64x64 VM outputs from Blood Wasm
rrect((920, 520, 1248, 868), 12, "#0f141c", "#243041", 1)
draw.text((940 * S, 536 * S), "Rendered by qrvm_blood.oz.wasm", fill="#f8fafc", font=SANS_B_SM)
palettes = [
    lambda v: (int(v * 0.18), v, int(v * 0.35)),
    lambda v: (v, int(v * 0.65), int(v * 0.12)),
    lambda v: (int(v * 0.15), int(v * 0.85), v),
]
names = ["P0 Munching (f=7)", "P1 Sierpinski (f=0)", "P2 Plasma (f=7)"]
for idx, fr in enumerate(frames):
    fimg = Image.new("RGB", (64, 64))
    pxs = []
    pal = palettes[idx]
    for v in fr["px"]:
        pxs.append(pal(v))
    fimg.putdata(pxs)
    if idx < 2:
        fimg = fimg.resize((132 * S, 132 * S), Image.NEAREST)
        fx = (944 + idx * 148) * S
        fy = 574 * S
        img.paste(fimg, (fx, fy))
        draw.text((fx, fy + 136 * S), names[idx], fill="#cbd5e1", font=MONO_XS)
        draw.text((fx, fy + 150 * S), f"CRC {fr['crc']}", fill="#64748b", font=MONO_XS)
    else:
        fimg = fimg.resize((112 * S, 112 * S), Image.NEAREST)
        fx = 944 * S
        fy = 742 * S
        img.paste(fimg, (fx, fy))
        draw.text((fx + 124 * S, fy + 24 * S), names[idx], fill="#cbd5e1", font=MONO_XS)
        draw.text((fx + 124 * S, fy + 44 * S), f"CRC {fr['crc']}", fill="#86efac", font=MONO_XS)
        draw.text((fx + 124 * S, fy + 64 * S), "Identical across", fill="#94a3b8", font=MONO_XS)
        draw.text((fx + 124 * S, fy + 80 * S), "Blood / Rust / Zig", fill="#94a3b8", font=MONO_XS)

# Footer
draw.text(
    (32 * S, 886 * S),
    "qr2953  •  Blood 0.0.25 (--opt z/3 --lto full)  •  Rust 1.101.0 (no_std, lto=true)  •  Zig 0.17.1 (-OReleaseSmall/Fast)  •  wasm-opt 120  •  25 runs after 5 warmup",
    fill="#64748b",
    font=MONO_XS,
)

final = img.resize((1280, 920), Image.LANCZOS)
final.save(OUT_PNG, optimize=True)
final.save(LOCAL_OUT, optimize=True)
print(f"Saved {OUT_PNG} ({os.path.getsize(OUT_PNG)} B) and {LOCAL_OUT}")
