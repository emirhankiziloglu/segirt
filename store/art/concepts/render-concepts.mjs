// Run from any directory: node store/art/concepts/render-concepts.mjs
// Node built-ins only; uses the same isolated headless Edge pattern as ../render.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const edge = process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sizes = [256, 64, 32, 24, 16];
const concepts = [['sekme', 'Sekme'], ['segirt', 'Seğirt'], ['sekirtke', 'Sekirtke'], ['yazit', 'Yazıt']];
const backgrounds = [['dark', '#1F1F1F', '#F3F3F3'], ['light', '#F3F3F3', '#1F1F1F']];
const uri = file => `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`;
const current = { name: 'Mevcut', plate: uri(path.join(root, '..', 'segirt-mark.svg')), bare: uri(path.join(root, '..', 'segirt-mark-bare.svg')) };
const items = concepts.map(([id, name]) => ({ id, name, plate: uri(path.join(root, `${id}.svg`)), bare: uri(path.join(root, `${id}-bare.svg`)) }));
const css = `*{box-sizing:border-box}html,body{margin:0;background:transparent;font:14px 'Segoe UI',sans-serif}header{height:68px;padding:14px 24px;background:#18181B;color:#F3F3F3}h1{font-size:20px;margin:0 0 4px;font-weight:600}p{margin:0;font-size:12px}section{padding:0 24px}h2{margin:0;font-size:14px;font-weight:600}.row{display:flex;align-items:center;gap:20px}.label{width:108px;flex:none}.sample{width:110px;flex:none;text-align:center}.sample:nth-child(2){width:280px}.image{height:270px;display:flex;align-items:center;justify-content:center}img{display:block;flex:none}small{display:block;font-size:11px;height:18px}.tiny .image{height:84px}.tiny .sample:nth-child(2){width:110px}.tiny .row{height:112px}`;
function samples(item, kind, selected = sizes) {
  return selected.map(size => `<div class="sample"><div class="image"><img src="${item[kind]}" width="${size}" height="${size}" alt="${item.name} ${size} px"></div><small>${size} px</small></div>`).join('');
}
function section(item, kind, bg, selected = sizes) {
  const [label, color, ink] = bg;
  return `<section style="background:${color};color:${ink}"><div class="row"><div class="label"><h2>${item.name}</h2><p>${kind === 'plate' ? 'Plakalı' : 'Çıplak'} · ${label}</p></div>${samples(item, kind, selected)}</div></section>`;
}
function html(title, note, body) {
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${title}</title><style>${css}</style><header><h1>${title}</h1><p>${note}</p></header>${body}</html>`;
}
function render(filename, source, width, height) {
  const htmlFile = path.join(root, filename.replace(/\.png$/, '.html'));
  fs.writeFileSync(htmlFile, source);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-concepts-'));
  try {
    const result = spawnSync(edge, ['--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--hide-scrollbars', '--default-background-color=00000000', `--user-data-dir=${profile}`, `--screenshot=${path.join(root, filename)}`, `--window-size=${width},${height}`, '--force-device-scale-factor=1', '--virtual-time-budget=1500', pathToFileURL(htmlFile).href], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
    if (result.status !== 0) throw new Error(`Edge render failed (${filename}): ${result.error || result.stderr}`);
    const png = fs.readFileSync(path.join(root, filename));
    if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error(`Invalid PNG dimensions: ${filename}`);
    console.log(`${filename}: ${width} × ${height} OK`);
  } finally {
    // Delete only the exact unique profile created above, after checking its absolute location.
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('segirt-concepts-')) {
      try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* Edge can briefly retain a profile lock. */ }
    }
    fs.unlinkSync(htmlFile);
  }
}
for (const item of items) {
  render(`${item.id}-sheet.png`, html(`${item.name} / Segirt`, 'Doğal piksel boyutları · üstte plakalı, altta çıplak · %100 ölçekte inceleyin', ['plate', 'bare'].flatMap(kind => backgrounds.map(bg => section(item, kind, bg))).join('')), 976, 1220);
}
render('comparison-sheet.png', html('Segirt / dört kavram ve mevcut işaret', 'Her kavram: koyu ve açık zemin · 256, 64, 32, 24, 16 px · aynı SVG, optik boyut varyantı yok', [...items, current].flatMap(item => backgrounds.map(bg => section(item, 'plate', bg))).join('')), 976, 2948);
render('small-sizes-sheet.png', html('Segirt / küçük boyut kontrolü', '64, 32, 24, 16 px · plakalı ve çıplak · doğal piksel boyutları', `<main class="tiny">${[...items, current].flatMap(item => ['plate', 'bare'].flatMap(kind => backgrounds.map(bg => section(item, kind, bg, [64, 32, 24, 16])))).join('')}</main>`), 720, 2308);
