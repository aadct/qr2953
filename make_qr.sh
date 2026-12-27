#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"
QR_DIR="$DIST/qr"
mkdir -p "$QR_DIR"

if [ ! -x "$ROOT/.venv/bin/python" ]; then
    python3 -m venv "$ROOT/.venv"
    "$ROOT/.venv/bin/pip" install -q zxing-cpp Pillow
fi

declare -a SPECS=(
    "qr2953_blood_vm|vm_only_blood.oz.wasm|raw"
    "qr2953_blood_full_gz|qrvm_blood.oz.wasm.gz|gzip"
    "qr2953_zig_alloc|qrvm_zig_alloc.oz.wasm|raw"
    "qr2953_rust_full|qrvm_rust.oz.wasm|raw"
    "qr2953_zig_full|qrvm_zig.oz.wasm|raw"
)

for spec in "${SPECS[@]}"; do
    IFS='|' read -r label file encoding <<< "$spec"
    src="$DIST/$file"
    bytes="$(stat -c%s "$src")"
    if [ "$bytes" -gt 2953 ]; then
        echo "ERROR: $src is $bytes B (> 2953 B)" >&2
        exit 1
    fi
    # Binary 8-bit mode (-8), QR version 40 (-v 40), ECC L (-l L), quiet zone 4 (-m 4)
    qrencode -8 -v 40 -l L -s 6 -m 4 -t PNG -o "$QR_DIR/${label}.png" < "$src"
    qrencode -8 -v 40 -l L -m 4 -t SVG -o "$QR_DIR/${label}.svg" < "$src"
    echo "Encoded $label ($encoding): $bytes B -> ${label}.png / ${label}.svg"
done

"$ROOT/.venv/bin/python" - "$DIST" "$QR_DIR" << 'PYEOF'
import hashlib, json, os, sys, gzip, subprocess
import zxingcpp
from PIL import Image

dist, qr_dir = sys.argv[1], sys.argv[2]
specs = [
    ("qr2953_blood_vm", "vm_only_blood.oz.wasm", "vm_only_blood.oz.wasm", "raw"),
    ("qr2953_blood_full_gz", "qrvm_blood.oz.wasm.gz", "qrvm_blood.oz.wasm", "gzip-9"),
    ("qr2953_zig_alloc", "qrvm_zig_alloc.oz.wasm", "qrvm_zig_alloc.oz.wasm", "raw"),
    ("qr2953_rust_full", "qrvm_rust.oz.wasm", "qrvm_rust.oz.wasm", "raw"),
    ("qr2953_zig_full", "qrvm_zig.oz.wasm", "qrvm_zig.oz.wasm", "raw"),
]

results = []
for label, qr_payload_name, wasm_name, encoding in specs:
    png_path = os.path.join(qr_dir, f"{label}.png")
    orig_payload = open(os.path.join(dist, qr_payload_name), "rb").read()
    orig_wasm = open(os.path.join(dist, wasm_name), "rb").read()
    img = Image.open(png_path).convert("RGB")
    barcodes = zxingcpp.read_barcodes(img)
    if len(barcodes) != 1:
        raise SystemExit(f"FAIL {label}: expected 1 barcode, got {len(barcodes)}")
    decoded_payload = barcodes[0].bytes
    if decoded_payload != orig_payload:
        raise SystemExit(
            f"FAIL {label}: payload mismatch decoded={len(decoded_payload)} vs orig={len(orig_payload)}"
        )
    decoded_wasm = gzip.decompress(decoded_payload) if encoding == "gzip-9" else decoded_payload
    if decoded_wasm != orig_wasm:
        raise SystemExit(f"FAIL {label}: wasm mismatch after decode")
    out_wasm = os.path.join(qr_dir, f"{label}.decoded.wasm")
    with open(out_wasm, "wb") as f:
        f.write(decoded_wasm)

    # Execute the QR-decoded .wasm directly in Node v22
    node_check = subprocess.check_output([
        "node", "-e", f"""
const fs = require('fs');
const bytes = fs.readFileSync({json.dumps(out_wasm)});
const mod = new WebAssembly.Module(bytes);
const inst = new WebAssembly.Instance(mod, {{}});
if (inst.exports.__wasm_call_ctors) inst.exports.__wasm_call_ctors();
const e = inst.exports;
const mem = () => new Uint8Array(e.memory.buffer);
const alloc = (n) => e.blood_alloc ? (e.blood_alloc(n, 16) >>> 0) : (e.zig_alloc ? (e.zig_alloc(n, 16) >>> 0) : (e.rust_alloc ? (e.rust_alloc(n, 16) >>> 0) : (e.scratch_ptr() >>> 0)));
const p = alloc(4096);
if (e.render_preset) {{
  const c0 = (e.render_preset(0, 0, 64, p, 4096) >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const c1 = (e.render_preset(1, 0, 64, p, 4096) >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const c2 = (e.render_preset(2, 0, 64, p, 4096) >>> 0).toString(16).padStart(8, '0').toUpperCase();
  if (c0 !== 'CAB4B022' || c1 !== '48A83DFA' || c2 !== 'BBCD9335') process.exit(2);
  console.log(JSON.stringify({{mode: 'qrvm', p0_crc: c0, p1_crc: c1, p2_crc: c2}}));
}} else {{
  const lp = Uint8Array.from([0x01,0x05,0x05,0x00,0x01,0x00,0x05,0x01,0x04,0x00,0x0F,28,0x04,0x01,0x04,0x00,0x06,0x05,0x01,0x04,0x00,0x01,0x01,0x07,0x05,0x00,0x13,8,0x04,0x01,0x00]);
  mem().set(lp, p);
  const sum = e.vm_exec(p, lp.length, 0, 0, 0, 200) >>> 0;
  if (sum !== 15) process.exit(3);
  console.log(JSON.stringify({{mode: 'vm_only', loop_sum_1_to_5: sum}}));
}}
"""
    ], text=True).strip()

    row = {
        "label": label,
        "encoding": encoding,
        "qr_version": "40-L (177x177 modules, binary 8-bit)",
        "qr_payload_bytes": len(orig_payload),
        "qr_headroom_bytes": 2953 - len(orig_payload),
        "wasm_bytes": len(orig_wasm),
        "png_size_px": list(img.size),
        "png_bytes": os.path.getsize(png_path),
        "sha256_payload": hashlib.sha256(orig_payload).hexdigest(),
        "sha256_decoded_payload": hashlib.sha256(decoded_payload).hexdigest(),
        "sha256_wasm": hashlib.sha256(orig_wasm).hexdigest(),
        "sha256_decoded_wasm": hashlib.sha256(decoded_wasm).hexdigest(),
        "roundtrip_ok": True,
        "node_exec": json.loads(node_check),
    }
    results.append(row)
    print(
        f"ROUND-TRIP OK: {label} ({encoding}) | "
        f"QR={row['qr_payload_bytes']} B -> Wasm={row['wasm_bytes']} B | "
        f"SHA-256={row['sha256_wasm'][:16]}... | Node={node_check}"
    )

with open(os.path.join(qr_dir, "roundtrip.json"), "w") as f:
    json.dump(results, f, indent=2)
PYEOF
