import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const QR_LIMIT = 2953;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const gz9 = (buf) => zlib.gzipSync(buf, { level: 9 });
const br11 = (buf) =>
  zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return {
    median_ms: Number(q(0.5).toFixed(3)),
    p25_ms: Number(q(0.25).toFixed(3)),
    p75_ms: Number(q(0.75).toFixed(3)),
    min_ms: Number(s[0].toFixed(3)),
    samples: s.length,
  };
}

function measure(fn, warmup = 5, runs = 25) {
  let sink = 0;
  for (let i = 0; i < warmup; i++) sink ^= fn() >>> 0;
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    sink ^= fn() >>> 0;
    times.push(performance.now() - t0);
  }
  return { ...stats(times), sink: sink >>> 0 };
}

function loadWasm(filePath) {
  const bytes = fs.readFileSync(filePath);
  const mod = new WebAssembly.Module(bytes);
  const imports = WebAssembly.Module.imports(mod);
  const exportsInfo = WebAssembly.Module.exports(mod);
  const inst = new WebAssembly.Instance(mod, {});
  if (inst.exports.__wasm_call_ctors) inst.exports.__wasm_call_ctors();
  const pages = inst.exports.memory ? inst.exports.memory.buffer.byteLength / 65536 : 0;
  return { filePath, bytes, mod, inst, e: inst.exports, imports, exportsInfo, pages };
}

function hasHeapAlloc(m) {
  return !!(m.e.blood_alloc || m.e.rust_alloc || m.e.zig_alloc);
}

function alloc(m, n, align = 16) {
  if (m.e.blood_alloc) return m.e.blood_alloc(n, align) >>> 0;
  if (m.e.rust_alloc) return m.e.rust_alloc(n, align) >>> 0;
  if (m.e.zig_alloc) return m.e.zig_alloc(n, align) >>> 0;
  if (m.e.scratch_ptr) return m.e.scratch_ptr() >>> 0;
  return 1024; // Only for wasm-metadce export-stripped test modules
}

function free(m, ptr, n) {
  if (m.e.blood_free) m.e.blood_free(ptr, n);
  else if (m.e.rust_free) m.e.rust_free(ptr, n);
  else if (m.e.zig_free) m.e.zig_free(ptr, n);
}

function inspectSizes(name, group, allocatorKind, rawName, ozName) {
  const rawBuf = rawName ? fs.readFileSync(path.join(DIST, rawName)) : null;
  const ozBuf = fs.readFileSync(path.join(DIST, ozName));
  const ozGz = gz9(ozBuf);
  const ozBr = br11(ozBuf);
  const m = loadWasm(path.join(DIST, ozName));
  return {
    name,
    group,
    allocator: allocatorKind,
    raw_bytes: rawBuf ? rawBuf.length : null,
    oz_bytes: ozBuf.length,
    raw_gz9_bytes: rawBuf ? gz9(rawBuf).length : null,
    oz_gz9_bytes: ozGz.length,
    raw_br11_bytes: rawBuf ? br11(rawBuf).length : null,
    oz_br11_bytes: ozBr.length,
    raw_fits_qr: rawBuf ? rawBuf.length <= QR_LIMIT : null,
    oz_fits_qr: ozBuf.length <= QR_LIMIT,
    oz_gz9_fits_qr: ozGz.length <= QR_LIMIT,
    oz_br11_fits_qr: ozBr.length <= QR_LIMIT,
    oz_delta_vs_qr: ozBuf.length - QR_LIMIT,
    imports: m.imports.length,
    exports: m.exportsInfo.length,
    export_names: m.exportsInfo.map((x) => x.name),
    mem_pages_init: m.pages,
    sha256_raw: rawBuf ? sha256(rawBuf) : null,
    sha256_oz: sha256(ozBuf),
  };
}

function verifyAllocatorSanity(filePath) {
  const m = loadWasm(filePath);
  if (!hasHeapAlloc(m)) return;
  const mem = () => new Uint8Array(m.e.memory.buffer);
  const p1 = alloc(m, 4096, 16);
  const p2 = alloc(m, 64, 32);
  if (!p1 || !p2) throw new Error(`Alloc returned null in ${filePath}`);
  if (p1 % 16 !== 0 || p2 % 32 !== 0) {
    throw new Error(`Alignment failed in ${filePath}: p1=${p1}, p2=${p2}`);
  }
  const overlaps = p1 < p2 + 64 && p2 < p1 + 4096;
  if (overlaps) throw new Error(`Overlap in ${filePath}: p1=${p1}, p2=${p2}`);
  mem()[p1] = 0x5a;
  mem()[p1 + 4095] = 0xa5;
  mem()[p2] = 0x33;
  mem()[p2 + 63] = 0xcc;
  if (mem()[p1] !== 0x5a || mem()[p1 + 4095] !== 0xa5 || mem()[p2] !== 0x33 || mem()[p2 + 63] !== 0xcc) {
    throw new Error(`Memory integrity failed in ${filePath}`);
  }
  free(m, p2, 64);
  free(m, p1, 4096);
  const p3 = alloc(m, 4096, 16);
  if (!p3 || p3 % 16 !== 0) throw new Error(`Re-alloc failed in ${filePath}`);
  mem()[p3] = 0x77;
  if (mem()[p3] !== 0x77) throw new Error(`Re-alloc write failed in ${filePath}`);
  free(m, p3, 4096);
}

function verifyQrvm(m) {
  const mem = () => new Uint8Array(m.e.memory.buffer);
  const out = {};
  out.preset_count = m.e.preset_count() >>> 0;
  out.preset_lens = [0, 1, 2, 3].map((i) => m.e.preset_len(i) >>> 0);
  const p = alloc(m, 4096);
  const vec = Buffer.from('123456789');
  mem().set(vec, p);
  out.crc_vec = (m.e.crc32(p, vec.length) >>> 0).toString(16).toUpperCase();
  out.presets = [0, 1, 2].map((i) => {
    const n = m.e.preset_copy(i, p, 64) >>> 0;
    return Buffer.from(mem().subarray(p, p + n)).toString('hex');
  });
  out.renders = [];
  for (const id of [0, 1, 2]) {
    for (const f of [0, 7, 31]) {
      const c = (m.e.render_preset(id, f, 64, p, 4096) >>> 0)
        .toString(16)
        .padStart(8, '0')
        .toUpperCase();
      out.renders.push({ id, f, crc: c });
    }
  }
  const cp = hasHeapAlloc(m) ? alloc(m, 64) : p + 4096;
  const custom = Uint8Array.from([0x04,0x00,0x04,0x01,0x09,0x04,0x02,0x06,0x01,0x01,0x0C,0x00]);
  mem().set(custom, cp);
  out.custom_crc = (m.e.render_vm(cp, custom.length, 5, 64, 128, p, 4096) >>> 0)
    .toString(16)
    .padStart(8, '0')
    .toUpperCase();
  out.vm_exec_val = m.e.vm_exec(cp, custom.length, 13, 29, 5, 128) >>> 0;
  const modz = Uint8Array.from([0x01, 0x07, 0x01, 0x00, 0x0E, 0x00]);
  mem().set(modz, cp);
  out.mod_zero = m.e.vm_exec(cp, modz.length, 0, 0, 0, 64) >>> 0;
  const lp = Uint8Array.from([
    0x01,0x05, 0x05,0x00,
    0x01,0x00, 0x05,0x01,
    0x04,0x00, 0x0F, 28,
    0x04,0x01, 0x04,0x00, 0x06, 0x05,0x01,
    0x04,0x00, 0x01,0x01, 0x07, 0x05,0x00,
    0x13, 8,
    0x04,0x01, 0x00,
  ]);
  mem().set(lp, cp);
  out.loop_sum_1_to_5 = m.e.vm_exec(cp, lp.length, 0, 0, 0, 200) >>> 0;
  const inf = Uint8Array.from([0x13, 0x00]);
  mem().set(inf, cp);
  out.inf_loop_budget = m.e.vm_exec(cp, inf.length, 0, 0, 0, 50) >>> 0;
  if (hasHeapAlloc(m)) free(m, cp, 64);
  free(m, p, 4096);
  return out;
}

function benchQrvm(fileName) {
  const m = loadWasm(path.join(DIST, fileName));
  const mem = () => new Uint8Array(m.e.memory.buffer);
  const outPtr = alloc(m, 4096);
  const crcPtr = hasHeapAlloc(m) ? alloc(m, 4096) : outPtr + 4096;
  const crcBuf = new Uint8Array(4096);
  for (let i = 0; i < crcBuf.length; i++) crcBuf[i] = (i * 37 + 13) & 0xff;
  mem().set(crcBuf, crcPtr);

  const preset0 = measure(() => {
    let acc = 0;
    for (let f = 0; f < 16; f++) acc ^= m.e.render_preset(0, f, 64, outPtr, 4096) >>> 0;
    return acc;
  });
  const preset1 = measure(() => {
    let acc = 0;
    for (let f = 0; f < 16; f++) acc ^= m.e.render_preset(1, f, 64, outPtr, 4096) >>> 0;
    return acc;
  });
  const preset2 = measure(() => {
    let acc = 0;
    for (let f = 0; f < 16; f++) acc ^= m.e.render_preset(2, f, 64, outPtr, 4096) >>> 0;
    return acc;
  });
  const crc4k = measure(() => {
    let acc = 0;
    for (let i = 0; i < 200; i++) acc ^= m.e.crc32(crcPtr, 4096) >>> 0;
    return acc;
  });

  if (hasHeapAlloc(m)) free(m, crcPtr, 4096);
  free(m, outPtr, 4096);
  return {
    preset0_16f: preset0,
    preset1_16f: preset1,
    preset2_16f: preset2,
    crc32_4k_x200: crc4k,
  };
}

const PRESET_2 = Uint8Array.from([
  0x04,0x03,0x01,0x01,0x0D,0x05,0x03,
  0x04,0x00,0x04,0x03,0x07,0x05,0x00,
  0x04,0x01,0x04,0x03,0x07,0x05,0x01,
  0x04,0x00,0x02,0x08,
  0x04,0x01,0x02,0x08,
  0x06,0x01,0x03,0x0D,0x04,0x02,0x06,
  0x04,0x00,0x04,0x01,0x08,0x01,0x04,0x0D,0x04,0x02,0x07,
  0x0B,0x00,
]);

function benchVmOnly(ozFile) {
  const m = loadWasm(path.join(DIST, ozFile));
  const mem = () => new Uint8Array(m.e.memory.buffer);
  const cp = alloc(m, 64);
  mem().set(PRESET_2, cp);
  const res = measure(() => {
    let acc = 0;
    for (let f = 0; f < 4; f++) {
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          acc = (acc + (m.e.vm_exec(cp, PRESET_2.length, x, y, f, 128) & 0xff)) >>> 0;
        }
      }
    }
    return acc;
  });
  free(m, cp, 64);
  return { preset2_4f_js_loop: res };
}

const sizeSpecs = [
  // Full 7-export qrvm (size mode): stock Blood vs static-scratch Rust/Zig vs allocator Rust/Zig
  ['blood_qrvm_oz_flag', 'qrvm_size', 'blood_alloc', 'qrvm_blood.raw.wasm', 'qrvm_blood.oz.wasm'],
  ['blood_qrvm_opts', 'qrvm_size', 'blood_alloc', 'qrvm_blood_opts.raw.wasm', 'qrvm_blood_opts.oz.wasm'],
  ['blood_qrvm_nosimd', 'qrvm_size', 'blood_alloc', 'qrvm_blood_nosimd.raw.wasm', 'qrvm_blood_nosimd.oz.wasm'],
  ['blood_qrvm_metadce', 'qrvm_metadce', 'stripped*', null, 'qrvm_blood_metadce.oz.wasm'],
  ['rust_qrvm_z', 'qrvm_size', 'static_8k', 'qrvm_rust.raw.wasm', 'qrvm_rust.oz.wasm'],
  ['zig_qrvm_small', 'qrvm_size', 'static_8k', 'qrvm_zig.raw.wasm', 'qrvm_zig.oz.wasm'],
  ['rust_qrvm_dlmalloc', 'qrvm_alloc', 'dlmalloc', 'qrvm_rust_alloc.raw.wasm', 'qrvm_rust_alloc.oz.wasm'],
  ['zig_qrvm_wasmalloc', 'qrvm_alloc', 'BrkAllocator', 'qrvm_zig_alloc.raw.wasm', 'qrvm_zig_alloc.oz.wasm'],
  // Speed mode
  ['blood_qrvm_fast', 'qrvm_speed', 'blood_alloc', 'qrvm_blood_fast.raw.wasm', 'qrvm_blood_fast.oz.wasm'],
  ['rust_qrvm_fast', 'qrvm_speed', 'static_8k', 'qrvm_rust_fast.raw.wasm', 'qrvm_rust_fast.oz.wasm'],
  ['zig_qrvm_fast', 'qrvm_speed', 'static_8k', 'qrvm_zig_fast.raw.wasm', 'qrvm_zig_fast.oz.wasm'],
  ['rust_alloc_fast', 'qrvm_speed', 'dlmalloc', 'qrvm_rust_alloc_fast.raw.wasm', 'qrvm_rust_alloc_fast.oz.wasm'],
  ['zig_alloc_fast', 'qrvm_speed', 'BrkAllocator', 'qrvm_zig_alloc_fast.raw.wasm', 'qrvm_zig_alloc_fast.oz.wasm'],
  // Single-export vm_only
  ['blood_vm_only', 'vm_only', 'blood_alloc', 'vm_only_blood.raw.wasm', 'vm_only_blood.oz.wasm'],
  ['blood_vm_metadce', 'vm_only_metadce', 'stripped*', null, 'vm_only_blood_metadce.oz.wasm'],
  ['rust_vm_only', 'vm_only', 'static_256', 'vm_only_rust.raw.wasm', 'vm_only_rust.oz.wasm'],
  ['zig_vm_only', 'vm_only', 'static_256', 'vm_only_zig.raw.wasm', 'vm_only_zig.oz.wasm'],
  // Runtime floors (add_one)
  ['blood_floor', 'floor', 'blood_alloc', 'floor_blood.raw.wasm', 'floor_blood.oz.wasm'],
  ['rust_floor', 'floor', 'none', 'floor_rust.raw.wasm', 'floor_rust.oz.wasm'],
  ['zig_floor', 'floor', 'none', 'floor_zig.raw.wasm', 'floor_zig.oz.wasm'],
  ['rust_dlmalloc_floor', 'floor_alloc', 'dlmalloc', 'floor_rust_alloc.raw.wasm', 'floor_rust_alloc.oz.wasm'],
  ['zig_wasmalloc_floor', 'floor_alloc', 'BrkAllocator', 'floor_zig_alloc.raw.wasm', 'floor_zig_alloc.oz.wasm'],
];

const sizes = sizeSpecs.map((s) => inspectSizes(...s));

// Verify real allocator soundness (alloc/align/non-overlap/free/reuse)
for (const f of [
  'qrvm_blood.oz.wasm',
  'qrvm_rust_alloc.oz.wasm',
  'qrvm_zig_alloc.oz.wasm',
  'floor_blood.oz.wasm',
  'floor_rust_alloc.oz.wasm',
  'floor_zig_alloc.oz.wasm',
]) {
  verifyAllocatorSanity(path.join(DIST, f));
}

// Parity check across all qrvm modules (including allocator + metadce variants)
const qrvmOzFiles = [
  'qrvm_blood.oz.wasm',
  'qrvm_blood_opts.oz.wasm',
  'qrvm_blood_nosimd.oz.wasm',
  'qrvm_blood_metadce.oz.wasm',
  'qrvm_rust.oz.wasm',
  'qrvm_zig.oz.wasm',
  'qrvm_rust_alloc.oz.wasm',
  'qrvm_zig_alloc.oz.wasm',
  'qrvm_blood_fast.oz.wasm',
  'qrvm_rust_fast.oz.wasm',
  'qrvm_zig_fast.oz.wasm',
  'qrvm_rust_alloc_fast.oz.wasm',
  'qrvm_zig_alloc_fast.oz.wasm',
];
const refParity = verifyQrvm(loadWasm(path.join(DIST, qrvmOzFiles[0])));
const refStr = JSON.stringify(refParity);
for (const f of qrvmOzFiles.slice(1)) {
  const cur = JSON.stringify(verifyQrvm(loadWasm(path.join(DIST, f))));
  if (cur !== refStr) throw new Error(`Parity mismatch in ${f}`);
}

const speedQrvm = {};
for (const [label, file] of [
  ['blood_z', 'qrvm_blood.oz.wasm'],
  ['blood_z_raw', 'qrvm_blood.raw.wasm'],
  ['rust_z', 'qrvm_rust.oz.wasm'],
  ['zig_small', 'qrvm_zig.oz.wasm'],
  ['rust_dlmalloc_z', 'qrvm_rust_alloc.oz.wasm'],
  ['zig_wasmalloc_s', 'qrvm_zig_alloc.oz.wasm'],
  ['blood_fast_raw', 'qrvm_blood_fast.raw.wasm'],
  ['rust_fast_raw', 'qrvm_rust_fast.raw.wasm'],
  ['zig_fast_raw', 'qrvm_zig_fast.raw.wasm'],
  ['rust_dlmalloc_fast', 'qrvm_rust_alloc_fast.raw.wasm'],
  ['zig_wasmalloc_fast', 'qrvm_zig_alloc_fast.raw.wasm'],
]) {
  speedQrvm[label] = benchQrvm(file);
}
const refSinks = Object.fromEntries(Object.entries(speedQrvm.blood_z).map(([k, v]) => [k, v.sink]));
for (const [label, data] of Object.entries(speedQrvm)) {
  for (const [k, v] of Object.entries(data)) {
    if (v.sink !== refSinks[k]) throw new Error(`Sink mismatch ${label}.${k}: ${v.sink} vs ${refSinks[k]}`);
  }
}

const speedVmOnly = {};
for (const [label, file] of [
  ['blood_vm_only', 'vm_only_blood.oz.wasm'],
  ['blood_vm_metadce', 'vm_only_blood_metadce.oz.wasm'],
  ['rust_vm_only', 'vm_only_rust.oz.wasm'],
  ['zig_vm_only', 'vm_only_zig.oz.wasm'],
]) {
  speedVmOnly[label] = benchVmOnly(file);
}
const vmRefSink = speedVmOnly.blood_vm_only.preset2_4f_js_loop.sink;
for (const [label, d] of Object.entries(speedVmOnly)) {
  if (d.preset2_4f_js_loop.sink !== vmRefSink) {
    throw new Error(`vm_only sink mismatch ${label}`);
  }
}

// Save gzip-9 wrapped full Blood qrvm (clearly marked as gzip-wrapped)
fs.writeFileSync(
  path.join(DIST, 'qrvm_blood.oz.wasm.gz'),
  gz9(fs.readFileSync(path.join(DIST, 'qrvm_blood.oz.wasm'))),
);

const report = {
  qr_v40_l_binary_limit: QR_LIMIT,
  node_version: process.version,
  parity_verified: true,
  allocator_sanity_verified: true,
  parity_reference: refParity,
  sizes,
  speed_qrvm: speedQrvm,
  speed_vm_only: speedVmOnly,
};
fs.writeFileSync(path.join(DIST, 'bench_results.json'), JSON.stringify(report, null, 2));

console.log('\n=== SIZES (bytes; QR v40-L binary limit = 2953 B) ===');
console.log(
  'name'.padEnd(21),
  'alloc'.padEnd(13),
  'raw'.padStart(6),
  'oz'.padStart(6),
  'gz9(oz)'.padStart(8),
  'br11(oz)'.padStart(9),
  'i/e'.padStart(5),
  'oz<=2953'.padStart(9),
);
for (const s of sizes) {
  console.log(
    s.name.padEnd(21),
    s.allocator.padEnd(13),
    (s.raw_bytes === null ? '-' : String(s.raw_bytes)).padStart(6),
    String(s.oz_bytes).padStart(6),
    String(s.oz_gz9_bytes).padStart(8),
    String(s.oz_br11_bytes).padStart(9),
    `${s.imports}/${s.exports}`.padStart(5),
    String(s.oz_fits_qr ? 'YES' : 'NO').padStart(9),
  );
}

console.log('\n=== SPEED: qrvm (median ms, warmup=5, runs=25; lower is faster) ===');
console.log(
  'variant'.padEnd(19),
  'p0_16f'.padStart(9),
  'p1_16f'.padStart(9),
  'p2_16f'.padStart(9),
  'crc4kx200'.padStart(10),
);
for (const [k, v] of Object.entries(speedQrvm)) {
  console.log(
    k.padEnd(19),
    v.preset0_16f.median_ms.toFixed(3).padStart(9),
    v.preset1_16f.median_ms.toFixed(3).padStart(9),
    v.preset2_16f.median_ms.toFixed(3).padStart(9),
    v.crc32_4k_x200.median_ms.toFixed(3).padStart(10),
  );
}

console.log('\n=== SPEED: vm_only (16,384 JS->Wasm calls, median ms) ===');
for (const [k, v] of Object.entries(speedVmOnly)) {
  console.log(k.padEnd(19), v.preset2_4f_js_loop.median_ms.toFixed(3).padStart(9), 'ms');
}
console.log('\nAll parity, allocator sanity & sink checks verified identical. Wrote dist/bench_results.json');
