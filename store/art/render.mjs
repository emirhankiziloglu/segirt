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
// Exact geometry recovered from the supplied PNG and its existing branding SVG.
const strokes = '<path d="M676 300H446a126 126 0 0 0 0 252h132a126 126 0 0 1 0 252H330" fill="none" stroke="#FFFFFF" stroke-width="104" stroke-linecap="round" stroke-linejoin="round"/><path d="M640 228l92 72-92 72" fill="none" stroke="#2DD4BF" stroke-width="72" stroke-linecap="round" stroke-linejoin="round"/>';
const mark = '<rect x="48" y="48" width="928" height="928" rx="232" fill="#18181B"/>' + strokes;
const svg = (w, h, body, title, viewBox=`0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>`;
// Promotional framing changes only the square fill and adds a 2 px outline.
// Every use retains the same square dimensions, S/arrow paths and uniform scale.
const icon = (x,y,s,framed=false) => `<g transform="translate(${x} ${y}) scale(${s/1024})">${framed ? `<rect x="48" y="48" width="928" height="928" rx="232" fill="${C.mark}" stroke="${C.outline}" stroke-width="${2048/s}"/>`+strokes : mark}</g>`;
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
