#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"
CARGO="${CARGO:-$(command -v cargo || echo "$HOME/.cargo/bin/cargo")}"
RUSTC="${RUSTC:-$(command -v rustc || echo "$HOME/.cargo/bin/rustc")}"
mkdir -p "$DIST"

echo "=== Versions ==="
blood --version
clang --version | head -n 1
wasm-ld --version | head -n 1
wasm-opt --version
"$RUSTC" --version
"$CARGO" --version
zig version
node -v

echo "=== 1. Unit Tests (Blood native) ==="
(cd "$ROOT" && blood test)
(cd "$ROOT/vm_only" && blood test)

echo "=== 2. Build qrvm (size mode, static scratch on Rust/Zig vs built-in allocator on Blood) ==="
(cd "$ROOT" && blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/qrvm_blood.raw.wasm")
(cd "$ROOT" && BLOOD_CPU=-mno-simd128 blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/qrvm_blood_nosimd.raw.wasm")
(cd "$ROOT" && blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt s --lto full -o "$DIST/qrvm_blood_opts.raw.wasm")
(cd "$ROOT/rust" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$ROOT/rust/target/wasm32-unknown-unknown/release/qrvm.wasm" "$DIST/qrvm_rust.raw.wasm"
zig build-exe "$ROOT/zig/src/qrvm.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -fstrip -femit-bin="$DIST/qrvm_zig.raw.wasm"

echo "=== 3. Build qrvm (real free-list allocator: Rust dlmalloc 0.2.14 & Zig std.heap.wasm_allocator) ==="
(cd "$ROOT/rust_alloc" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$ROOT/rust_alloc/target/wasm32-unknown-unknown/release/qrvm_alloc.wasm" "$DIST/qrvm_rust_alloc.raw.wasm"
zig build-exe "$ROOT/zig_alloc/src/qrvm_alloc.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -fstrip -femit-bin="$DIST/qrvm_zig_alloc.raw.wasm"

echo "=== 4. Build qrvm (speed mode) ==="
(cd "$ROOT" && blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt 3 --lto full -o "$DIST/qrvm_blood_fast.raw.wasm")
(cd "$ROOT/rust" && "$CARGO" build --release --target wasm32-unknown-unknown --target-dir target_fast --config 'profile.release.opt-level=3')
cp "$ROOT/rust/target_fast/wasm32-unknown-unknown/release/qrvm.wasm" "$DIST/qrvm_rust_fast.raw.wasm"
zig build-exe "$ROOT/zig/src/qrvm.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseFast -fstrip -femit-bin="$DIST/qrvm_zig_fast.raw.wasm"
(cd "$ROOT/rust_alloc" && "$CARGO" build --release --target wasm32-unknown-unknown --target-dir target_fast --config 'profile.release.opt-level=3')
cp "$ROOT/rust_alloc/target_fast/wasm32-unknown-unknown/release/qrvm_alloc.wasm" "$DIST/qrvm_rust_alloc_fast.raw.wasm"
zig build-exe "$ROOT/zig_alloc/src/qrvm_alloc.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseFast -fstrip -femit-bin="$DIST/qrvm_zig_alloc_fast.raw.wasm"

echo "=== 5. Build vm_only (single-export 20-op VM, size mode) ==="
(cd "$ROOT/vm_only" && blood build vm_only.vm_exec --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/vm_only_blood.raw.wasm")
(cd "$ROOT/vm_only/rust" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$ROOT/vm_only/rust/target/wasm32-unknown-unknown/release/vm_only.wasm" "$DIST/vm_only_rust.raw.wasm"
zig build-exe "$ROOT/vm_only/zig/vm_only.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -fstrip -femit-bin="$DIST/vm_only_zig.raw.wasm"

echo "=== 6. Build runtime floors (add_one, with and without allocator) ==="
TMP_FLOOR="$(mktemp -d)"
trap 'rm -rf "$TMP_FLOOR"' EXIT
mkdir -p "$TMP_FLOOR/b/src" "$TMP_FLOOR/r/src" "$TMP_FLOOR/ra/src"

printf 'Package {\n  name: "floor"\n  ffi: Ffi { symbols: ["add_one"] }\n}\n' > "$TMP_FLOOR/b/package.blood"
printf 'namespace floor\n@export("add_one")\npub fn add_one(x: u32) -> u32 { x + 1 }\n' > "$TMP_FLOOR/b/src/floor.blood"
(cd "$TMP_FLOOR/b" && blood build floor.add_one --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/floor_blood.raw.wasm")

printf '[package]\nname="floor"\nversion="0.1.0"\nedition="2021"\n[lib]\ncrate-type=["cdylib"]\n[profile.release]\nopt-level="z"\nlto=true\ncodegen-units=1\npanic="abort"\nstrip=true\n' > "$TMP_FLOOR/r/Cargo.toml"
printf '#![no_std]\nuse core::panic::PanicInfo;\n#[panic_handler]\nfn p(_:&PanicInfo)->!{core::arch::wasm32::unreachable()}\n#[no_mangle]\npub extern "C" fn add_one(x: u32) -> u32 { x.wrapping_add(1) }\n' > "$TMP_FLOOR/r/src/lib.rs"
(cd "$TMP_FLOOR/r" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$TMP_FLOOR/r/target/wasm32-unknown-unknown/release/floor.wasm" "$DIST/floor_rust.raw.wasm"

printf '[package]\nname="floor_alloc"\nversion="0.1.0"\nedition="2021"\n[lib]\ncrate-type=["cdylib"]\n[dependencies]\ndlmalloc={version="0.2.14",default-features=false}\n[profile.release]\nopt-level="z"\nlto=true\ncodegen-units=1\npanic="abort"\nstrip=true\n' > "$TMP_FLOOR/ra/Cargo.toml"
cp "$ROOT/rust_alloc/Cargo.lock" "$TMP_FLOOR/ra/Cargo.lock"
cat > "$TMP_FLOOR/ra/src/lib.rs" << 'EOF'
#![no_std]
use core::panic::PanicInfo;
use dlmalloc::Dlmalloc;
#[panic_handler]
fn p(_: &PanicInfo) -> ! { core::arch::wasm32::unreachable() }
static mut ALLOC: Dlmalloc = Dlmalloc::new();
#[no_mangle]
pub unsafe extern "C" fn rust_alloc(size: usize, align: usize) -> *mut u8 {
    if size == 0 || align == 0 || !align.is_power_of_two() { return core::ptr::null_mut(); }
    (*core::ptr::addr_of_mut!(ALLOC)).malloc(size, align)
}
#[no_mangle]
pub unsafe extern "C" fn rust_free(ptr: *mut u8, size: usize) {
    if !ptr.is_null() { (*core::ptr::addr_of_mut!(ALLOC)).free(ptr, size, 16); }
}
#[no_mangle]
pub extern "C" fn add_one(x: u32) -> u32 { x.wrapping_add(1) }
EOF
(cd "$TMP_FLOOR/ra" && "$CARGO" build --offline --release --target wasm32-unknown-unknown)
cp "$TMP_FLOOR/ra/target/wasm32-unknown-unknown/release/floor_alloc.wasm" "$DIST/floor_rust_alloc.raw.wasm"

printf 'export fn add_one(x: u32) u32 { return x +%% 1; }\n' > "$TMP_FLOOR/floor.zig"
zig build-exe "$TMP_FLOOR/floor.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -fstrip -femit-bin="$DIST/floor_zig.raw.wasm"

cat > "$TMP_FLOOR/floor_alloc.zig" << 'EOF'
const std = @import("std");
const a = std.heap.wasm_allocator;
export fn zig_alloc(size: usize, alignment: usize) ?[*]u8 {
    if (size == 0 or alignment == 0 or !std.math.isPowerOfTwo(alignment)) return null;
    const ra = @max(alignment, 16);
    const total = std.math.add(usize, size, ra) catch return null;
    const base = a.rawAlloc(total, std.mem.Alignment.fromByteUnits(ra), @returnAddress()) orelse return null;
    const up = base + ra;
    const hdr: *align(1) usize = @ptrCast(up - @sizeOf(usize));
    hdr.* = ra;
    return up;
}
export fn zig_free(ptr: ?[*]u8, size: usize) void {
    const up = ptr orelse return;
    if (size == 0) return;
    const hdr: *align(1) const usize = @ptrCast(up - @sizeOf(usize));
    const ra = hdr.*;
    a.rawFree((up - ra)[0 .. size + ra], std.mem.Alignment.fromByteUnits(ra), @returnAddress());
}
export fn add_one(x: u32) u32 { return x +% 1; }
EOF
zig build-exe "$TMP_FLOOR/floor_alloc.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -fstrip -femit-bin="$DIST/floor_zig_alloc.raw.wasm"

echo "=== 7. Optimize (wasm-opt -Oz --converge) & validate ==="
for raw in "$DIST"/*.raw.wasm; do
    base="${raw%.raw.wasm}"
    wasm-opt -Oz --all-features --converge "$raw" -o "${base}.oz.wasm"
    wasm-validate --enable-all "$raw"
    wasm-validate --enable-all "${base}.oz.wasm"
done

echo "=== 8. Post-process experiment: Blood wasm-metadce (drop unused runtime exports) ==="
cat > "$TMP_FLOOR/reach_vm.json" << 'EOF'
[
  {"name": "r0", "root": true, "reaches": ["e0"]}, {"name": "e0", "export": "memory"},
  {"name": "r1", "root": true, "reaches": ["e1"]}, {"name": "e1", "export": "vm_exec"}
]
EOF
cat > "$TMP_FLOOR/reach_qrvm.json" << 'EOF'
[
  {"name": "r0", "root": true, "reaches": ["e0"]}, {"name": "e0", "export": "memory"},
  {"name": "r1", "root": true, "reaches": ["e1"]}, {"name": "e1", "export": "preset_count"},
  {"name": "r2", "root": true, "reaches": ["e2"]}, {"name": "e2", "export": "preset_len"},
  {"name": "r3", "root": true, "reaches": ["e3"]}, {"name": "e3", "export": "preset_copy"},
  {"name": "r4", "root": true, "reaches": ["e4"]}, {"name": "e4", "export": "crc32"},
  {"name": "r5", "root": true, "reaches": ["e5"]}, {"name": "e5", "export": "vm_exec"},
  {"name": "r6", "root": true, "reaches": ["e6"]}, {"name": "e6", "export": "render_preset"},
  {"name": "r7", "root": true, "reaches": ["e7"]}, {"name": "e7", "export": "render_vm"}
]
EOF
wasm-metadce --all-features -f "$TMP_FLOOR/reach_vm.json" "$DIST/vm_only_blood.oz.wasm" -o "$TMP_FLOOR/vm_dce.wasm" >/dev/null
wasm-opt -Oz --all-features --converge "$TMP_FLOOR/vm_dce.wasm" -o "$DIST/vm_only_blood_metadce.oz.wasm"
wasm-validate --enable-all "$DIST/vm_only_blood_metadce.oz.wasm"

wasm-metadce --all-features -f "$TMP_FLOOR/reach_qrvm.json" "$DIST/qrvm_blood.oz.wasm" -o "$TMP_FLOOR/qrvm_dce.wasm" >/dev/null
wasm-opt -Oz --all-features --converge "$TMP_FLOOR/qrvm_dce.wasm" -o "$DIST/qrvm_blood_metadce.oz.wasm"
wasm-validate --enable-all "$DIST/qrvm_blood_metadce.oz.wasm"

echo "=== 9. Run parity, allocator sanity & benchmark harness (Node) ==="
node "$ROOT/bench.mjs"
