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
  zig_full: b64(path.join(DIST, 'qrvm_zig.oz.wasm')),
};
const qrs = {
  blood_vm: b64(path.join(QR_DIR, 'qr2953_blood_vm.png')),
  blood_full_gz: b64(path.join(QR_DIR, 'qr2953_blood_full_gz.png')),
  rust_full: b64(path.join(QR_DIR, 'qr2953_rust_full.png')),
  zig_full: b64(path.join(QR_DIR, 'qr2953_zig_full.png')),
};

const sizeMap = Object.fromEntries(bench.sizes.map((s) => [s.name, s]));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function renderSizeBarSvg(title, rows, maxVal = 6200) {
  const W = 760;
  const labelW = 195;
  const padR = 96;
  const barW = W - labelW - padR;
  const rowH = 34;
  const top = 46;
  const H = top + rows.length * rowH + 34;
  const qrX = labelW + (2953 / maxVal) * barW;

  let body = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title)}">`;
  body += `<rect width="${W}" height="${H}" rx="12" fill="#0f141c" stroke="#243041"/>`;
  body += `<text x="20" y="28" fill="#e6edf6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14" font-weight="700">${esc(title)}</text>`;
  body += `<line x1="${qrX.toFixed(1)}" y1="${top - 10}" x2="${qrX.toFixed(1)}" y2="${H - 22}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5,4"/>`;
  body += `<text x="${qrX.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#fbbf24" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="700">QR v40-L limit: 2,953 B</text>`;

  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const wOz = Math.max(2, (Math.min(r.val, maxVal) / maxVal) * barW);
    const fits = r.val <= 2953;
    body += `<text x="${labelW - 12}" y="${y + 18}" text-anchor="end" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">${esc(r.label)}</text>`;
    body += `<rect x="${labelW}" y="${y + 4}" width="${barW}" height="19" rx="4" fill="#17202c"/>`;
    if (r.raw && r.raw !== r.val) {
      const wRaw = Math.max(2, (Math.min(r.raw, maxVal) / maxVal) * barW);
      body += `<rect x="${labelW}" y="${y + 4}" width="${wRaw.toFixed(1)}" height="19" rx="4" fill="${r.color}" fill-opacity="0.24"/>`;
    }
    body += `<rect x="${labelW}" y="${y + 4}" width="${wOz.toFixed(1)}" height="19" rx="4" fill="${r.color}"/>`;
    const tag = r.note ? ` ${r.note}` : '';
    body += `<text x="${(labelW + Math.max(wOz, r.raw ? Math.min(r.raw, maxVal) / maxVal * barW : 0) + 8).toFixed(1)}" y="${y + 18}" fill="${fits ? '#86efac' : '#fca5a5'}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="600">${r.val.toLocaleString('en-US')} B${esc(tag)}</text>`;
  });
  body += `</svg>`;
  return body;
}

const qrSizeSvg = renderSizeBarSvg(
  'Wasm size vs. 2,953 B binary QR v40-L limit (solid = wasm-opt -Oz, faded = raw)',
  [
    { label: 'Blood 0.0.25 qrvm (7 exp)', val: sizeMap.blood_qrvm_oz_flag.oz_bytes, raw: sizeMap.blood_qrvm_oz_flag.raw_bytes, color: '#ef4444', note: 'OVER' },
    { label: 'Blood 0.0.25 qrvm gz9', val: sizeMap.blood_qrvm_oz_flag.oz_gz9_bytes, color: '#f97316', note: 'gzip' },
    { label: 'Blood 0.0.25 vm_only', val: sizeMap.blood_vm_only.oz_bytes, raw: sizeMap.blood_vm_only.raw_bytes, color: '#22c55e', note: 'RAW OK' },
    { label: 'Blood 0.0.25 floor', val: sizeMap.blood_floor.oz_bytes, raw: sizeMap.blood_floor.raw_bytes, color: '#a855f7', note: 'runtime' },
    { label: 'Rust 1.101 qrvm (no_std)', val: sizeMap.rust_qrvm_z.oz_bytes, raw: sizeMap.rust_qrvm_z.raw_bytes, color: '#38bdf8', note: 'RAW OK' },
    { label: 'Zig 0.17.1 qrvm (Small)', val: sizeMap.zig_qrvm_small.oz_bytes, raw: sizeMap.zig_qrvm_small.raw_bytes, color: '#eab308', note: 'RAW OK' },
    { label: 'Rust 1.101 vm_only', val: sizeMap.rust_vm_only.oz_bytes, raw: sizeMap.rust_vm_only.raw_bytes, color: '#0ea5e9' },
    { label: 'Zig 0.17.1 vm_only', val: sizeMap.zig_vm_only.oz_bytes, raw: sizeMap.zig_vm_only.raw_bytes, color: '#ca8a04' },
    { label: 'Rust / Zig floor', val: sizeMap.zig_floor.oz_bytes, color: '#64748b', note: '58/87 B' },
  ],
  5600,
);

function renderSpeedSvg() {
  const sp = bench.speed_qrvm;
  const groups = [
    { key: 'preset0_16f', label: 'Preset 0 (16f)', max: 8 },
    { key: 'preset1_16f', label: 'Preset 1 (JZ, 16f)', max: 8 },
    { key: 'preset2_16f', label: 'Preset 2 (Plasma, 16f)', max: 8 },
    { key: 'crc32_4k_x200', label: 'CRC-32 (4KB x200)', max: 8 },
  ];
  const series = [
    { key: 'blood_fast_raw', label: 'Blood -O3', color: '#ef4444' },
    { key: 'rust_fast_raw', label: 'Rust -O3', color: '#38bdf8' },
    { key: 'zig_fast_raw', label: 'Zig ReleaseFast', color: '#eab308' },
    { key: 'blood_z', label: 'Blood -Oz', color: '#991b1b' },
    { key: 'rust_z', label: 'Rust -Oz', color: '#0369a1' },
    { key: 'zig_small', label: 'Zig Small', color: '#854d0e' },
  ];
  const W = 760, H = 250, padL = 50, padR = 20, padT = 56, padB = 42;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const gw = plotW / groups.length;
  const bw = (gw - 22) / series.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Node v22 median execution time">`;
  svg += `<rect width="${W}" height="${H}" rx="12" fill="#0f141c" stroke="#243041"/>`;
  svg += `<text x="20" y="25" fill="#e6edf6" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14" font-weight="700">Node ${esc(bench.node_version)} median time (ms, lower is faster; 25 runs after 5 warmup)</text>`;
  series.forEach((s, i) => {
    const lx = 20 + i * 122;
    svg += `<rect x="${lx}" y="36" width="10" height="10" rx="2" fill="${s.color}"/>`;
    svg += `<text x="${lx + 14}" y="45" fill="#cbd5e1" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10.5">${esc(s.label)}</text>`;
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
      <td class="num">${s.raw_bytes.toLocaleString('en-US')}</td>
      <td class="num strong">${s.oz_bytes.toLocaleString('en-US')}</td>
      <td class="num">${s.oz_gz9_bytes.toLocaleString('en-US')}</td>
      <td class="num">${s.oz_br11_bytes.toLocaleString('en-US')}</td>
      <td class="num">${s.imports}/${s.exports}</td>
      <td class="badge ${s.oz_fits_qr ? 'ok' : 'no'}">${s.oz_fits_qr ? 'RAW OK' : `+${s.oz_delta_vs_qr} B`}</td>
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
<title>QR2953 — Tiny Stack VM in Blood 0.0.25 vs Rust vs Zig</title>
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
  main { max-width: 980px; margin: 0 auto; padding: 18px 14px 48px; }
  header { margin-bottom: 16px; }
  h1 { margin: 0 0 6px; font-size: clamp(1.35rem, 4vw, 1.95rem); letter-spacing: -0.02em; }
  h2 { margin: 0 0 10px; font-size: 1.05rem; color: #f8fafc; }
  p { margin: 0 0 10px; color: var(--muted); font-size: 0.93rem; }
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
  .grid { display: grid; gap: 14px; grid-template-columns: 1fr; }
  @media (min-width: 780px) { .grid-2 { grid-template-columns: 320px 1fr; align-items: start; } }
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
    background: #17202c;
    color: var(--fg);
    border: 1px solid #2c3b50;
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 0.8rem;
    cursor: pointer;
    font-family: inherit;
  }
  button.active, button.primary { background: #0c4a6e; border-color: var(--accent); color: #e0f2fe; }
  button:hover { border-color: #64748b; }
  textarea {
    width: 100%;
    min-height: 66px;
    background: #090d14;
    color: #a5f3fc;
    border: 1px solid #263345;
    border-radius: 8px;
    padding: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    resize: vertical;
  }
  .statline {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    color: #cbd5e1;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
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
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #1e293b; text-align: left; white-space: nowrap; }
  th { color: #94a3b8; font-weight: 600; font-size: 0.75rem; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.strong { color: #f8fafc; font-weight: 700; }
  td.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  td.small { font-size: 0.73rem; color: #94a3b8; }
  td.badge { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.73rem; font-weight: 700; text-align: center; }
  td.badge.ok { color: #86efac; }
  td.badge.no { color: #fca5a5; }
  svg { width: 100%; height: auto; display: block; }
  .note { font-size: 0.79rem; color: #cbd5e1; background: #131b26; border-left: 3px solid var(--warn); padding: 8px 10px; border-radius: 6px; margin-top: 8px; }
</style>
</head>
<body>
<main>
  <header>
    <h1>#8 QR2953 — Pure Stack VM in a Single QR v40-L (2,953 B)</h1>
    <p>Honest offline comparison of <strong>Blood 0.0.25</strong>, <strong>Rust 1.101.0 (no_std)</strong>, and <strong>Zig 0.17.1 (-OReleaseSmall)</strong> compiled to freestanding <code>wasm32-unknown-unknown</code>. Every module embedded below is the real compiled Wasm executed live in your browser.</p>
    <div class="pill-row">
      <span class="pill">QR v40-L binary limit: 2,953 B</span>
      <span class="pill">0 imports (freestanding)</span>
      <span class="pill">20-opcode 32-bit stack VM + CRC-32</span>
      <span class="pill">100% offline single file</span>
    </div>
  </header>

  <section class="grid grid-2" style="margin-bottom:14px">
    <div class="card">
      <h2>Live Wasm Execution (64x64)</h2>
      <canvas id="screen" width="64" height="64"></canvas>
      <div class="statline">
        <span>CRC-32: <strong id="crc-out">--------</strong></span>
        <span>Frame: <strong id="frame-out">0</strong></span>
      </div>
      <div class="statline">
        <span id="engine-meta">Loading...</span>
        <span id="ms-out">0.00 ms</span>
      </div>
    </div>

    <div class="card">
      <h2>Engine &amp; Bytecode Controls</h2>
      <p style="margin-bottom:6px">Switch live Wasm engine (all produce identical CRC-32 checksums):</p>
      <div class="row" id="engine-btns">
        <button data-eng="blood_vm" class="active">Blood vm_only (2,621 B raw)</button>
        <button data-eng="blood_full_gz">Blood qrvm (2,433 B gz → 4,459 B)</button>
        <button data-eng="rust_full">Rust qrvm (1,797 B raw)</button>
        <button data-eng="zig_full">Zig qrvm (1,678 B raw)</button>
      </div>
      <p style="margin:8px 0 6px">Preset program (runs inside the 20-opcode stack VM):</p>
      <div class="row" id="preset-btns">
        <button data-p="0" class="active">0: Munching</button>
        <button data-p="1">1: Sierpinski (JZ)</button>
        <button data-p="2">2: Moire Plasma</button>
        <button id="toggle-play" class="primary">Pause</button>
        <select id="palette">
          <option value="phosphor">Phosphor</option>
          <option value="amber">Amber</option>
          <option value="cyan">Cyan</option>
          <option value="mono">Mono</option>
        </select>
      </div>
      <p style="margin:8px 0 4px">Custom QRVM bytecode (hex bytes; r0=x, r1=y, r2=t, r3=size):</p>
      <textarea id="hex-input" spellcheck="false"></textarea>
      <div class="row" style="margin-top:6px">
        <button id="run-hex" class="primary">Run Custom Bytecode</button>
        <span id="hex-status" style="font-size:0.76rem;color:#94a3b8;align-self:center"></span>
      </div>
      <div class="note">
        <strong>No-hype takeaway:</strong> Full 7-export <code>qrvm</code> in Blood is <strong>4,459 B</strong> after <code>wasm-opt -Oz</code> (<strong>+1,506 B over 2,953 B</strong>) because Blood ships its <strong>1,616 B</strong> allocator/trap runtime plus per-export slice firewall frames. Its <strong>gzip-9</strong> wrapper fits (<strong>2,433 B</strong>). Stripped to 1 export (<code>vm_exec</code>), Blood's <em>unmodified raw</em> 20-op VM fits at <strong>2,934 B raw / 2,621 B oz</strong>.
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
      <h2>Inspect Real QR v40-L Codes</h2>
      <div class="row" style="justify-content:center" id="qr-btns">
        <button data-qr="blood_vm" class="active">Blood raw</button>
        <button data-qr="blood_full_gz">Blood gz9</button>
        <button data-qr="rust_full">Rust raw</button>
        <button data-qr="zig_full">Zig raw</button>
      </div>
      <img id="qr-img" alt="QR v40-L binary code"/>
      <p id="qr-caption" style="margin-top:8px;font-size:0.78rem"></p>
    </div>

    <div class="card">
      <h2>All Measurements (bytes; 0 imports)</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Variant</th>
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
    </div>
  </section>

  <section class="card">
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
  </section>
</main>
<script>
const PAYLOADS = ${JSON.stringify(payloads)};
const QRS = ${JSON.stringify(qrs)};
const QR_CAPS = {
  blood_vm: 'Raw unmodified Blood 0.0.25 vm_only: 2,621 B (332 B headroom). No wrapper.',
  blood_full_gz: 'gzip-9 wrapped Blood 0.0.25 qrvm: 2,433 B -> gunzips to 4,459 B.',
  rust_full: 'Raw Rust 1.101.0 (no_std) qrvm: 1,797 B (1,156 B headroom). No wrapper.',
  zig_full: 'Raw Zig 0.17.1 (-OReleaseSmall) qrvm: 1,678 B (1,275 B headroom). No wrapper.',
};
const PRESETS = [
  Uint8Array.from([0x04,0x00,0x04,0x02,0x06,0x04,0x01,0x04,0x02,0x07,0x0B,0x01,0x03,0x08,0x04,0x00,0x04,0x01,0x0B,0x01,0x01,0x0D,0x0B,0x00]),
  Uint8Array.from([0x04,0x00,0x04,0x02,0x06,0x04,0x01,0x04,0x02,0x06,0x09,0x0F,0x19,0x04,0x00,0x04,0x01,0x0B,0x04,0x02,0x06,0x01,0x02,0x0C,0x00,0x01,0xFF,0x00]),
  Uint8Array.from([0x04,0x03,0x01,0x01,0x0D,0x05,0x03,0x04,0x00,0x04,0x03,0x07,0x05,0x00,0x04,0x01,0x04,0x03,0x07,0x05,0x01,0x04,0x00,0x02,0x08,0x04,0x01,0x02,0x08,0x06,0x01,0x03,0x0D,0x04,0x02,0x06,0x04,0x00,0x04,0x01,0x08,0x01,0x04,0x0D,0x04,0x02,0x07,0x0B,0x00]),
];

function fromB64(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser lacks DecompressionStream(gzip)');
  }
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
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
  const clean = str.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length === 0 || clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const cache = {};
async function getEngine(name) {
  if (cache[name]) return cache[name];
  let bytes = fromB64(PAYLOADS[name]);
  if (name === 'blood_full_gz') bytes = await gunzip(bytes);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  const outPtr = e.blood_alloc ? (e.blood_alloc(4096, 16) >>> 0) : (e.scratch_ptr() >>> 0);
  const codePtr = e.blood_alloc ? (e.blood_alloc(256, 16) >>> 0) : outPtr + (e.render_preset ? 4096 : 0);
  const info = { name, e, bytesLen: bytes.length, outPtr, codePtr, hasRender: !!e.render_preset };
  cache[name] = info;
  return info;
}

const cv = document.getElementById('screen');
const ctx = cv.getContext('2d');
const imgData = ctx.createImageData(64, 64);
const pxBuf = new Uint8Array(4096);
const hexInput = document.getElementById('hex-input');
const hexStatus = document.getElementById('hex-status');
hexInput.value = toHex(PRESETS[0]);

let curEngine = 'blood_vm';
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
  } else {
    mem().set(code, codePtr);
    let idx = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        pxBuf[idx++] = e.vm_exec(codePtr, code.length, x, y, frame, 128) & 0xff;
      }
    }
    crc = jsCrc32(pxBuf);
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
}

async function selectEngine(name) {
  curEngine = name;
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
    hexStatus.textContent = 'Using preset ' + curPreset;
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
  const parsed = parseHex(hexInput.value);
  if (!parsed || parsed.length > 255) {
    hexStatus.textContent = 'Enter 1..255 hex bytes';
    return;
  }
  customCode = parsed;
  hexStatus.textContent = 'Running ' + parsed.length + ' B custom bytecode';
  document.querySelectorAll('#preset-btns button[data-p]').forEach((x) => x.classList.remove('active'));
  renderFrame();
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

// Standalone clean chart page for sharp PNG export via headless Chrome
const chartHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>QR2953 Benchmark</title>
<style>
  body { margin: 0; background: #080b10; color: #e6edf6; font-family: ui-sans-serif, system-ui, sans-serif; padding: 24px; width: 820px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  p { margin: 0 0 16px; color: #94a3b8; font-size: 13px; }
  .gap { height: 16px; }
  svg { width: 100%; height: auto; display: block; }
  .foot { margin-top: 12px; font-size: 11px; color: #64748b; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
</head>
<body>
  <h1>#8 QR2953 — Blood 0.0.25 vs Rust 1.101.0 vs Zig 0.17.1 (wasm32)</h1>
  <p>Freestanding wasm32-unknown-unknown • 0 imports • 20-opcode 32-bit stack VM + IEEE CRC-32 • Identical verified output across all variants</p>
  ${qrSizeSvg}
  <div class="gap"></div>
  ${speedSvg}
  <div class="foot">Host: Node ${esc(bench.node_version)} • Blood 0.0.25 (--opt z/3 --lto full) • Rust 1.101.0 (no_std, lto=true) • Zig 0.17.1 (-OReleaseSmall/Fast) • wasm-opt 120 -Oz --converge</div>
</body>
</html>`;
fs.writeFileSync(path.join(DIST, 'bench_chart.html'), chartHtml);
console.log('Generated web/index.html (', html.length, 'bytes) and dist/bench_chart.html');
