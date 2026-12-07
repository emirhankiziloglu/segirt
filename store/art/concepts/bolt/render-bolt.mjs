// Render all previews with headless Edge. All files, including the isolated
// browser profile, stay in this directory. No npm dependencies.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.dirname(fileURLToPath(import.meta.url));
const edge=process.env.EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const clean=fs.readFileSync(path.join(root,'segirt-bolt.svg'),'utf8');
const trace=fs.readFileSync(path.join(root,'traced.svg'),'utf8');
const mark=clean.match(/<path[\s\S]*?\/>/)[0];
const old=trace.match(/<path[\s\S]*?\/>/)[0].replace('fill="#F97316"','fill="#FF0000" opacity="0.5"');
const report=JSON.parse(fs.readFileSync(path.join(root,'segirt-bolt-deviation.json'),'utf8'));
const b=report.bounds;
const minX=Math.floor(b.minX*10)/10,minY=Math.floor(b.minY*10)/10;
const maxX=Math.ceil(b.maxX*10)/10,maxY=Math.ceil(b.maxY*10)/10;
const viewBox=[minX,minY,maxX-minX,maxY-minY].map(v=>Number(v.toFixed(1))).join(' ');
fs.writeFileSync(path.join(root,'segirt-bolt-bare.svg'),`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n  ${mark.replace('fill="#F97316"','fill="currentColor"')}\n</svg>\n`);
const overlay=clean.replace(mark,old+'\n'+mark.replace('fill="#F97316"','fill="#F97316" opacity="0.65"'));
fs.writeFileSync(path.join(root,'segirt-bolt-overlay.svg'),overlay);
const renders=[1024,32,16].map(size=>({name:`segirt-bolt-${size}`,size,svg:clean}));
renders.push({name:'segirt-bolt-overlay',size:1024,svg:overlay});
for(const item of renders){
  const htmlFile=path.join(root,`.${item.name}.html`);
  const output=path.join(root,`${item.name}.png`);
  fs.writeFileSync(htmlFile,`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${item.size}px;height:${item.size}px;overflow:hidden;background:transparent}svg{display:block;width:${item.size}px;height:${item.size}px}</style>${item.svg}`);
  const profile=fs.mkdtempSync(path.join(root,'.edge-bolt-'));
  const args=['--headless=new','--no-sandbox','--disable-gpu-sandbox','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-extensions','--hide-scrollbars','--default-background-color=00000000',`--user-data-dir=${profile}`,`--screenshot=${output}`,`--window-size=${item.size},${item.size}`,'--force-device-scale-factor=1','--virtual-time-budget=1500',pathToFileURL(htmlFile).href];
  const result=spawnSync(edge,args,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:2*1024*1024});
  if(result.status!==0)throw new Error(result.error || result.stderr);
  const png=fs.readFileSync(output),width=png.readUInt32BE(16),height=png.readUInt32BE(20);
  if(width!==item.size || height!==item.size)throw new Error(`Unexpected dimensions ${width}x${height}`);
  console.log(`${item.name}.png: ${width}x${height}`);
  fs.unlinkSync(htmlFile);
  const resolved=path.resolve(profile);
  if(path.dirname(resolved)===root && path.basename(resolved).startsWith('.edge-bolt-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:200});}catch{console.log(`Profile still locked: ${path.basename(profile)}`);}
  }
}
