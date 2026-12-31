const $=id=>document.getElementById(id), clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)], distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// Detector: bounded working-resolution image, robust colour in chromaticity + intensity space,
// radial boundary estimation, multi-scale axis-aligned elliptical template, and NMS.
function feature(r,g,b){const m=Math.max(r,g,b),n=Math.min(r,g,b),sum=r+g+b+12;return [(r-g)/sum,(b-g)/sum,(m-n)/(m+12),m/255]}
function fd(a,b){return Math.hypot((a[0]-b[0])*1.7,(a[1]-b[1])*1.7,(a[2]-b[2])*.65,(a[3]-b[3])*.28)}
const angles=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
function makeRaster(source,max=1100){
 const scale=Math.min(1,max/Math.max(source.width,source.height)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(source.width*scale));c.height=Math.max(1,Math.round(source.height*scale));
 const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(source,0,0,c.width,c.height);const {data}=ctx.getImageData(0,0,c.width,c.height),w=c.width,h=c.height;
 const f=new Float32Array(w*h*4);for(let i=0;i<w*h;i++)f.set(feature(data[4*i],data[4*i+1],data[4*i+2]),4*i);
 return {w,h,sx:w/source.width,sy:h/source.height,f};
}
function read(r,x,y){x=clamp(Math.round(x),0,r.w-1);y=clamp(Math.round(y),0,r.h-1);return r.f.subarray((y*r.w+x)*4,(y*r.w+x)*4+4)}
function sampleColor(r,x,y,rx,ry){const colors=[read(r,x,y)];for(let j=0;j<12;j++){const a=angles[j*2];colors.push(read(r,x+a[0]*rx*.55,y+a[1]*ry*.55))}return [0,1,2,3].map(k=>median(colors.map(c=>c[k])))}
function infer(r,x,y){
 const center=sampleColor(r,x,y,5,5),maxR=Math.max(5,Math.min(r.w,r.h)*.27), rays=[];
 for(const [dx,dy] of angles){let best=0,br=0;for(let t=4;t<maxR;t+=1){const px=x+dx*t,py=y+dy*t;if(px<2||py<2||px>=r.w-2||py>=r.h-2)break;
  const a=read(r,x+dx*(t-2),y+dy*(t-2)),b=read(r,x+dx*(t+2),y+dy*(t+2));
  const edge=fd(a,b), contrast=fd(center,b)-fd(center,a),score=edge+Math.max(0,contrast)*.7;
  if(score>best){best=score;br=t}
  if(t>7&&score>.12&&fd(center,b)>.10&&br>0&&t>br+3)break;
 }rays.push(br||Math.max(5,Math.min(r.w,r.h)*.038))}
 const xs=[],ys=[];for(let i=0;i<24;i++){const [dx,dy]=angles[i];if(Math.abs(dx)>.85)xs.push(rays[i]*Math.abs(dx));if(Math.abs(dy)>.85)ys.push(rays[i]*Math.abs(dy))}
 return {x,y,rx:clamp(median(xs),4,maxR),ry:clamp(median(ys),4,maxR)};
}
function representative(samples){
 if(!samples.length)return null;
 const sizes=samples.map(s=>Math.sqrt(s.rx*s.ry)),middle=median(sizes);
 const good=samples.filter((s,i)=>sizes[i]>=middle*.68&&sizes[i]<=middle*1.48);
 const rx=median(good.map(s=>s.rx)),ry=median(good.map(s=>s.ry));
 return {rx,ry,used:good.length,excluded:samples.length-good.length};
}
function detectObjects(r,samples,settings){
 const models=samples.map(s=>({...s,x:s.x*r.sx,y:s.y*r.sy,rx:s.rx*r.sx,ry:s.ry*r.sy}));
 const rep=representative(models);
 const typicalRx=rep.rx,typicalRy=rep.ry;
 const colors=models.map(s=>sampleColor(r,s.x,s.y,typicalRx,typicalRy));
 const tol=.065+settings.color*.0024, span=.12+settings.size*.0025, shape=settings.shape/100;
 // Sensitivity changes confidence, while the independent size/geometry gates stay in place.
 const threshold=.815-settings.sensitivity*.0014;
 const stride=Math.max(2,Math.floor(Math.min(typicalRx,typicalRy)*.23)), candidates=[];
 const diagnostics={scanned:0,color:0,geometry:0,confidence:0,before:0,duplicate:0,sample:0,after:0,smallTemplates:0,representative:rep};
 const variants=[];
 // A robust shared profile replaces the nine templates for every individual sample.
 for(const scale of [1-span,1,1+span,1+span*.5])for(const aspect of [1-shape*.15,1,1+shape*.15]){
  const rx=typicalRx*scale*aspect,ry=typicalRy*scale/aspect;
  if(rx>=3&&ry>=3&&Math.sqrt(rx*ry)>=Math.sqrt(typicalRx*typicalRy)*.78)variants.push({rx,ry});
  else diagnostics.smallTemplates++;
 }
 function colorDistance(value){let d=Infinity;for(const c of colors)d=Math.min(d,fd(value,c));return d}
 function score(x,y,v){
  if(x-v.rx<0||y-v.ry<0||x+v.rx>=r.w||y+v.ry>=r.h)return -1;
  let inside=0,edge=0,contrast=0, good=0, strongEdges=0, sectors=0, sectorHits=[0,0,0,0];
  for(let i=0;i<24;i+=2){const [dx,dy]=angles[i],a=read(r,x+dx*v.rx*.55,y+dy*v.ry*.55),b=read(r,x+dx*v.rx*.83,y+dy*v.ry*.83),c=read(r,x+dx*v.rx*1.13,y+dy*v.ry*1.13);
   const da=colorDistance(a),dc=colorDistance(c);
   inside+=Math.max(0,1-da/(tol*1.9));good+=da<tol?1:0;
   const boundary=fd(b,c);edge+=Math.min(1,boundary/.16);
   if(boundary>.105){strongEdges++;sectorHits[Math.floor(i/6)]++}
   contrast+=Math.min(1,Math.max(0,dc-da)/.16);
  }
  sectors=sectorHits.filter(n=>n>0).length;
  if(good<6||strongEdges<Math.round(9-shape*3)||sectors<3)return -1;
  const geometryPenalty=Math.abs(Math.log(Math.sqrt(v.rx*v.ry/(typicalRx*typicalRy))))*.11;
  return inside/12*.43+edge/12*.39+contrast/12*.18-geometryPenalty;
 }
 for(let y=stride;y<r.h;y+=stride)for(let x=stride;x<r.w;x+=stride){
  diagnostics.scanned++;
  const c=read(r,x,y);if(colorDistance(c)>=tol*1.8){diagnostics.color++;continue}
  let best=-1,bv;for(const v of variants){const sc=score(x,y,v);if(sc>best){best=sc;bv=v}}
  if(best<0){diagnostics.geometry++;continue}
  if(best<threshold){diagnostics.confidence++;continue}
  candidates.push({x,y,rx:bv.rx,ry:bv.ry,score:best,v:bv});
 }
 diagnostics.before=candidates.length;
 candidates.sort((a,b)=>b.score-a.score);const accepted=[];
 // 78% of the shared diameter, with allowance for perspective/adjacent overlap.
 const duplicate=(a,b)=>Math.hypot((a.x-b.x)/Math.max(typicalRx,(a.rx+b.rx)/2),(a.y-b.y)/Math.max(typicalRy,(a.ry+b.ry)/2))<1.56;
 for(const c of candidates){
  if(accepted.some(a=>duplicate(a,c))){diagnostics.duplicate++;continue}
  let best=c;for(let dy=-stride;dy<=stride;dy+=Math.max(1,Math.floor(stride/2)))for(let dx=-stride;dx<=stride;dx+=Math.max(1,Math.floor(stride/2))){const s=score(c.x+dx,c.y+dy,c.v);if(s>best.score)best={...c,x:c.x+dx,y:c.y+dy,score:s}}
  if(accepted.some(a=>duplicate(a,best))){diagnostics.duplicate++;continue}
  accepted.push(best);
 }
 // Keep the representative candidate for benchmarking, but flag sample overlap for UI.
 diagnostics.sample=accepted.filter(a=>models.some(s=>Math.hypot((a.x-s.x)/typicalRx,(a.y-s.y)/typicalRy)<1.56)).length;
 diagnostics.after=accepted.length;
 return {objects:accepted.map(a=>({x:a.x/r.sx,y:a.y/r.sy,rx:a.rx/r.sx,ry:a.ry/r.sy,score:a.score})),diagnostics};
}

const DEFAULT_DETECTION=Object.freeze({sensitivity:58,color:52,size:35,shape:50});
function settings(){return {...DEFAULT_DETECTION}}

export { makeRaster, infer, representative, detectObjects, sampleColor, settings };
