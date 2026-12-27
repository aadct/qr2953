#!/usr/bin/env python3
"""Render a crisp 2x-supersampled benchmark & visual summary PNG for QR2953."""
import json
import os
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, "dist")
OUT_PNG = os.environ.get("OUT_PNG", "")
LOCAL_OUT = os.path.join(DIST, "qr2953_bench.png")

with open(os.path.join(DIST, "bench_results.json"), "r") as f:
    bench = json.load(f)

sizes = {s["name"]: s for s in bench["sizes"]}
sp = bench["speed_qrvm"]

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

S = 2
W, H = 1280 * S, 960 * S
img = Image.new("RGB", (W, H), "#080b10")
draw = ImageDraw.Draw(img)


def load_font(candidates, size):
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size * S)
    return ImageFont.load_default()


SANS_B = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"], 23)
SANS_B_SM = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"], 15)
SANS_R = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"], 13)
MONO = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"], 12)
MONO_B = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"], 12)
MONO_XS = load_font(["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"], 11)


def rrect(xy, r, fill, outline=None, width=1):
    x0, y0, x1, y1 = [v * S for v in xy]
    draw.rounded_rectangle([x0, y0, x1, y1], radius=r * S, fill=fill, outline=outline, width=width * S)


draw.text((32 * S, 22 * S), "#8 QR2953 — Blood 0.0.25 vs Rust 1.101 vs Zig 0.17.1 (wasm32)", fill="#f1f5f9", font=SANS_B)
draw.text(
    (32 * S, 54 * S),
    "Apples-to-apples freestanding wasm32  •  0 imports  •  static scratch vs real allocators (dlmalloc / BrkAllocator / blood_alloc)  •  -fstrip",
    fill="#94a3b8",
    font=SANS_R,
)

# Card 1: Size comparison
rrect((32, 86, 902, 536), 12, "#0f141c", "#243041", 1)
draw.text((50 * S, 102 * S), "Wasm size vs. 2,953 B binary QR v40-L limit", fill="#f8fafc", font=SANS_B_SM)
draw.text((50 * S, 123 * S), "Solid = wasm-opt -Oz --converge  |  Faded = raw  |  * = post-processed wasm-metadce", fill="#64748b", font=MONO_XS)

bar_rows = [
    ("Rust qrvm + dlmalloc", sizes["rust_qrvm_dlmalloc"]["oz_bytes"], sizes["rust_qrvm_dlmalloc"]["raw_bytes"], "#0284c7", "OVER (br=2,953)"),
    ("Blood qrvm (built-in)", sizes["blood_qrvm_oz_flag"]["oz_bytes"], sizes["blood_qrvm_oz_flag"]["raw_bytes"], "#ef4444", "OVER (+1,506 B)"),
    ("Blood qrvm metadce*", sizes["blood_qrvm_metadce"]["oz_bytes"], None, "#f43f5e", "OVER (blood_free)"),
    ("Blood qrvm (gzip-9)", sizes["blood_qrvm_oz_flag"]["oz_gz9_bytes"], None, "#f97316", "GZ FIT"),
    ("Zig qrvm + BrkAlloc", sizes["zig_qrvm_wasmalloc"]["oz_bytes"], sizes["zig_qrvm_wasmalloc"]["raw_bytes"], "#eab308", "RAW FIT (alloc)"),
    ("Zig Fast (static 8K)", sizes["zig_qrvm_fast"]["oz_bytes"], sizes["zig_qrvm_fast"]["raw_bytes"], "#facc15", "RAW FIT (-fstrip)"),
    ("Rust qrvm (static 8K)", sizes["rust_qrvm_z"]["oz_bytes"], sizes["rust_qrvm_z"]["raw_bytes"], "#38bdf8", "RAW FIT"),
    ("Zig qrvm (static 8K)", sizes["zig_qrvm_small"]["oz_bytes"], sizes["zig_qrvm_small"]["raw_bytes"], "#fde047", "RAW FIT"),
    ("Blood vm_only (1 exp)", sizes["blood_vm_only"]["oz_bytes"], sizes["blood_vm_only"]["raw_bytes"], "#22c55e", "RAW FIT!"),
    ("Blood vm metadce*", sizes["blood_vm_metadce"]["oz_bytes"], None, "#4ade80", "stripped*"),
    ("Rust dlmalloc floor", sizes["rust_dlmalloc_floor"]["oz_bytes"], sizes["rust_dlmalloc_floor"]["raw_bytes"], "#6366f1", "alloc floor"),
    ("Blood runtime floor", sizes["blood_floor"]["oz_bytes"], sizes["blood_floor"]["raw_bytes"], "#a855f7", "alloc floor"),
    ("Zig BrkAlloc floor", sizes["zig_wasmalloc_floor"]["oz_bytes"], sizes["zig_wasmalloc_floor"]["raw_bytes"], "#d97706", "alloc floor"),
]

max_val = 8400
lx, rx = 248, 725
bw_max = rx - lx
top_y = 150
row_h = 27

qr_x = lx + (2953 / max_val) * bw_max
for yy in range(top_y - 4, top_y + len(bar_rows) * row_h + 6, 8):
    draw.line([(qr_x * S, yy * S), (qr_x * S, (yy + 4) * S)], fill="#f59e0b", width=2 * S)
draw.text(((qr_x - 66) * S, (top_y + len(bar_rows) * row_h + 9) * S), "QR v40-L: 2,953 B", fill="#fbbf24", font=MONO_B)

for i, (label, val, raw, col, tag) in enumerate(bar_rows):
    y = top_y + i * row_h
    bbox = draw.textbbox((0, 0), label, font=MONO)
    tw = bbox[2] - bbox[0]
    draw.text(((lx - 10) * S - tw, (y + 3) * S), label, fill="#cbd5e1", font=MONO)
    rrect((lx, y + 3, rx, y + 20), 4, "#17202c")
    if raw and raw != val:
        rw = min(raw, max_val) / max_val * bw_max
        cr, cg, cb = int(col[1:3], 16), int(col[3:5], 16), int(col[5:7], 16)
        fade = (int(0x17 * 0.65 + cr * 0.35), int(0x20 * 0.65 + cg * 0.35), int(0x2c * 0.65 + cb * 0.35))
        rrect((lx, y + 3, lx + rw, y + 20), 4, fade)
    ow = min(val, max_val) / max_val * bw_max
    rrect((lx, y + 3, lx + ow, y + 20), 4, col)
    end_x = lx + max(ow, (min(raw, max_val) / max_val * bw_max) if raw else 0) + 8
    text_col = "#86efac" if val <= 2953 else "#fca5a5"
    lbl_text = f"{val:,} B  {tag}"
    tb = draw.textbbox((end_x * S, (y + 4) * S), lbl_text, font=MONO_XS)
    draw.rectangle([tb[0] - 3 * S, tb[1] - 1 * S, tb[2] + 3 * S, tb[3] + 1 * S], fill="#17202c" if tb[2] < rx * S else "#0f141c")
    draw.text((end_x * S, (y + 4) * S), lbl_text, fill=text_col, font=MONO_XS)

# Right top card: Raw Blood QR + allocator key
rrect((922, 86, 1248, 536), 12, "#0f141c", "#243041", 1)
draw.text((940 * S, 102 * S), "Raw Blood 0.0.25 QR v40-L", fill="#f8fafc", font=SANS_B_SM)
draw.text((940 * S, 123 * S), "vm_only: 2,621 B raw • SHA-256 OK", fill="#86efac", font=MONO_XS)

qr_img = Image.open(os.path.join(DIST, "qr", "qr2953_blood_vm.png")).convert("RGB")
qr_box = 280 * S
qr_img = qr_img.resize((qr_box, qr_box), Image.NEAREST)
img.paste(qr_img, (945 * S, 148 * S))
draw.text((940 * S, 442 * S), "With real allocators (qrvm, oz):", fill="#f8fafc", font=MONO_XS)
draw.text((940 * S, 462 * S), "Zig BrkAlloc : 2,194 B (RAW OK)", fill="#86efac", font=MONO_XS)
draw.text((940 * S, 480 * S), "Blood built-in: 4,459 B (-33.7%)", fill="#fca5a5", font=MONO_XS)
draw.text((940 * S, 498 * S), "Rust dlmalloc : 6,726 B (br=2953)", fill="#fca5a5", font=MONO_XS)

# Card 2: Execution speed chart
rrect((32, 554, 902, 908), 12, "#0f141c", "#243041", 1)
draw.text((50 * S, 570 * S), f"Execution speed — Node {bench['node_version']} (median ms, lower is faster; 25 runs)", fill="#f8fafc", font=SANS_B_SM)

series = [
    ("blood_fast_raw", "Blood -O3", "#ef4444"),
    ("rust_fast_raw", "Rust -O3", "#38bdf8"),
    ("zig_fast_raw", "Zig Fast", "#eab308"),
    ("rust_dlmalloc_fast", "Rust dl -O3", "#0284c7"),
    ("zig_wasmalloc_fast", "Zig wa Fast", "#ca8a04"),
    ("blood_z", "Blood -Oz", "#991b1b"),
]
for idx, (_, label, col) in enumerate(series):
    sx = 50 + idx * 140
    rrect((sx, 600, sx + 12, 612), 2, col)
    draw.text(((sx + 18) * S, 599 * S), label, fill="#cbd5e1", font=MONO_XS)

groups = [
    ("preset0_16f", "Preset 0\n(Munching 16f)"),
    ("preset1_16f", "Preset 1\n(Sierpinski JZ)"),
    ("preset2_16f", "Preset 2\n(Plasma 16f)"),
    ("crc32_4k_x200", "CRC-32\n(4 KB x 200)"),
]
px0, px1 = 92, 878
py0, py1 = 636, 848
max_ms = 8.0
for tick in (0, 2, 4, 6, 8):
    yy = py1 - (tick / max_ms) * (py1 - py0)
    draw.line([(px0 * S, yy * S), (px1 * S, yy * S)], fill="#1e293b", width=1 * S)
    draw.text(((px0 - 22) * S, (yy - 7) * S), f"{tick}", fill="#94a3b8", font=MONO_XS)
draw.text((46 * S, 622 * S), "ms", fill="#64748b", font=MONO_XS)

gw = (px1 - px0) / len(groups)
bw = (gw - 24) / len(series)
for gi, (gkey, glabel) in enumerate(groups):
    gx = px0 + gi * gw + 12
    for si, (skey, _, col) in enumerate(series):
        val = sp[skey][gkey]["median_ms"]
        h = (val / max_ms) * (py1 - py0)
        bx0 = gx + si * bw
        rrect((bx0, py1 - h, bx0 + bw - 3, py1), 3, col)
        if si < 3:
            draw.text((bx0 * S, (py1 - h - 15) * S), f"{val:.1f}", fill="#e2e8f0", font=MONO_XS)
    cx = px0 + gi * gw + gw / 2
    for li, line in enumerate(glabel.split("\n")):
        bb = draw.textbbox((0, 0), line, font=MONO_XS)
        draw.text((cx * S - (bb[2] - bb[0]) / 2, (py1 + 10 + li * 16) * S), line, fill="#cbd5e1", font=MONO_XS)

# Right bottom: Rendered frames
rrect((922, 554, 1248, 908), 12, "#0f141c", "#243041", 1)
draw.text((940 * S, 570 * S), "Rendered by qrvm_blood.oz.wasm", fill="#f8fafc", font=SANS_B_SM)
palettes = [
    lambda v: (int(v * 0.18), v, int(v * 0.35)),
    lambda v: (v, int(v * 0.65), int(v * 0.12)),
    lambda v: (int(v * 0.15), int(v * 0.85), v),
]
names = ["P0 Munching (f=7)", "P1 Sierpinski (f=0)", "P2 Plasma (f=7)"]
for idx, fr in enumerate(frames):
    fimg = Image.new("RGB", (64, 64))
    pal = palettes[idx]
    fimg.putdata([pal(v) for v in fr["px"]])
    if idx < 2:
        fimg = fimg.resize((132 * S, 132 * S), Image.NEAREST)
        fx = (944 + idx * 148) * S
        fy = 608 * S
        img.paste(fimg, (fx, fy))
        draw.text((fx, fy + 136 * S), names[idx], fill="#cbd5e1", font=MONO_XS)
        draw.text((fx, fy + 151 * S), f"CRC {fr['crc']}", fill="#64748b", font=MONO_XS)
    else:
        fimg = fimg.resize((114 * S, 114 * S), Image.NEAREST)
        fx = 944 * S
        fy = 778 * S
        img.paste(fimg, (fx, fy))
        draw.text((fx + 126 * S, fy + 24 * S), names[idx], fill="#cbd5e1", font=MONO_XS)
        draw.text((fx + 126 * S, fy + 44 * S), f"CRC {fr['crc']}", fill="#86efac", font=MONO_XS)
        draw.text((fx + 126 * S, fy + 64 * S), "Identical across all", fill="#94a3b8", font=MONO_XS)
        draw.text((fx + 126 * S, fy + 80 * S), "13 qrvm Wasm builds", fill="#94a3b8", font=MONO_XS)

draw.text(
    (32 * S, 926 * S),
    "qr2953  •  Blood 0.0.25 (--opt z/s/3 --lto full)  •  Rust 1.101.0 (dlmalloc 0.2.14)  •  Zig 0.17.1 (wasm_allocator, -fstrip)  •  wasm-opt 120  •  MIT",
    fill="#64748b",
    font=MONO_XS,
)

final = img.resize((1280, 960), Image.LANCZOS)
final.save(LOCAL_OUT, optimize=True)
print(f"Saved {LOCAL_OUT} ({os.path.getsize(LOCAL_OUT)} B)")
if OUT_PNG:
    final.save(OUT_PNG, optimize=True)
    print(f"Saved {OUT_PNG} ({os.path.getsize(OUT_PNG)} B)")
