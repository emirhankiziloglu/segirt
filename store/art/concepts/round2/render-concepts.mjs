// Run from any directory: node store/art/concepts/round2/render-concepts.mjs
// No npm dependencies. Reference SVGs are read only; every output stays in round2.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const edge = process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sizes = [256, 64, 32, 24, 16];
const uri = file => `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`;
const concepts = [['sekme', 'Sekme v2'], ['segirt', 'Sıçrayış S'], ['paralel', 'Paralel sekme'], ['atilim', 'Atılım']];
const items = concepts.map(([id, name]) => ({ id, name, plate: uri(path.join(root, `${id}.svg`)), bare: uri(path.join(root, `${id}-bare.svg`)), optical: uri(path.join(root, `${id}-16.svg`)), opticalBare: uri(path.join(root, `${id}-16-bare.svg`)) }));
const references = [
  { name: 'Tur 1 / Sekirtke', plate: uri(path.join(root, '..', 'sekirtke.svg')), bare: uri(path.join(root, '..', 'sekirtke-bare.svg')) },
  { name: 'Mevcut', plate: uri(path.join(root, '..', '..', 'segirt-mark.svg')), bare: uri(path.join(root, '..', '..', 'segirt-mark-bare.svg')) },
];
const backgrounds = [['Koyu', '#1F1F1F', '#F3F3F3'], ['Açık', '#F3F3F3', '#1F1F1F']];
const css = `*{box-sizing:border-box}html,body{margin:0;background:transparent;font:14px 'Segoe UI',sans-serif}header{height:76px;padding:14px 24px;background:#18181B;color:#F3F3F3}h1{font-size:20px;margin:0 0 5px;font-weight:600}p{margin:0;font-size:12px}section{padding:0 24px}h2{margin:0 0 4px;font-size:14px;font-weight:600}.row{display:flex;align-items:center;gap:20px}.label{width:132px;flex:none}.sample{width:110px;flex:none;text-align:center}.sample:nth-child(2){width:280px}.image{height:272px;display:flex;align-items:center;justify-content:center}img{display:block;flex:none}small{display:block;font-size:11px;height:24px}.tiny .image{height:80px}.tiny .sample:nth-child(2){width:110px}.tiny .row{height:112px}.pixel .row{height:240px}.pixel canvas{image-rendering:pixelated;margin:0 auto 8px;display:block}.pixel .sample{width:180px}.pixel .sample:nth-child(2){width:180px}`;
function source(item, kind, size) {
  return size <= 24 && item.optical ? item[kind === 'bare' ? 'opticalBare' : 'optical'] : item[kind];
}
function section(item, kind, bg, selected = sizes) {
  const [label, color, ink] = bg;
  return `<section style="background:${color};color:${ink}"><div class="row"><div class="label"><h2>${item.name}</h2><p>${kind === 'plate' ? 'Plakalı' : 'Çıplak'} · ${label}</p></div>${selected.map(size => `<div class="sample"><div class="image"><img src="${source(item, kind, size)}" width="${size}" height="${size}" alt="${item.name}"></div><small>${size} px${size <= 24 && item.optical ? ' · optik' : ''}</small></div>`).join('')}</div></section>`;
}
function html(title, note, body, script = '') {
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${title}</title><style>${css}</style><header><h1>${title}</h1><p>${note}</p></header>${body}${script}</html>`;
}
function render(filename, source, width, height) {
  const htmlFile = path.join(root, filename.replace(/\.png$/, '.html'));
  fs.writeFileSync(htmlFile, source);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'segirt-round2-'));
  try {
    const result = spawnSync(edge, ['--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--hide-scrollbars', '--default-background-color=00000000', `--user-data-dir=${profile}`, `--screenshot=${path.join(root, filename)}`, `--window-size=${width},${height}`, '--force-device-scale-factor=1', '--virtual-time-budget=2000', pathToFileURL(htmlFile).href], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
    if (result.status !== 0) throw new Error(`Edge render failed (${filename}): ${result.error || result.stderr}`);
    const png = fs.readFileSync(path.join(root, filename));
    if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error(`Invalid PNG dimensions: ${filename}`);
    console.log(`${filename}: ${width} × ${height} OK`);
  } finally {
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('segirt-round2-')) {
      try { fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* Edge may briefly retain its profile lock. */ }
    }
    fs.unlinkSync(htmlFile);
  }
}
for (const item of items) {
  render(`${item.id}-sheet.png`, html(`${item.name} / tur 2`, '256, 64, 32 px: ana çizim · 24 ve 16 px: ayrı optik çizim · %100 ölçekte inceleyin', ['plate', 'bare'].flatMap(kind => backgrounds.map(bg => section(item, kind, bg))).join('')), 1000, 1260);
}
render('comparison-sheet.png', html('Segirt / tur 2 ve referanslar', 'İlk dört adayda 24 ve 16 px optik sürümdür · tur 1 ve mevcut işaret özgün halleriyle gösterilir', [...items, ...references].flatMap(item => backgrounds.map(bg => section(item, 'plate', bg))).join('')), 1000, 3628);
render('small-sizes-sheet.png', html('Segirt / küçük boyutlar', '64, 32, 24, 16 px · son iki sütun: optik çizim · tüm örnekler doğal piksel boyutunda', `<main class="tiny">${[...items, ...references].flatMap(item => backgrounds.map(bg => section(item, 'plate', bg, [64, 32, 24, 16]))).join('')}</main>`), 720, 1420);
// This sheet enlarges the actual 16/24 px raster, not a vector rendered at a larger size.
const pixelBody = `<main class="pixel">${items.map(item => `<section style="background:#1F1F1F;color:#F3F3F3"><div class="row"><div class="label"><h2>${item.name}</h2></div>${[16, 24].flatMap(size => ['plate', 'optical'].map(kind => `<div class="sample"><canvas width="${size}" height="${size}" style="width:${size * 7}px;height:${size * 7}px" data-src="${item[kind]}"></canvas><small>${size} px × 7 · ${kind === 'optical' ? 'optik' : 'ana'}</small></div>`)).join('')}</div></section>`).join('')}</main>`;
render('optical-check-sheet.png', html('Segirt / gerçek piksel kontrolü', 'Her boyutta solda ana SVG, sağda optik SVG · pikseller 7× büyütülmüştür', pixelBody, `<script>for(const c of document.querySelectorAll('canvas')){const image=new Image();image.onload=()=>c.getContext('2d').drawImage(image,0,0,c.width,c.height);image.src=c.dataset.src;}</script>`), 1000, 1036);
