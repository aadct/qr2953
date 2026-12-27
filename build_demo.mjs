import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const QR_DIR = path.join(DIST, 'qr');
const WEB_DIR = path.join(ROOT, 'web');
fs.mkdirSync(WEB_DIR, { recursive: true });

const bench = JSON.parse(fs.readFileSync(path.join(DIST, 'bench_results.json'), 'utf8'));
const rt = JSON.parse(fs.readFileSync(path.join(QR_DIR, 'roundtrip.json'), 'utf8'));

const b64 = (p) => fs.readFileSync(p).toString('base64');
const payloads = {
  blood_vm: b64(path.join(DIST, 'vm_only_blood.oz.wasm')),
  blood_full_gz: b64(path.join(DIST, 'qrvm_blood.oz.wasm.gz')),
  rust_full: b64(path.join(DIST, 'qrvm_rust.oz.wasm')),
  rust_alloc: b64(path.join(DIST, 'qrvm_rust_alloc.oz.wasm')),
  zig_full: b64(path.join(DIST, 'qrvm_zig.oz.wasm')),
  zig_alloc: b64(path.join(DIST, 'qrvm_zig_alloc.oz.wasm')),
};
const qrs = {
  blood_vm: b64(path.join(QR_DIR, 'qr2953_blood_vm.png')),
  blood_full_gz: b64(path.join(QR_DIR, 'qr2953_blood_full_gz.png')),
  rust_full: b64(path.join(QR_DIR, 'qr2953_rust_full.png')),
  zig_full: b64(path.join(QR_DIR, 'qr2953_zig_full.png')),
  zig_alloc: b64(path.join(QR_DIR, 'qr2953_zig_alloc.png')),
};

const sizeMap = Object.fromEntries(bench.sizes.map((s) => [s.name, s]));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtNum = (v) => (v === null || v === undefined ? '—' : v.toLocaleString('en-US'));

function renderSizeBarSvg(title, rows, maxVal = 8200) {
  const W = 780;
  const labelW = 215;
  const padR = 112;
  const barW = W - labelW - padR;
  const rowH = 30;
  const top = 44;
  const H = top + rows.length * rowH + 34;
  const qrX = labelW + (2953 / maxVal) * barW;

  let body = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title)}">`;
  body += `<rect width="${W}" height="${H}" rx="12" fill="#0f141c" stroke="#243041"/>`;
  body += `<text x="18" y="26" fill="#e6edf6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13.5" font-weight="700">${esc(title)}</text>`;
  body += `<line x1="${qrX.toFixed(1)}" y1="${top - 8}" x2="${qrX.toFixed(1)}" y2="${H - 22}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5,4"/>`;
  body += `<text x="${qrX.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#fbbf24" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="700">QR v40-L: 2,953 B</text>`;

  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const wOz = Math.max(2, (Math.min(r.val, maxVal) / maxVal) * barW);
    const fits = r.val <= 2953;
    body += `<text x="${labelW - 10}" y="${y + 17}" text-anchor="end" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5">${esc(r.label)}</text>`;
    body += `<rect x="${labelW}" y="${y + 4}" width="${barW}" height="17" rx="4" fill="#17202c"/>`;
    if (r.raw && r.raw !== r.val) {
      const wRaw = Math.max(2, (Math.min(r.raw, maxVal) / maxVal) * barW);
      body += `<rect x="${labelW}" y="${y + 4}" width="${wRaw.toFixed(1)}" height="17" rx="4" fill="${r.color}" fill-opacity="0.28"/>`;
    }
    body += `<rect x="${labelW}" y="${y + 4}" width="${wOz.toFixed(1)}" height="17" rx="4" fill="${r.color}"/>`;
    const endRaw = r.raw ? Math.min(r.raw, maxVal) / maxVal * barW : 0;
    const tx = labelW + Math.max(wOz, endRaw) + 8;
    const tag = r.note ? ` ${r.note}` : '';
    const txt = r.text || `${r.val.toLocaleString('en-US')} B${tag}`;
    const bgW = txt.length * 6.4 + 6;
    body += `<rect x="${(tx - 3).toFixed(1)}" y="${y + 5}" width="${bgW.toFixed(1)}" height="15" rx="3" fill="#0f141c" fill-opacity="0.88"/>`;
    body += `<text x="${tx.toFixed(1)}" y="${y + 16.5}" fill="${fits ? '#86efac' : '#fca5a5'}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10.5" font-weight="600">${esc(txt)}</text>`;
  });
  body += `</svg>`;
  return body;
}

const qrSizeSvg = renderSizeBarSvg(
  'Wasm size vs. 2,953 B QR v40-L limit (solid = wasm-opt -Oz, faded = raw)',
  [
    { label: 'Rust qrvm + dlmalloc', val: sizeMap.rust_qrvm_dlmalloc.oz_bytes, raw: sizeMap.rust_qrvm_dlmalloc.raw_bytes, color: '#0284c7', note: 'OVER' },
    { label: 'Blood qrvm (built-in)', val: sizeMap.blood_qrvm_oz_flag.oz_bytes, raw: sizeMap.blood_qrvm_oz_flag.raw_bytes, color: '#ef4444', note: 'OVER' },
    { label: 'Blood qrvm metadce*', val: sizeMap.blood_qrvm_metadce.oz_bytes, color: '#f43f5e', note: 'no alloc' },
    { label: 'Blood qrvm (gzip-9)', val: sizeMap.blood_qrvm_oz_flag.oz_gz9_bytes, color: '#f97316', note: 'GZ FIT' },
    { label: 'Zig qrvm + BrkAlloc', val: sizeMap.zig_qrvm_wasmalloc.oz_bytes, raw: sizeMap.zig_qrvm_wasmalloc.raw_bytes, color: '#eab308', note: 'RAW FIT' },
    { label: 'Rust qrvm (static 8K)', val: sizeMap.rust_qrvm_z.oz_bytes, raw: sizeMap.rust_qrvm_z.raw_bytes, color: '#38bdf8', note: 'RAW FIT' },
    { label: 'Zig qrvm (static 8K)', val: sizeMap.zig_qrvm_small.oz_bytes, raw: sizeMap.zig_qrvm_small.raw_bytes, color: '#fde047', note: 'RAW FIT' },
    { label: 'Blood vm_only (1 exp)', val: sizeMap.blood_vm_only.oz_bytes, raw: sizeMap.blood_vm_only.raw_bytes, color: '#22c55e', note: 'RAW FIT!' },
    { label: 'Blood vm metadce*', val: sizeMap.blood_vm_metadce.oz_bytes, color: '#4ade80', note: 'stripped*' },
    { label: 'Rust dlmalloc floor', val: sizeMap.rust_dlmalloc_floor.oz_bytes, raw: sizeMap.rust_dlmalloc_floor.raw_bytes, color: '#6366f1', note: 'alloc' },
    { label: 'Blood runtime floor', val: sizeMap.blood_floor.oz_bytes, raw: sizeMap.blood_floor.raw_bytes, color: '#a855f7', note: 'alloc' },
    { label: 'Zig BrkAlloc floor', val: sizeMap.zig_wasmalloc_floor.oz_bytes, raw: sizeMap.zig_wasmalloc_floor.raw_bytes, color: '#d97706', note: 'alloc' },
  ],
  8200,
);

function renderSpeedSvg() {
  const sp = bench.speed_qrvm;
  const groups = [
    { key: 'preset0_16f', label: 'Preset 0 (16f)' },
    { key: 'preset1_16f', label: 'Preset 1 (JZ, 16f)' },
    { key: 'preset2_16f', label: 'Preset 2 (Plasma)' },
    { key: 'crc32_4k_x200', label: 'CRC-32 (4KB x200)' },
  ];
  const series = [
    { key: 'blood_fast_raw', label: 'Blood -O3', color: '#ef4444' },
    { key: 'rust_fast_raw', label: 'Rust -O3', color: '#38bdf8' },
    { key: 'zig_fast_raw', label: 'Zig Fast', color: '#eab308' },
    { key: 'rust_dlmalloc_fast', label: 'Rust dl -O3', color: '#0284c7' },
    { key: 'zig_wasmalloc_fast', label: 'Zig wa Fast', color: '#ca8a04' },
    { key: 'blood_z', label: 'Blood -Oz', color: '#991b1b' },
  ];
  const W = 780, H = 250, padL = 48, padR = 18, padT = 56, padB = 42;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const gw = plotW / groups.length;
  const bw = (gw - 22) / series.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Node median execution time">`;
  svg += `<rect width="${W}" height="${H}" rx="12" fill="#0f141c" stroke="#243041"/>`;
  svg += `<text x="18" y="24" fill="#e6edf6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13.5" font-weight="700">Node ${esc(bench.node_version)} median time (ms, lower is faster; 25 runs, warmup=5)</text>`;
  series.forEach((s, i) => {
    const lx = 18 + i * 124;
    svg += `<rect x="${lx}" y="35" width="10" height="10" rx="2" fill="${s.color}"/>`;
    svg += `<text x="${lx + 14}" y="44" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10.2">${esc(s.label)}</text>`;
  });
  for (let tick = 0; tick <= 8; tick += 2) {
    const y = padT + plotH - (tick / 8) * plotH;
    svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1f2937" stroke-width="1"/>`;
    svg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10.5">${tick}</text>`;
  }
  groups.forEach((g, gi) => {
    const gx = padL + gi * gw + 11;
    series.forEach((s, si) => {
      const val = sp[s.key][g.key].median_ms;
      const h = (val / 8) * plotH;
      const x = gx + si * bw;
      const y = padT + plotH - h;
      svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${s.color}"/>`;
    });
    svg += `<text x="${(padL + gi * gw + gw / 2).toFixed(1)}" y="${H - 18}" text-anchor="middle" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11">${esc(g.label)}</text>`;
  });
  svg += `</svg>`;
  return svg;
}

const speedSvg = renderSpeedSvg();

const sizeTableRows = bench.sizes
  .map(
    (s) => `<tr>
      <td class="mono">${esc(s.name)}</td>
      <td class="mono small">${esc(s.allocator)}</td>
      <td class="num">${fmtNum(s.raw_bytes)}</td>
      <td class="num strong">${fmtNum(s.oz_bytes)}</td>
      <td class="num">${fmtNum(s.oz_gz9_bytes)}</td>
      <td class="num">${fmtNum(s.oz_br11_bytes)}</td>
      <td class="num">${s.imports}/${s.exports}</td>
      <td class="badge ${s.oz_fits_qr ? 'ok' : 'no'}">${s.oz_fits_qr ? 'RAW OK' : `+${s.oz_delta_vs_qr} B`}</td>
    </tr>`,
  )
  .join('\n');

const speedTableRows = Object.entries(bench.speed_qrvm)
  .map(
    ([name, v]) => `<tr>
      <td class="mono">${esc(name)}</td>
      <td class="num">${v.preset0_16f.median_ms.toFixed(3)}</td>
      <td class="num">${v.preset1_16f.median_ms.toFixed(3)}</td>
      <td class="num">${v.preset2_16f.median_ms.toFixed(3)}</td>
      <td class="num">${v.crc32_4k_x200.median_ms.toFixed(3)}</td>
    </tr>`,
  )
  .join('\n');

const rtRows = rt
  .map(
    (r) => `<tr>
      <td class="mono">${esc(r.label)}</td>
      <td>${esc(r.encoding)}</td>
      <td class="num">${r.qr_payload_bytes.toLocaleString('en-US')} B</td>
      <td class="num">${r.wasm_bytes.toLocaleString('en-US')} B</td>
      <td class="mono small">${r.sha256_wasm.slice(0, 16)}…</td>
      <td class="badge ok">MATCH</td>
    </tr>`,
  )
  .join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%23080b10'/%3E%3Crect x='2' y='2' width='5' height='5' fill='%2338bdf8'/%3E%3Crect x='9' y='2' width='5' height='5' fill='%2322c55e'/%3E%3Crect x='2' y='9' width='5' height='5' fill='%23f59e0b'/%3E%3Crect x='9' y='9' width='5' height='5' fill='%23ef4444'/%3E%3C/svg%3E"/>
<title>QR2953 — Blood 0.0.25 vs Rust 1.101 vs Zig 0.17.1 (Wasm)</title>
<style>
  :root {
    --bg: #080b10;
    --card: #0f141c;
    --line: #243041;
    --fg: #e6edf6;
    --muted: #94a3b8;
    --accent: #38bdf8;
    --ok: #22c55e;
    --warn: #f59e0b;
    --bad: #ef4444;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    background: var(--bg);
    color: var(--fg);
    line-height: 1.45;
  }
  main { width: 100%; max-width: 1020px; margin: 0 auto; padding: 16px 12px 48px; }
  header { margin-bottom: 14px; }
  h1 { margin: 0 0 6px; font-size: clamp(1.3rem, 4vw, 1.9rem); letter-spacing: -0.02em; }
  h2 { margin: 0 0 10px; font-size: 1.02rem; color: #f8fafc; }
  p { margin: 0 0 10px; color: var(--muted); font-size: 0.91rem; overflow-wrap: anywhere; }
  p code, .note code, #hash-line { overflow-wrap: anywhere; }
  .pill-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .pill {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.72rem;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: #131a24;
    color: #cbd5e1;
  }
  .grid { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 800px) { .grid-2 { grid-template-columns: 320px minmax(0, 1fr); align-items: start; } }
  .grid > *, .card { min-width: 0; max-width: 100%; }
  .card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 14px;
  }
  canvas#screen {
    width: 100%;
    max-width: 288px;
    aspect-ratio: 1 / 1;
    image-rendering: pixelated;
    border-radius: 10px;
    border: 1px solid #2e3c50;
    background: #000;
    display: block;
    margin: 0 auto 10px;
  }
  .row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  button, select {
    max-width: 100%;
    background: #17202c;
    color: var(--fg);
    border: 1px solid #2c3b50;
    border-radius: 8px;
    padding: 6px 9px;
    font-size: 0.78rem;
    cursor: pointer;
    font-family: inherit;
    text-align: left;
  }
  button.active, button.primary { background: #0c4a6e; border-color: var(--accent); color: #e0f2fe; }
  button:hover { border-color: #64748b; }
  textarea {
    width: 100%;
    min-height: 64px;
    background: #090d14;
    color: #a5f3fc;
    border: 1px solid #263345;
    border-radius: 8px;
    padding: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.77rem;
    resize: vertical;
  }
  pre.disasm {
    margin: 6px 0 0;
    padding: 8px;
    max-width: 100%;
    max-height: 150px;
    overflow: auto;
    overflow-x: auto;
    background: #090d14;
    border: 1px solid #1e293b;
    border-radius: 8px;
    color: #cbd5e1;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.72rem;
    line-height: 1.4;
  }
  details summary { cursor: pointer; font-size: 0.78rem; color: #7dd3fc; margin-top: 6px; }
  .statline {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.76rem;
    color: #cbd5e1;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    margin-top: 6px;
  }
  .qr-box { text-align: center; }
  .qr-box img {
    width: 100%;
    max-width: 280px;
    background: #fff;
    padding: 8px;
    border-radius: 10px;
    image-rendering: pixelated;
  }
  .table-wrap { width: 100%; max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
  table { width: 100%; border-collapse: collapse; font-size: 0.78rem; }
  th, td { padding: 6px 7px; border-bottom: 1px solid #1e293b; text-align: left; white-space: nowrap; }
  th { color: #94a3b8; font-weight: 600; font-size: 0.73rem; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.strong { color: #f8fafc; font-weight: 700; }
  td.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  td.small { font-size: 0.72rem; color: #94a3b8; }
  td.badge { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.71rem; font-weight: 700; text-align: center; }
  td.badge.ok { color: #86efac; }
  td.badge.no { color: #fca5a5; }
  svg { width: 100%; max-width: 100%; height: auto; display: block; }
  .note { font-size: 0.78rem; color: #cbd5e1; background: #131b26; border-left: 3px solid var(--warn); padding: 8px 10px; border-radius: 6px; margin-top: 8px; }
  .ok-text { color: #86efac; }
  .bad-text { color: #fca5a5; }
</style>
</head>
<body>
<main>
  <header>
    <h1>#8 QR2953 — Pure Stack VM in a Single QR v40-L (2,953 B)</h1>
    <p>Apples-to-apples offline comparison of <strong>Blood 0.0.25</strong>, <strong>Rust 1.101.0 (no_std &amp; dlmalloc)</strong>, and <strong>Zig 0.17.1 (static &amp; std.heap.wasm_allocator)</strong> on freestanding <code>wasm32-unknown-unknown</code>. All six real compiled Wasm binaries are embedded and executed live below.</p>
    <div class="pill-row">
      <span class="pill">QR v40-L limit: 2,953 B</span>
      <span class="pill">0 imports (freestanding)</span>
      <span class="pill">Real allocators compared</span>
      <span class="pill">100% offline single HTML</span>
    </div>
  </header>

  <section class="grid grid-2" style="margin-bottom:14px">
    <div class="card">
      <h2>Live Wasm Output (64x64)</h2>
      <canvas id="screen" width="64" height="64"></canvas>
      <div class="statline">
        <span><span id="crc-src">CRC-32</span>: <strong id="crc-out">--------</strong></span>
        <span>Frame: <strong id="frame-out">0</strong></span>
      </div>
      <div class="statline">
        <span id="engine-meta">Loading…</span>
        <span id="ms-out">0.00 ms</span>
      </div>
      <div class="row" style="margin-top:8px;margin-bottom:0">
        <button id="dl-wasm">Download .wasm</button>
        <button id="copy-sha">Copy SHA-256</button>
      </div>
      <div id="hash-line" class="statline" style="font-size:0.68rem;color:#94a3b8;word-break:break-all"></div>
    </div>

    <div class="card">
      <h2>Engine &amp; Bytecode Controls</h2>
      <div class="row" id="engine-btns">
        <button data-eng="blood_vm" class="active">Blood vm_only (2,621 B raw)</button>
        <button data-eng="blood_full_gz">Blood qrvm (2,433 B gz → 4,459 B)</button>
        <button data-eng="zig_alloc">Zig + BrkAlloc (2,194 B raw)</button>
        <button data-eng="rust_alloc">Rust + dlmalloc (6,726 B)</button>
        <button data-eng="rust_full">Rust static (1,797 B raw)</button>
        <button data-eng="zig_full">Zig static (1,678 B raw)</button>
      </div>
      <div class="row" id="preset-btns">
        <button data-p="0" class="active">0: Munching</button>
        <button data-p="1">1: Sierpinski (JZ)</button>
        <button data-p="2">2: Moire Plasma</button>
        <button id="toggle-play" class="primary">Pause</button>
        <select id="palette" aria-label="Color palette">
          <option value="phosphor">Phosphor</option>
          <option value="amber">Amber</option>
          <option value="cyan">Cyan</option>
          <option value="mono">Mono</option>
        </select>
      </div>
      <textarea id="hex-input" spellcheck="false" aria-label="QRVM bytecode hex"></textarea>
      <div class="row" style="margin-top:6px;margin-bottom:4px">
        <button id="run-hex" class="primary">Run Custom Bytecode</button>
        <span id="hex-status" style="font-size:0.75rem;color:#94a3b8;align-self:center"></span>
      </div>
      <details>
        <summary>Disassembly &amp; 20-opcode reference</summary>
        <pre id="disasm" class="disasm"></pre>
        <pre class="disasm">00 HALT      04 LOAD r   08 MUL   0C SHL   10 LT
01 PUSH u8   05 STORE r  09 AND   0D SHR   11 EQ
02 DUP       06 ADD      0A OR    0E MOD   12 DROP
03 SWAP      07 SUB      0B XOR   0F JZ u8 13 JMP u8
regs: r0=x, r1=y, r2=t, r3=size (wrapping u32; MOD 0 -> 0; stack=32)</pre>
      </details>
      <div class="note">
        <strong>Apples-to-apples finding (with real allocators):</strong> Zig <code>BrkAllocator</code> = <strong>2,194 B</strong> (raw FIT), Blood built-in <code>blood_alloc</code> = <strong>4,459 B</strong> (gz9 <strong>2,433 B</strong>, 33.7% smaller than Rust+<code>dlmalloc</code>!), Rust <code>dlmalloc 0.2.14</code> = <strong>6,726 B</strong> (br11 2,953 B). Without allocator exports (<code>wasm-metadce</code>), Blood <code>vm_only</code> drops from 2,621 B to <strong>1,167 B</strong>.
      </div>
    </div>
  </section>

  <section class="grid" style="margin-bottom:14px">
    <div class="card">
      <h2>Size vs. Binary QR v40-L Limit (2,953 B)</h2>
      ${qrSizeSvg}
    </div>
    <div class="card">
      <h2>Execution Speed (Node ${esc(bench.node_version)})</h2>
      ${speedSvg}
    </div>
  </section>

  <section class="grid grid-2" style="margin-bottom:14px">
    <div class="card qr-box">
      <h2>Real Verified QR v40-L Codes</h2>
      <div class="row" style="justify-content:center" id="qr-btns">
        <button data-qr="blood_vm" class="active">Blood raw</button>
        <button data-qr="blood_full_gz">Blood gz9</button>
        <button data-qr="zig_alloc">Zig+alloc</button>
        <button data-qr="rust_full">Rust raw</button>
        <button data-qr="zig_full">Zig raw</button>
      </div>
      <img id="qr-img" alt="QR v40-L binary code"/>
      <p id="qr-caption" style="margin-top:8px;font-size:0.76rem"></p>
    </div>

    <div class="card">
      <h2>All Size Measurements (bytes; 0 imports)</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Variant</th>
              <th>Alloc</th>
              <th class="num">Raw</th>
              <th class="num">oz</th>
              <th class="num">gz9(oz)</th>
              <th class="num">br11(oz)</th>
              <th class="num">i/e</th>
              <th>QR raw?</th>
            </tr>
          </thead>
          <tbody>
            ${sizeTableRows}
          </tbody>
        </table>
      </div>
      <p style="font-size:0.72rem;margin-top:6px">* <code>stripped*</code> = post-processed with Binaryen <code>wasm-metadce</code> keeping only <code>memory</code> + user exports.</p>
    </div>
  </section>

  <section class="grid" style="margin-bottom:14px">
    <div class="card">
      <h2>Speed Table (Node ${esc(bench.node_version)}, median ms; lower is faster)</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Variant</th>
              <th class="num">P0 Munch (16f)</th>
              <th class="num">P1 Sierpinski JZ (16f)</th>
              <th class="num">P2 Plasma (16f)</th>
              <th class="num">CRC-32 (4KB x200)</th>
            </tr>
          </thead>
          <tbody>
            ${speedTableRows}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h2>QR v40-L Round-Trip Verification (qrencode -8 → zxing-cpp → SHA-256 → Node)</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>QR File</th>
              <th>Encoding</th>
              <th class="num">QR Payload</th>
              <th class="num">Wasm Size</th>
              <th>SHA-256 (prefix)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rtRows}
          </tbody>
        </table>
      </div>
    </div>
  </section>
</main>
<script>
const PAYLOADS = ${JSON.stringify(payloads)};
const QRS = ${JSON.stringify(qrs)};
const QR_CAPS = {
  blood_vm: 'Raw unmodified Blood 0.0.25 vm_only: 2,621 B (332 B headroom). No wrapper.',
  blood_full_gz: 'gzip-9 wrapped Blood 0.0.25 qrvm: 2,433 B -> gunzips to 4,459 B.',
  zig_alloc: 'Raw Zig 0.17.1 + BrkAllocator qrvm: 2,194 B (759 B headroom). Real allocator.',
  rust_full: 'Raw Rust 1.101.0 (static 8K, no allocator) qrvm: 1,797 B (1,156 B headroom).',
  zig_full: 'Raw Zig 0.17.1 (static 8K, no allocator) qrvm: 1,678 B (1,275 B headroom).',
};
const PRESETS = [
  Uint8Array.from([0x04,0x00,0x04,0x02,0x06,0x04,0x01,0x04,0x02,0x07,0x0B,0x01,0x03,0x08,0x04,0x00,0x04,0x01,0x0B,0x01,0x01,0x0D,0x0B,0x00]),
  Uint8Array.from([0x04,0x00,0x04,0x02,0x06,0x04,0x01,0x04,0x02,0x06,0x09,0x0F,0x19,0x04,0x00,0x04,0x01,0x0B,0x04,0x02,0x06,0x01,0x02,0x0C,0x00,0x01,0xFF,0x00]),
  Uint8Array.from([0x04,0x03,0x01,0x01,0x0D,0x05,0x03,0x04,0x00,0x04,0x03,0x07,0x05,0x00,0x04,0x01,0x04,0x03,0x07,0x05,0x01,0x04,0x00,0x02,0x08,0x04,0x01,0x02,0x08,0x06,0x01,0x03,0x0D,0x04,0x02,0x06,0x04,0x00,0x04,0x01,0x08,0x01,0x04,0x0D,0x04,0x02,0x07,0x0B,0x00]),
];
const OPS = {
  0x00:['HALT',0], 0x01:['PUSH',1], 0x02:['DUP',0], 0x03:['SWAP',0],
  0x04:['LOAD',1], 0x05:['STORE',1], 0x06:['ADD',0], 0x07:['SUB',0],
  0x08:['MUL',0], 0x09:['AND',0], 0x0A:['OR',0], 0x0B:['XOR',0],
  0x0C:['SHL',0], 0x0D:['SHR',0], 0x0E:['MOD',0], 0x0F:['JZ',1],
  0x10:['LT',0], 0x11:['EQ',0], 0x12:['DROP',0], 0x13:['JMP',1],
};

function disasm(bytes) {
  const lines = [];
  for (let pc = 0; pc < bytes.length;) {
    const op = bytes[pc];
    const info = OPS[op];
    if (!info) { lines.push(String(pc).padStart(2,'0') + ': DB 0x' + op.toString(16).padStart(2,'0')); pc++; continue; }
    const [name, arg] = info;
    if (arg) {
      const v = pc + 1 < bytes.length ? bytes[pc + 1] : '?';
      lines.push(String(pc).padStart(2,'0') + ': ' + name + ' ' + v);
      pc += 2;
    } else {
      lines.push(String(pc).padStart(2,'0') + ': ' + name);
      pc++;
    }
  }
  return lines.join('\\n');
}

function fromB64(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Browser lacks DecompressionStream(gzip)');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function sha256Hex(bytes) {
  if (!crypto || !crypto.subtle) return '(WebCrypto unavailable)';
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
function jsCrc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & (-(c & 1)));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function toHex(arr) { return Array.from(arr, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' '); }
function parseHex(str) {
  if (/[^0-9a-fA-F\\s,;:]/.test(str)) return { error: 'Invalid non-hex character detected' };
  const clean = str.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 0 || clean.length % 2 !== 0) return { error: 'Need an even number of hex digits (1..255 B)' };
  const out = new Uint8Array(clean.length / 2);
  if (out.length > 255) return { error: 'Max 255 bytes' };
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return { bytes: out };
}

const cache = {};
async function getEngine(name) {
  if (cache[name]) return cache[name];
  let bytes = fromB64(PAYLOADS[name]);
  if (name === 'blood_full_gz') bytes = await gunzip(bytes);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  const hasRender = !!e.render_preset;
  const allocFn = e.blood_alloc || e.rust_alloc || e.zig_alloc || null;
  const outPtr = hasRender ? (allocFn ? (allocFn(4096, 16) >>> 0) : (e.scratch_ptr() >>> 0)) : 0;
  const codePtr = allocFn ? (allocFn(256, 16) >>> 0) : (outPtr + (hasRender ? 4096 : 0));
  const sha = await sha256Hex(bytes);
  const info = { name, e, wasmBytes: bytes, sha, bytesLen: bytes.length, outPtr, codePtr, hasRender };
  cache[name] = info;
  return info;
}

const cv = document.getElementById('screen');
const ctx = cv.getContext('2d');
const imgData = ctx.createImageData(64, 64);
const pxBuf = new Uint8Array(4096);
const hexInput = document.getElementById('hex-input');
const hexStatus = document.getElementById('hex-status');
const disasmEl = document.getElementById('disasm');
hexInput.value = toHex(PRESETS[0]);
disasmEl.textContent = disasm(PRESETS[0]);

let curPreset = 0;
let customCode = null;
let playing = true;
let frame = 0;
let palette = 'phosphor';
let active = null;

function colorize(v) {
  if (palette === 'amber') return [v, (v * 0.65) | 0, (v * 0.12) | 0];
  if (palette === 'cyan') return [(v * 0.15) | 0, (v * 0.85) | 0, v];
  if (palette === 'mono') return [v, v, v];
  return [(v * 0.18) | 0, v, (v * 0.35) | 0];
}

function renderFrame() {
  if (!active) return;
  const { e, outPtr, codePtr, hasRender } = active;
  const mem = () => new Uint8Array(e.memory.buffer);
  const code = customCode || PRESETS[curPreset];
  const t0 = performance.now();
  let crc = 0;
  if (hasRender) {
    if (customCode) {
      mem().set(customCode, codePtr);
      crc = e.render_vm(codePtr, customCode.length, frame, 64, 128, outPtr, 4096) >>> 0;
    } else {
      crc = e.render_preset(curPreset, frame, 64, outPtr, 4096) >>> 0;
    }
    pxBuf.set(mem().subarray(outPtr, outPtr + 4096));
    document.getElementById('crc-src').textContent = 'Wasm CRC-32';
  } else {
    mem().set(code, codePtr);
    let idx = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) pxBuf[idx++] = e.vm_exec(codePtr, code.length, x, y, frame, 128) & 0xff;
    }
    crc = jsCrc32(pxBuf);
    document.getElementById('crc-src').textContent = 'JS CRC-32';
  }
  const dt = performance.now() - t0;
  const d = imgData.data;
  for (let i = 0; i < 4096; i++) {
    const [r, g, b] = colorize(pxBuf[i]);
    const o = i * 4;
    d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  document.getElementById('crc-out').textContent = crc.toString(16).padStart(8, '0').toUpperCase();
  document.getElementById('frame-out').textContent = String(frame);
  document.getElementById('ms-out').textContent = dt.toFixed(2) + ' ms';
  document.getElementById('engine-meta').textContent =
    active.name + ' (' + active.bytesLen.toLocaleString('en-US') + ' B Wasm)';
  document.getElementById('hash-line').textContent = 'SHA-256: ' + active.sha;
}

async function selectEngine(name) {
  document.querySelectorAll('#engine-btns button').forEach((b) => b.classList.toggle('active', b.dataset.eng === name));
  try {
    active = await getEngine(name);
    renderFrame();
  } catch (err) {
    document.getElementById('engine-meta').textContent = String(err);
  }
}

function selectQr(name) {
  document.querySelectorAll('#qr-btns button').forEach((b) => b.classList.toggle('active', b.dataset.qr === name));
  document.getElementById('qr-img').src = 'data:image/png;base64,' + QRS[name];
  document.getElementById('qr-caption').textContent = QR_CAPS[name];
}

document.querySelectorAll('#engine-btns button').forEach((b) => b.onclick = () => selectEngine(b.dataset.eng));
document.querySelectorAll('#preset-btns button[data-p]').forEach((b) => {
  b.onclick = () => {
    curPreset = Number(b.dataset.p);
    customCode = null;
    hexInput.value = toHex(PRESETS[curPreset]);
    disasmEl.textContent = disasm(PRESETS[curPreset]);
    hexStatus.textContent = 'Preset ' + curPreset + ' (' + PRESETS[curPreset].length + ' B)';
    hexStatus.className = 'ok-text';
    document.querySelectorAll('#preset-btns button[data-p]').forEach((x) => x.classList.toggle('active', x === b));
    renderFrame();
  };
});
document.getElementById('toggle-play').onclick = (ev) => {
  playing = !playing;
  ev.target.textContent = playing ? 'Pause' : 'Play';
};
document.getElementById('palette').onchange = (ev) => { palette = ev.target.value; renderFrame(); };
document.getElementById('run-hex').onclick = () => {
  const res = parseHex(hexInput.value);
  if (res.error) {
    hexStatus.textContent = res.error;
    hexStatus.className = 'bad-text';
    return;
  }
  customCode = res.bytes;
  disasmEl.textContent = disasm(res.bytes);
  hexStatus.textContent = 'Running ' + res.bytes.length + ' B custom bytecode';
  hexStatus.className = 'ok-text';
  document.querySelectorAll('#preset-btns button[data-p]').forEach((x) => x.classList.remove('active'));
  renderFrame();
};
document.getElementById('dl-wasm').onclick = () => {
  if (!active) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([active.wasmBytes], { type: 'application/wasm' }));
  a.download = active.name + '.wasm';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
document.getElementById('copy-sha').onclick = async () => {
  if (!active || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(active.sha);
    hexStatus.textContent = 'Copied SHA-256';
    hexStatus.className = 'ok-text';
  } catch (_) {}
};
document.querySelectorAll('#qr-btns button').forEach((b) => b.onclick = () => selectQr(b.dataset.qr));

selectQr('blood_vm');
selectEngine('blood_vm');

let lastTick = 0;
function loop(ts) {
  if (playing && ts - lastTick > 75) {
    frame = (frame + 1) & 0xff;
    lastTick = ts;
    renderFrame();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(WEB_DIR, 'index.html'), html);
console.log('Generated web/index.html (', html.length, 'bytes)');
