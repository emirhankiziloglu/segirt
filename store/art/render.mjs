// Run from any directory: node store/art/render.mjs
// No npm dependencies. Windows / Edge and Segoe UI are required for rendering.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const edge = process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
const outline = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(src, 'outline-wordmark.ps1')], { encoding: 'utf8', windowsHide: true });
if (outline.status !== 0) throw new Error(outline.stderr || outline.error || 'Wordmark outlining failed');
const word = JSON.parse(fs.readFileSync(path.join(src, 'wordmark-path.json'), 'utf8'));
const C = { bg: '#0D1110', mark: '#1B1B1D', outline: '#2C3533', white: '#FFFFFF', teal: '#2DD4BF', muted: '#B5C4C1', line: '#34423F', panel: '#1A2220' };
// The mark, drawn by Emirhan Kızıloğlu (same geometry as branding/segirt-mark.svg): two strokes dashing forward.
const markPath = 'M64.9 358.3C-1.8 358.1 2.8 358.3 -0.0 356.2C-4.2 353.1 -1.4 346.8 5.1 344.6C9.2 343.2 16.6 343.2 42.0 344.3C87.9 346.5 112.9 343.7 144.4 333.2C164.2 326.6 176.1 321.5 191.4 313.2C232.4 291.2 261.2 262.1 292.6 210.7C296.9 203.6 302.7 194.4 306.0 189.6C313.1 178.9 326.7 156.9 334.3 143.5C367.0 86.2 407.5 45.6 457.0 20.9C478.7 10.0 504.5 2.9 532.4 -0.1C543.5 -1.2 994.5 -0.7 998.2 0.5C1002.5 1.8 1003.3 5.8 999.9 8.4C997.2 10.4 994.5 11.0 983.2 11.8C935.1 15.5 881.5 27.1 844.5 41.9C789.1 64.0 755.7 90.6 728.6 134.4C727.1 136.9 724.1 141.6 722.0 144.9C717.1 152.6 716.0 154.4 710.7 163.6C708.3 167.7 705.6 172.3 704.7 173.7C703.8 175.1 701.2 179.6 698.9 183.6C677.4 221.3 657.9 244.3 629.8 265.4C599.4 288.2 565.9 300.3 521.1 304.8C514.2 305.5 421.1 305.9 413.0 305.3C404.5 304.6 401.5 302.5 402.8 298.0C404.3 293.1 410.7 289.9 423.4 287.6C460.1 281.2 488.6 270.3 511.8 253.9C536.1 236.8 554.3 217.9 575.5 187.8C586.4 172.4 590.3 166.2 611.0 131.6C616.9 122.0 619.3 118.1 626.9 106.4C643.2 81.1 658.5 64.0 677.7 49.6C696.0 35.8 689.3 32.9 653.0 38.6C602.4 46.6 562.6 63.2 528.9 90.4C496.0 117.0 474.0 145.6 431.5 217.2C415.8 243.6 397.5 269.5 383.0 285.9C346.3 327.3 288.5 352.5 217.7 357.9C209.0 358.5 172.3 358.7 64.9 358.3Z';
// Bare: the whole drawing in teal, uncropped, for dark backgrounds.
const strokes = `<path transform="translate(62 351.5) scale(.9)" fill="#2DD4BF" d="${markPath}"/>`;
// Tile: teal rounded square, dark strokes whose tails run off the tile edge (the nested svg crops them).
const mark = `<rect x="48" y="48" width="928" height="928" rx="232" fill="#2DD4BF"/><svg x="48" y="48" width="928" height="928" viewBox="48 48 928 928" overflow="hidden"><path transform="translate(-60.0 311.3) scale(1.120)" fill="#0F1514" d="${markPath}"/></svg>`;
const svg = (w, h, body, title, viewBox=`0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>`;
// Every use keeps the same tile and stroke geometry at a uniform scale.
const icon = (x,y,s) => `<g transform="translate(${x} ${y}) scale(${s/1024})">${mark}</g>`;
const name = (x,y,w,color=C.white) => `<path fill="${color}" transform="translate(${x} ${y}) scale(${w/word.width})" d="${word.d}"/>`;
const text = (x,y,size,value,color=C.white,weight=400) => `<text x="${x}" y="${y}" fill="${color}" font-family="Segoe UI, sans-serif" font-size="${size}" font-weight="${weight}">${value}</text>`;
const rect = (x,y,w,h,fill,r=0,stroke='none') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const bg = (w,h) => rect(0,0,w,h,C.bg);
const line = (x1,y1,x2,y2,color=C.line,width=1) => `<path d="M${x1} ${y1}H${x2}" transform="translate(0 ${y2-y1})" stroke="${color}" stroke-width="${width}"/>`;
const fileIcon = (x,y) => `<g transform="translate(${x} ${y})" fill="none" stroke="${C.muted}" stroke-width="2" stroke-linejoin="round"><path d="M0 0h18l9 9v29H0Z M18 0v9h9 M7 21h13 M7 27h10"/></g>`;
// Deliberately stylised window, not a screenshot or claim about download speed.
function windowArt(x,y,scale=1) {
  let a = rect(0,0,800,500,C.panel,22,C.line);
  a += icon(22,17,36) + text(70,43,20,'Segirt',C.white,600);
  a += '<g stroke="#82928E" stroke-width="1.5" fill="none"><path d="M672 32h13 M758 26l12 12m0-12-12 12"/><rect x="715" y="26" width="12" height="12" rx="1"/></g>';
  a += line(0,68,800,68) + text(38,123,30,'İndirmeler',C.white,600);
  a += rect(620,94,142,40,C.teal,8) + text(637,121,17,'+ Bağlantı ekle',C.bg,600);
  a += line(38,154,762,154);
  a += fileIcon(42,190) + text(92,210,23,'Arşiv.zip',C.white,600) + text(92,241,17,'İndiriliyor',C.teal);
  a += text(701,211,18,'%68',C.muted) + rect(92,262,650,5,'#35433F',2.5) + rect(92,262,442,5,C.teal,2.5);
  a += line(38,297,762,297);
  a += fileIcon(42,325) + text(92,345,23,'Fotoğraflar.zip',C.white,600) + text(92,377,17,'Tamamlandı',C.muted);
  a += '<path d="M714 350l8 8 15-18" fill="none" stroke="#2DD4BF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
  a += line(38,407,762,407);
  a += fileIcon(42,433) + text(92,456,23,'Sunum.pdf',C.white,600) + text(645,456,17,'Sırada',C.muted);
  return `<g transform="translate(${x} ${y}) scale(${scale})">${a}</g>`;
}
const outputs = [];
function asset(filename,w,h,body,title,output=filename.replace(/\.svg$/,'.png')) {
  const s = svg(w,h,body,title);
  fs.writeFileSync(path.join(src,filename),s);
  outputs.push({ source:filename, output, width:w, height:h });
}
function vector(filename,w,h,body,title,viewBox) {
  const s=svg(w,h,body,title,viewBox);
  fs.writeFileSync(path.join(src,filename),s);
  fs.writeFileSync(path.join(root,filename),s);
}
vector('segirt-mark.svg',1024,1024,mark,'Segirt');
vector('segirt-mark-bare.svg',1024,1024,strokes,'Segirt');
for(const [suffix,color] of [['',C.white],['-light','#18181B']])
  vector(`segirt-lockup${suffix}.svg`,900,256,icon(0,0,256,suffix==='')+name(302,38,550,color),'Segirt','8 8 848 240');

asset('promo-small-440x280.svg',440,280,bg(440,280)+icon(38,58,164,true)+name(211,112,184),'Segirt');
asset('promo-marquee-1400x560.svg',1400,560,bg(1400,560)+icon(64,153,150,true)+name(240,195,350)+text(78,355,31,'Hızlı, sade indirme yöneticisi',C.muted)+windowArt(728,104,.75),'Segirt — Hızlı, sade indirme yöneticisi');
asset('logo-300x300.svg',300,300,icon(0,0,300),'Segirt');
// The visible left block and the 530 px window both centre on y=540.
asset('msstore-hero-1920x1080.svg',1920,1080,bg(1920,1080)+icon(102,300,164,true)+name(298,345,355)+text(112,604,66,'İndirmeleriniz',C.white,600)+text(112,688,66,'tek bir yerde.',C.white,600)+text(115,765,32,'Hızlı, sade indirme yöneticisi',C.muted)+windowArt(950,275,1.06),'Segirt — İndirmeleriniz tek bir yerde');
// Visible square: 616 px (57% of canvas); 39 px gap above the outlined wordmark.
asset('msstore-tile-1080x1080.svg',1080,1080,bg(1080,1080)+icon(200,96,680,true)+name(310,783,460),'Segirt');
asset('lockup-preview-900x560.svg',900,560,bg(900,280)+rect(0,280,900,280,'#F5F7F6')+`<g transform="translate(0 12)">${fs.readFileSync(path.join(root,'segirt-lockup.svg'),'utf8')}</g><g transform="translate(0 292)">${fs.readFileSync(path.join(root,'segirt-lockup-light.svg'),'utf8')}</g>`,'Segirt — koyu ve açık zemin logo kontrolü');
outputs.push({source:'segirt-mark.svg',output:'mark-render-1024.png',width:1024,height:1024});
fs.writeFileSync(path.join(src,'manifest.json'),JSON.stringify(outputs,null,2)+'\n');

for (const item of outputs) {
  const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><style>html,body{margin:0;width:${item.width}px;height:${item.height}px;overflow:hidden;background:transparent}svg{display:block}</style>${fs.readFileSync(path.join(src,item.source),'utf8')}</html>`;
  const htmlFile=path.join(src,item.source.replace(/\.svg$/,'.html'));
  fs.writeFileSync(htmlFile,html);
  // A separate temporary profile prevents a running interactive Edge from taking this request.
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'segirt-art-'));
  const result=spawnSync(edge,['--headless=new','--no-sandbox','--disable-gpu-sandbox','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--hide-scrollbars','--default-background-color=00000000',`--user-data-dir=${profile}`,`--screenshot=${path.join(root,item.output)}`,`--window-size=${item.width},${item.height}`,'--force-device-scale-factor=1','--virtual-time-budget=1500',pathToFileURL(htmlFile).href],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:2*1024*1024});
  if(result.status!==0) throw new Error(`Edge render failed (${item.output}): ${result.error || result.stderr}`);
  const png=fs.readFileSync(path.join(root,item.output));
  if(png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') throw new Error(`Invalid PNG: ${item.output}`);
  const actual=[png.readUInt32BE(16),png.readUInt32BE(20)];
  if(actual[0]!==item.width || actual[1]!==item.height) throw new Error(`PNG size mismatch: ${item.output}: ${actual}`);
  console.log(`${item.output}: ${actual.join(' × ')} OK`);
  // Only delete the exact unique temporary directory created above.
  const resolved=path.resolve(profile), temporary=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(temporary) && path.basename(resolved).startsWith('segirt-art-')) {
    try { fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:200}); } catch { /* Edge may still hold its temporary profile briefly. */ }
  }
}
const qa=spawnSync(ps,['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(src,'verify-art.ps1')],{encoding:'utf8',windowsHide:true,timeout:60000});
if(qa.status!==0) throw new Error(qa.stderr || 'Artwork verification failed');
console.log(qa.stdout.trim());
