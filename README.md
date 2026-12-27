# QR2953

An honest, reproducible WebAssembly size and speed experiment targeting the **2,953-byte** binary capacity limit of a single **QR Code v40-L** (177×177 modules, 8-bit byte mode, ECC L).

Same pure core compiled to freestanding `wasm32-unknown-unknown` (**0 imports**) in:

- **Blood `0.0.25`** (`--emit cdylib --opt z|3 --lto full`, store vintage `#e480e909`)
- **Rust `1.101.0`** (`#![no_std]`, `opt-level = "z" | 3`, `lto = true`, `panic = "abort"`, `strip = true`)
- **Zig `0.17.1`** (`-target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall|Fast`)

Optimized with **`wasm-opt 120 -Oz --all-features --converge`**, verified with `wasm-validate --enable-all`, and benchmarked in **Node `v22.22.1`**.

## Honest Headline Findings

1. **Full 7-export cartridge (`qrvm`: 20-opcode 32-bit stack VM + 3 built-in visual bytecode presets + `render_preset` + `render_vm` + `preset_copy` + IEEE `crc32`):**
   - **Zig `0.17.1` (`-OReleaseSmall`)**: `1,850 B` raw → **`1,678 B`** `oz` (fits raw QR v40-L, 1,275 B headroom).
   - **Rust `1.101.0` (`no_std`, `opt-level="z"`)**: `2,071 B` raw → **`1,797 B`** `oz` (fits raw QR v40-L, 1,156 B headroom).
   - **Blood `0.0.25` (`--opt z --lto full`)**: `5,096 B` raw → **`4,459 B`** `oz` (**over raw 2,953 B by +1,506 B**). With `gzip -9` it shrinks to **`2,433 B`** (fits when **gzip-9 wrapped**); with `brotli -q 11`, **`2,268 B`**.
2. **Single-export VM (`vm_only`: identical 20-opcode stack VM, 1 user export `vm_exec`):**
   - **Blood `0.0.25` (`--opt z --lto full`)**: **`2,934 B` raw / `2,621 B` `oz`** — **fits raw, unmodified inside a single QR v40-L** (19 B headroom raw, 332 B headroom after `wasm-opt -Oz`), zero compression wrapper.
   - **Rust `1.101.0`**: `1,034 B` raw / **`915 B`** `oz`.
   - **Zig `0.17.1`**: `929 B` raw / **`872 B`** `oz`.
3. **Why Blood is larger on tiny Wasm modules:**
   - An empty `add_one(x: u32) -> u32 { x + 1 }` in Blood compiles to **`1,853 B` raw / `1,616 B` `oz`** (vs. `58 B` Rust, `87 B` Zig). Blood's `cdylib` target always links and exports `blood_alloc`, `blood_free`, `__blood_last_trap_ptr`, and `__wasm_call_ctors`.
   - Every `@export` taking a `[u8]` / `mut [u8]` slice also emits a trap-firewall frame (stack-pointer save/restore, `ptr + len >= 2^32` overflow check, NULL check, and trap state clearing).
   - **Important fairness caveat:** The Rust and Zig modules in this repo use a **static 8 KB scratch buffer** (`scratch_ptr()`) and ship **no heap allocator**. Subtracting each language's `add_one` runtime floor from `vm_only` (`oz`) leaves **`1,005 B` (Blood)** vs. **`857 B` (Rust)** vs. **`785 B` (Zig)** — the pure VM logic itself is within ~17–28%.
4. **Execution speed (`Node v22.22.1`, median of 25 runs after 5 warmups):**
   - At `-O3` / `ReleaseFast`, **Blood is effectively tied** with Rust and Zig (~2.7–2.8 ms on Presets 0–1, ~5.0–5.6 ms on Preset 2, ~3.11 ms on CRC-32), though Zig `-OReleaseFast` unrolled to `12,627 B` raw (`10,996 B` `oz`).
   - At `-Oz` / `ReleaseSmall`, Rust and Zig are ~23–30% faster on the VM pixel loops (`3.1–5.5 ms` vs. Blood's `4.5–7.1 ms`); CRC-32 is identical across all three (`~7.4 ms`).

## Full Size Table (bytes; QR v40-L binary limit = 2,953 B)

| Variant | Raw | `wasm-opt -Oz` | `gzip -9` (oz) | `brotli -q 11` (oz) | imp / exp | Raw `oz` ≤ 2,953? |
| --- | ---: | ---: | ---: | ---: | :---: | :---: |
| `blood_qrvm_oz_flag` | 5,096 | 4,459 | 2,433 | 2,268 | 0 / 12 | NO (+1,506 B) |
| `blood_qrvm_nosimd` | 5,126 | 4,487 | 2,435 | 2,271 | 0 / 12 | NO (+1,534 B) |
| `rust_qrvm_z` | 2,071 | 1,797 | 1,051 | 995 | 0 / 9 | YES |
| `zig_qrvm_small` | 1,850 | 1,678 | 959 | 908 | 0 / 10 | YES |
| `blood_qrvm_fast` (`--opt 3`) | 6,006 | 5,377 | 2,722 | 2,470 | 0 / 12 | NO (+2,424 B) |
| `rust_qrvm_fast` (`opt=3`) | 2,326 | 2,109 | 1,131 | 1,069 | 0 / 9 | YES |
| `zig_qrvm_fast` (`ReleaseFast`) | 12,627 | 10,996 | 5,126 | 4,619 | 0 / 10 | NO (+8,043 B) |
| `blood_vm_only` (1 user exp) | 2,934 | 2,621 | 1,469 | 1,414 | 0 / 6 | **YES** |
| `rust_vm_only` (1 user exp) | 1,034 | 915 | 533 | 512 | 0 / 3 | YES |
| `zig_vm_only` (1 user exp) | 929 | 872 | 500 | 479 | 0 / 4 | YES |
| `blood_floor` (`add_one`) | 1,853 | 1,616 | 1,002 | 960 | 0 / 6 | YES |
| `rust_floor` (`add_one`) | 58 | 58 | 78 | 60 | 0 / 2 | YES |
| `zig_floor` (`add_one`) | 94 | 87 | 103 | 77 | 0 / 3 | YES |

*Blood's 5 extra exports on `qrvm` are `memory`, `__wasm_call_ctors`, `blood_alloc`, `blood_free`, and `__blood_last_trap_ptr` (5 runtime + 7 user = 12). Note `BLOOD_CPU=-mno-simd128` makes `qrvm` slightly **larger** (+28 B) because default SIMD128 uses `v128.load`/`v128.store` for compact constant preset copies.*

## Speed Table (Node `v22.22.1`, median ms, warmup=5, runs=25)

| Variant | Preset 0 (16f) | Preset 1 `JZ` (16f) | Preset 2 Plasma (16f) | CRC-32 (4 KB × 200) |
| --- | ---: | ---: | ---: | ---: |
| `blood_z` (`-Oz`) | 4.611 | 4.520 | 7.147 | 7.424 |
| `blood_z_raw` (no `wasm-opt`) | 4.251 | 4.095 | 6.384 | 7.329 |
| `rust_z` (`-Oz`) | 3.506 | 3.213 | 5.412 | 7.350 |
| `zig_small` (`-Oz`) | 3.355 | 3.072 | 5.531 | 7.400 |
| `blood_fast_raw` (`--opt 3`) | 2.807 | 2.690 | 5.037 | 3.117 |
| `rust_fast_raw` (`opt=3`) | 2.790 | 2.818 | 5.081 | 3.110 |
| `zig_fast_raw` (`ReleaseFast`) | 2.744 | 2.669 | 5.568 | 3.104 |

`vm_only` (16,384 JS→Wasm `vm_exec` calls on Preset 2, 4 frames of 64×64):
- Blood: **`1.438 ms`** | Zig: **`1.431 ms`** | Rust: **`1.324 ms`**

All outputs (`crc32("123456789") == 0xCBF43926`, all 9 preset/frame checksums, custom bytecode, mod-by-zero, loop sum `1..5 == 15`, step budget cutoff, and benchmark XOR sinks) are verified bit-for-bit identical across all modules.

## QR v40-L Round-Trip Verification

Encoded with `qrencode -8 -v 40 -l L -s 6 -m 4` (binary 8-bit mode, 177×177 modules), decoded back from PNG using `zxing-cpp`, compared byte-for-byte via SHA-256 against the source `.wasm`, and executed directly in Node `v22.22.1`:

| QR Image | Encoding | QR Payload | Wasm Size | SHA-256 (decoded `.wasm`) | Node Exec |
| --- | --- | ---: | ---: | --- | --- |
| `dist/qr/qr2953_blood_vm.png` | **raw** | 2,621 B | 2,621 B | `3fefa3b65da22fe15c4c860369bd9f286eb73cb1fe506e2aba79acf59840e252` | `loop_sum=15` OK |
| `dist/qr/qr2953_blood_full_gz.png` | **gzip-9** | 2,433 B | 4,459 B | `456471dcdc80cd9a6dcddc7ffbc67de2f0e240059c977137677c2d2f8c278c22` | 3 presets OK |
| `dist/qr/qr2953_rust_full.png` | **raw** | 1,797 B | 1,797 B | `a4379b161b5ede76350149b6d0b2e98ab39a73bba221a2b252432dacc5decd42` | 3 presets OK |
| `dist/qr/qr2953_zig_full.png` | **raw** | 1,678 B | 1,678 B | `ac1fab406fd9ff3c21a4ec286f45321851a540c7205ee52ddaff28057c4cf9f9` | 3 presets OK |

## Reproduce

```bash
# Requires: blood 0.0.25 (HOME=/root if installed under /root/.blood), clang 21+, wasm-ld,
#           wasm-opt 120, rustc/cargo + wasm32-unknown-unknown, zig 0.17.1, node 22,
#           qrencode, python3 (Pillow; venv installs zxing-cpp for QR round-trip decode).
HOME=/root ./bench.sh
./make_qr.sh
node ./build_demo.mjs
python3 ./make_chart.py
```

Open `web/index.html` directly in any modern browser (desktop or phone, offline — zero network requests). It embeds all four Wasm payloads (decompressing `blood_full_gz` via `DecompressionStream('gzip')`), renders live 64×64 animated shaders, lets you edit/run custom QRVM hex bytecode, displays the QR codes, and prints the live IEEE CRC-32 checksum.

## Pre-alpha Notes (Blood `0.0.25`)

- Blood is pre-alpha (`0.0.25`): no backwards-compatibility guarantees before 1.0.
- `ld_flags: ["--export-memory"]` in `package.blood` under `Ffi.common` breaks native `blood test` (passes `--export-memory` to `clang-21`). Fortunately, `blood build --target wasm32-unknown-unknown --emit cdylib` already exports `memory` by default without that flag.
- Blood checks integer overflow by default even in release builds; `@overflow(wrap)` is used explicitly in `qrvm.blood` and `vm_only.blood` to match Rust's `wrapping_*` and Zig's `+%`/`-%`/`*%`.

## License

MIT (`LICENSE`).
