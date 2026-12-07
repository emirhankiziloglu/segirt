// Geometry QA: symmetric boundary distance, sampled at <= 0.05 canvas units.
// No dependencies. Run: node store/art/concepts/bolt/verify-bolt.mjs
import fs from 'node:fs';
const root = new URL('./', import.meta.url);
const STEP = .05;
function parse(file, transform = false) {
  const svg = fs.readFileSync(new URL(file, root), 'utf8');
  const d = svg.match(/ d="([^"]+)"/)[1];
  let p, start, boundary = [], eye = [], current = boundary, command = 0;
  const push = (q, i) => current.push({x:q[0], y:q[1], command:i});
  for (const m of d.matchAll(/([MLCAZ])([^MLCAZ]*)/g)) {
    const op = m[1], a = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (transform) for (let k=0;k<a.length;k++) a[k]=a[k]*.2604+[232.9,162][k%2];
    if (op === 'M') {p=a; start=a; if(boundary.length) current=eye; push(p,command);}
    else if(op === 'A') {
      // The hand-built eye consists of two diametric circular arcs.
      const q=a.slice(-2), c=[(p[0]+q[0])/2,(p[1]+q[1])/2], r=a[0];
      const angle=Math.atan2(p[1]-c[1],p[0]-c[0]), n=Math.ceil(Math.PI*r/STEP);
      for(let j=1;j<=n;j++){const t=angle-Math.PI*j/n;push([c[0]+r*Math.cos(t),c[1]+r*Math.sin(t)],command);} p=q;
    } else {
      const q=op==='Z'?start:a.slice(-2);
      const controls=op==='C'?[p,a.slice(0,2),a.slice(2,4),q]:[p,q];
      let length=0;for(let k=1;k<controls.length;k++)length+=Math.hypot(controls[k][0]-controls[k-1][0],controls[k][1]-controls[k-1][1]);
      const n=Math.max(1,Math.ceil(length/STEP));
      for(let j=1;j<=n;j++) {const t=j/n,u=1-t;
        push(op==='C'?[u*u*u*p[0]+3*u*u*t*a[0]+3*u*t*t*a[2]+t*t*t*q[0],u*u*u*p[1]+3*u*u*t*a[1]+3*u*t*t*a[3]+t*t*t*q[1]]:[p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])],command);
      } p=q;
    } command++;
  } return {boundary,eye,commands:command};
}
function distance(a,b) {
  const cell=4, grid=new Map();
  const key=(x,y)=>`${x},${y}`;
  for(const p of b) {const k=key(Math.floor(p.x/cell),Math.floor(p.y/cell));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p);}
  let max=0,worst,perCommand={};
  for(const p of a) {
    const x=Math.floor(p.x/cell),y=Math.floor(p.y/cell);let best=Infinity;
    for(let r=0;;r++) {
      for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++)if(r===0 || Math.abs(i)===r || Math.abs(j)===r) {
        for(const q of grid.get(key(x+i,y+j))||[]) best=Math.min(best,(p.x-q.x)**2+(p.y-q.y)**2);
      }
      const limit=Math.min(p.x-(x-r)*cell,(x+r+1)*cell-p.x,p.y-(y-r)*cell,(y+r+1)*cell-p.y);
      if(best<=limit*limit)break;
    }
    const d=Math.sqrt(best);if(d>max){max=d;worst=p;}perCommand[p.command]=Math.max(perCommand[p.command]||0,d);
  }return {max,worst,perCommand};
}
const trace=parse('traced.svg',true), clean=parse('segirt-bolt.svg');
const forward=distance(clean.boundary,trace.boundary),reverse=distance(trace.boundary,clean.boundary);
const eyeForward=distance(clean.eye,trace.eye),eyeReverse=distance(trace.eye,clean.eye);
const xs=clean.boundary.map(p=>p.x),ys=clean.boundary.map(p=>p.y);
const bounds={minX:Math.min(...xs),minY:Math.min(...ys),maxX:Math.max(...xs),maxY:Math.max(...ys)};
const report={samplingStep:STEP,commands:clean.commands,bounds,outlineMax:Math.max(forward.max,reverse.max),eyeMax:Math.max(eyeForward.max,eyeReverse.max),forward,reverse};
fs.writeFileSync(new URL('segirt-bolt-deviation.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({commands:clean.commands,bounds,outlineMax:report.outlineMax,eyeMax:report.eyeMax,cleanWorst:forward.worst,traceWorst:reverse.worst,segments:forward.perCommand},null,2));
