#!/usr/bin/env bash
set -euo pipefail

export HOME="${HOME:-/root}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"
CARGO="${CARGO:-/root/.cargo/bin/cargo}"
mkdir -p "$DIST"

echo "=== Versions ==="
blood --version
clang --version | head -n 1
wasm-ld --version | head -n 1
wasm-opt --version
/root/.cargo/bin/rustc --version
"$CARGO" --version
zig version
node -v

echo "=== 1. Unit Tests (Blood native) ==="
(cd "$ROOT" && blood test)
(cd "$ROOT/vm_only" && blood test)

echo "=== 2. Build qrvm (size mode) ==="
(cd "$ROOT" && blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/qrvm_blood.raw.wasm")
(cd "$ROOT" && BLOOD_CPU=-mno-simd128 blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/qrvm_blood_nosimd.raw.wasm")
(cd "$ROOT/rust" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$ROOT/rust/target/wasm32-unknown-unknown/release/qrvm.wasm" "$DIST/qrvm_rust.raw.wasm"
zig build-exe "$ROOT/zig/src/qrvm.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -femit-bin="$DIST/qrvm_zig.raw.wasm"

echo "=== 3. Build qrvm (speed mode) ==="
(cd "$ROOT" && blood build qrvm.preset_count --target wasm32-unknown-unknown --emit cdylib --opt 3 --lto full -o "$DIST/qrvm_blood_fast.raw.wasm")
(cd "$ROOT/rust" && "$CARGO" build --release --target wasm32-unknown-unknown --target-dir target_fast --config 'profile.release.opt-level=3')
cp "$ROOT/rust/target_fast/wasm32-unknown-unknown/release/qrvm.wasm" "$DIST/qrvm_rust_fast.raw.wasm"
zig build-exe "$ROOT/zig/src/qrvm.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseFast -femit-bin="$DIST/qrvm_zig_fast.raw.wasm"

echo "=== 4. Build vm_only (single-export 20-op VM, size mode) ==="
(cd "$ROOT/vm_only" && blood build vm_only.vm_exec --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/vm_only_blood.raw.wasm")
(cd "$ROOT/vm_only/rust" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$ROOT/vm_only/rust/target/wasm32-unknown-unknown/release/vm_only.wasm" "$DIST/vm_only_rust.raw.wasm"
zig build-exe "$ROOT/vm_only/zig/vm_only.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -femit-bin="$DIST/vm_only_zig.raw.wasm"

echo "=== 5. Build runtime floor (add_one) ==="
TMP_FLOOR="$(mktemp -d)"
trap 'rm -rf "$TMP_FLOOR"' EXIT
mkdir -p "$TMP_FLOOR/b/src" "$TMP_FLOOR/r/src"
printf 'Package {\n  name: "floor"\n  ffi: Ffi { symbols: ["add_one"] }\n}\n' > "$TMP_FLOOR/b/package.blood"
printf 'namespace floor\n@export("add_one")\npub fn add_one(x: u32) -> u32 { x + 1 }\n' > "$TMP_FLOOR/b/src/floor.blood"
(cd "$TMP_FLOOR/b" && blood build floor.add_one --target wasm32-unknown-unknown --emit cdylib --opt z --lto full -o "$DIST/floor_blood.raw.wasm")
printf '[package]\nname="floor"\nversion="0.1.0"\nedition="2021"\n[lib]\ncrate-type=["cdylib"]\n[profile.release]\nopt-level="z"\nlto=true\ncodegen-units=1\npanic="abort"\nstrip=true\n' > "$TMP_FLOOR/r/Cargo.toml"
printf '#![no_std]\nuse core::panic::PanicInfo;\n#[panic_handler]\nfn p(_:&PanicInfo)->!{core::arch::wasm32::unreachable()}\n#[no_mangle]\npub extern "C" fn add_one(x: u32) -> u32 { x.wrapping_add(1) }\n' > "$TMP_FLOOR/r/src/lib.rs"
(cd "$TMP_FLOOR/r" && "$CARGO" build --release --target wasm32-unknown-unknown)
cp "$TMP_FLOOR/r/target/wasm32-unknown-unknown/release/floor.wasm" "$DIST/floor_rust.raw.wasm"
printf 'export fn add_one(x: u32) u32 { return x +%% 1; }\n' > "$TMP_FLOOR/floor.zig"
zig build-exe "$TMP_FLOOR/floor.zig" -target wasm32-freestanding -fno-entry -rdynamic -OReleaseSmall -femit-bin="$DIST/floor_zig.raw.wasm"

echo "=== 6. Optimize (wasm-opt -Oz --converge) & validate ==="
for raw in "$DIST"/*.raw.wasm; do
    base="${raw%.raw.wasm}"
    wasm-opt -Oz --all-features --converge "$raw" -o "${base}.oz.wasm"
    wasm-validate --enable-all "$raw"
    wasm-validate --enable-all "${base}.oz.wasm"
done

echo "=== 7. Run parity & benchmark harness (Node) ==="
node "$ROOT/bench.mjs"
