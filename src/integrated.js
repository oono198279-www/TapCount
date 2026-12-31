import { makeRaster, infer, representative, detectObjects, sampleColor, settings } from "./detector.js";
import { createCountSpeech, loadSpeechSettings, saveSpeechSettings } from "./speech.js";
import { loadWorkspace, saveWorkspace, clearWorkspace } from "./storage.js";
const $=id=>document.getElementById(id), clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)], distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
let image=null,raster=null,imageBlob=null,imageName="",mode="view",view={zoom:1,x:0,y:0},state=fresh(),past=[],future=[],processing=true,estimated=false,stampScale=1.4;
function fresh(){return {samples:[],auto:[],added:[],removed:[],ran:false,time:0,diagnostics:null}}
const clone=o=>JSON.parse(JSON.stringify(o));
function status(t){$("status").textContent=t}
const audioSettings=loadSpeechSettings();
function persistAudio(){saveSpeechSettings(audioSettings)}
const speech=createCountSpeech(available=>{const on=available&&audioSettings.enabled;$("speechButton").disabled=!available;$("speechButton").setAttribute("aria-pressed",String(on));$("speechEnabled").checked=on;$("speechEnabled").disabled=!available;$("rate").disabled=!on;$("voiceStatus").textContent=available?"端末内の日本語音声を使用します。":"端末内の日本語音声を利用できません。"});
function setAudio(on){audioSettings.enabled=on;if(!on)speech.stop();persistAudio();speech.refreshVoice()}
$("speechButton").onclick=()=>setAudio(!audioSettings.enabled);$("speechEnabled").onchange=e=>setAudio(e.target.checked);$("rate").value=audioSettings.rate;$("rateValue").textContent=audioSettings.rate.toFixed(1)+"倍";$("rate").oninput=e=>{audioSettings.rate=Number(e.target.value);$("rateValue").textContent=audioSettings.rate.toFixed(1)+"倍";persistAudio()};
function announce(){if(audioSettings.enabled)speech.read(marks().length,audioSettings.rate)}
function change(fn,talk=true){past.push(clone(state));future=[];fn();update();scheduleSave();if(talk)announce()}
function setMode(m){mode=m;clearGestures();update();status({sample:"見本の中心をタップ（1〜5個）。長押しで削除。",add:"タップで追加・長押しで削除。",view:"ドラッグで移動・ピンチで拡大縮小。"}[m])}
function similar(a,b){return Math.hypot((a.x-b.x)/Math.max(a.rx||10,b.rx||10),(a.y-b.y)/Math.max(a.ry||10,b.ry||10))<.85}
function sampleOverlap(a,s){const rep=representative(state.samples);return rep&&Math.hypot((a.x-s.x)/rep.rx,(a.y-s.y)/rep.ry)<1.56}
function visibleAuto(){return state.auto.filter(a=>!state.samples.some(s=>sampleOverlap(a,s))&&!state.added.some(s=>similar(a,s))&&!state.removed.some(s=>similar(a,s)))}
function marks(){return [...state.samples.map((m,i)=>({...m,kind:"sample",index:i})),...visibleAuto().map(m=>({...m,kind:"auto"})),...state.added.map((m,i)=>({...m,kind:"manual",index:i}))]}
const canvas=$("canvas"),ctx=canvas.getContext("2d");
function transform(){if(!image)return {s:1,x:0,y:0};const s=Math.min(canvas.clientWidth/image.width,canvas.clientHeight/image.height)*view.zoom;return {s,x:(canvas.clientWidth-image.width*s)/2+view.x,y:(canvas.clientHeight-image.height*s)/2+view.y}}
function radius(m,s){return clamp(Math.min(m.rx,m.ry)*s*.40*stampScale,5*stampScale/1.4,17*stampScale/1.4)}
function drawMarks(out,t,exporting=false){for(const [i,m] of marks().entries()){const x=t.x+m.x*t.s,y=t.y+m.y*t.s,col={sample:"#facc15",auto:"#60c7ef",manual:"#80e0a3"}[m.kind];
 if(m.kind!=="manual"){out.strokeStyle=col;out.lineWidth=exporting?Math.max(1,Math.min(image.width,image.height)*.002):1.4;out.beginPath();out.ellipse(x,y,m.rx*t.s,m.ry*t.s,0,0,Math.PI*2);out.stroke()}
 const r=exporting?Math.max(7,Math.min(m.rx,m.ry)*.40*stampScale):radius(m,t.s);out.fillStyle="#101416cf";out.strokeStyle=col;out.lineWidth=exporting?Math.max(1,r*.12):1.5;out.beginPath();out.arc(x,y,r,0,Math.PI*2);out.fill();out.stroke();out.fillStyle=col;out.textAlign="center";out.textBaseline="middle";out.font="bold "+Math.max(7,r*.96)+"px system-ui";out.fillText(i+1,x,y)}}
function render(){const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(devicePixelRatio||1,2);if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);if(!image)return;const t=transform();ctx.drawImage(image,t.x,t.y,image.width*t.s,image.height*t.s);drawMarks(ctx,t)}
function update(){const count=marks().length;$("total").textContent=count;$("count").classList.toggle("approx",estimated);$("countLabel").textContent=estimated?"COUNT 約":"COUNT";$("countMode").textContent=mode==="view"?"COUNT OFF":"COUNT ON";$("countMode").setAttribute("aria-pressed",String(mode!=="view"));$("manual").setAttribute("aria-pressed",String(mode==="add"));$("sample").setAttribute("aria-pressed",String(mode==="sample"));$("sample").textContent=(mode==="sample"?"見本指定中 ":"見本指定 ")+state.samples.length+"/5";
 $("stats").textContent=`自動 ${visibleAuto().length}・見本 ${state.samples.length}・手動 ${state.added.length}・削除位置 ${state.removed.length}`;
 const rep=representative(state.samples);$("diameter").textContent=rep?`代表直径 ${Math.round(rep.rx*2)}×${Math.round(rep.ry*2)} px（見本 ${rep.used}/${state.samples.length}）`:"代表直径 —";
 const d=state.diagnostics;$("diagnostics").textContent=d?`走査位置 ${d.scanned}｜色除外 ${d.color}｜輪郭・形状除外 ${d.geometry}｜信頼度除外 ${d.confidence}｜重複除外前 ${d.before}｜重複除外 ${d.duplicate}｜重複除外後 ${d.after}｜見本重複 ${d.sample}｜小径テンプレート除外 ${d.smallTemplates}種`:"検出後に表示します。";
 $("facts").textContent=image?`処理時間 ${state.ran?state.time.toFixed(0)+" ms":"—"}｜画像 ${image.width}×${image.height} px｜解析 ${raster.w}×${raster.h} px`:"処理時間 —｜画像解像度 —";
 $("estimates").textContent=state.samples.map((s,i)=>`見本${i+1}: ${Math.round(2*s.rx)}×${Math.round(2*s.ry)} px`).join("｜")||"見本を指定すると表示します。";
 $("detect").disabled=!image||!state.samples.length||processing;for(const id of ["reset","fit","save","manual","sample","countMode"])$(id).disabled=!image||processing;for(const id of ["camera","open","minus","plus"])$(id).disabled=processing;$("undo").disabled=!past.length||processing;$("redo").disabled=!future.length||processing;$("empty").hidden=!!image;$("sizePreview").style.fontSize=clamp(13*stampScale/1.4,9,24)+"px";render()}
function local(e){const b=canvas.getBoundingClientRect();return{x:e.clientX-b.left,y:e.clientY-b.top}}
function point(p){const t=transform();return {x:(p.x-t.x)/t.s,y:(p.y-t.y)/t.s}}
function at(p,hold){if(!image||processing||mode==="view")return;const t=transform(),q=point(p);if(q.x<0||q.y<0||q.x>=image.width||q.y>=image.height)return;
 const nearest=marks().sort((a,b)=>distance(a,q)-distance(b,q))[0];
 if(hold){if(!nearest||distance(nearest,q)*t.s>Math.max(10,radius(nearest,t.s)+4))return;change(()=>{if(nearest.kind==="sample"){const hidden=state.auto.filter(a=>sampleOverlap(a,nearest)&&!state.samples.some((s,i)=>i!==nearest.index&&sampleOverlap(a,s)));state.removed.push(...hidden.map(a=>({x:a.x,y:a.y,rx:a.rx,ry:a.ry})));state.samples.splice(nearest.index,1)}if(nearest.kind==="manual")state.added.splice(nearest.index,1);state.removed.push({x:nearest.x,y:nearest.y,rx:nearest.rx,ry:nearest.ry})});return}
 if(mode==="sample"){if(state.samples.length>=5){status("見本は5個までです。変更する場合は長押しで削除。");return}if(state.samples.some(s=>similar(s,q)))return;const m=infer(raster,q.x*raster.sx,q.y*raster.sy);change(()=>{const sample={x:q.x,y:q.y,rx:m.rx/raster.sx,ry:m.ry/raster.sy};state.added=state.added.filter(a=>!similar(a,sample));state.removed=state.removed.filter(a=>!similar(a,sample));state.samples.push(sample)},false);return}
 const rep=representative(state.samples),r=rep?Math.min(rep.rx,rep.ry):Math.min(image.width,image.height)*.025,m={...q,rx:r,ry:r};if(nearest&&distance(nearest,q)*t.s<Math.max(3,radius(nearest,t.s)*.55))return;change(()=>{state.added.push(m);state.removed=state.removed.filter(s=>!similar(s,m))})
}
const pointers=new Map();let multi=false;
function clearGestures(){pointers.clear();multi=false}
canvas.onpointerdown=e=>{if(!image||processing||e.button!==0)return;canvas.setPointerCapture(e.pointerId);const p=local(e);pointers.set(e.pointerId,{start:p,last:p,time:performance.now(),moved:false});if(pointers.size>1)multi=true};
canvas.onpointermove=e=>{const p=pointers.get(e.pointerId);if(!p)return;const q=local(e),old=p.last;p.last=q;if(distance(p.start,q)>8)p.moved=true;
 if(mode!=="view")return;if(pointers.size===2){const other=[...pointers.values()].find(x=>x!==p).last,oldD=distance(old,other),newD=distance(q,other);if(oldD>1)zoomAt(view.zoom*newD/oldD,{x:(q.x+other.x)/2,y:(q.y+other.y)/2});view.x+=(q.x-old.x)/2;view.y+=(q.y-old.y)/2;render()}else if(!multi){view.x+=q.x-old.x;view.y+=q.y-old.y;render()}};
function end(e,cancel=false){const p=pointers.get(e.pointerId);if(!p)return;pointers.delete(e.pointerId);if(!cancel&&!multi&&!p.moved&&mode!=="view"&&distance(p.start,local(e))<=8)at(local(e),performance.now()-p.time>=550);if(!pointers.size){multi=false;if(mode==="view")scheduleSave()}}
canvas.onpointerup=e=>end(e);canvas.onpointercancel=e=>end(e,true);canvas.onlostpointercapture=e=>end(e,true);canvas.oncontextmenu=e=>e.preventDefault();
function zoomAt(z,p){const old=transform();view.zoom=clamp(z,1,12);const now=transform(),ratio=now.s/old.s;view.x+=p.x-now.x-(p.x-old.x)*ratio;view.y+=p.y-now.y-(p.y-old.y)*ratio;render()}
canvas.addEventListener("wheel",e=>{if(!image||mode!=="view"||processing)return;e.preventDefault();zoomAt(view.zoom*Math.exp(-e.deltaY*.002),local(e));scheduleSave()},{passive:false});
// Dynamic browser/PWA viewport changes: only the flexible image track gains height.
function syncViewportHeight(){
 const viewport=window.visualViewport;
 // A browser-level pinch is not a layout resize. The canvas handles its own zoom.
 if(viewport&&Math.abs(viewport.scale-1)>.01)return;
 const height=viewport?.height||window.innerHeight;
 if(Number.isFinite(height)&&height>0)document.documentElement.style.setProperty("--available-height",height+"px");
}
let previousLayout=null;
function resizeStage(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(w<=0||h<=0)return;
 if(image){
  const fit=Math.min(w/image.width,h/image.height);
  // Preserve the image point at the viewport centre when the fit scale changes.
  if(previousLayout?.image===image&&previousLayout.fit>0&&fit!==previousLayout.fit){
   const ratio=fit/previousLayout.fit;
   view.x*=ratio;view.y*=ratio;
  }
  previousLayout={image,fit};
 }else previousLayout=null;
 clearGestures();render();
}
// Record the fitted scale before the first resize after a new image is loaded.
function rememberLayout(){
 if(image&&canvas.clientWidth>0&&canvas.clientHeight>0)previousLayout={image,fit:Math.min(canvas.clientWidth/image.width,canvas.clientHeight/image.height)};
}
window.addEventListener("resize",syncViewportHeight);
window.visualViewport?.addEventListener("resize",syncViewportHeight);
window.addEventListener("pageshow",syncViewportHeight);
syncViewportHeight();
new ResizeObserver(resizeStage).observe($("stage"));
$("manual").onclick=()=>setMode("add");$("sample").onclick=()=>setMode(mode==="sample"?"add":"sample");$("countMode").onclick=()=>setMode(mode==="view"?"add":"view");$("fit").onclick=()=>{view={zoom:1,x:0,y:0};render();scheduleSave()};
$("undo").onclick=()=>{if(!past.length||processing)return;future.push(clone(state));state=past.pop();update();scheduleSave();announce()};
$("redo").onclick=()=>{if(!future.length||processing)return;past.push(clone(state));state=future.pop();update();scheduleSave();announce()};
$("minus").onclick=()=>{stampScale=clamp(stampScale-.2,.6,2.6);update();scheduleSave()};$("plus").onclick=()=>{stampScale=clamp(stampScale+.2,.6,2.6);update();scheduleSave()};
$("detect").onclick=async()=>{if(processing||!state.samples.length)return;speech.stop();processing=true;clearGestures();status("検出中…");update();await new Promise(r=>setTimeout(r,30));try{const start=performance.now(),result=detectObjects(raster,state.samples,settings()),elapsed=performance.now()-start;estimated=true;change(()=>{state.auto=result.objects;state.diagnostics=result.diagnostics;state.ran=true;state.time=elapsed},false);setMode("add");announce();status("検出完了。タップで追加・長押しで削除。")}catch(e){status("検出できませんでした："+e.message)}finally{processing=false;update()}};
let saveTimer=null,pendingSave=Promise.resolve(),discarding=false;
function workspaceSnapshot(){
 const fit=previousLayout?.fit||1;
 return {version:2,imageBlob,imageName,integrated:{state,past,future,estimated,stampScale,view:{zoom:view.zoom,x:view.x/fit,y:view.y/fit}},
  // A legacy reader can still reopen the current visible count after rollback.
  stamps:marks().map((m,i)=>({x:m.x,y:m.y,radius:Math.min(m.rx,m.ry)*.4*stampScale,type:"number",color:"#ff3b30",number:i+1,id:"integrated-"+i})),redo:[],stampType:"number",sizeLevel:3,color:"#ff3b30"};
}
function flushSave(){
 clearTimeout(saveTimer);saveTimer=null;
 if(!imageBlob||discarding)return;
 // Clone metadata before queueing so the pending write cannot observe a new workspace.
 const value=workspaceSnapshot();
 value.integrated=clone(value.integrated);
 pendingSave=pendingSave.then(()=>saveWorkspace(value)).catch(error=>{console.error("Autosave failed",error);if(!discarding)status("作業の自動保存に失敗しました。")});
}
function scheduleSave(){clearTimeout(saveTimer);if(!imageBlob||discarding)return;saveTimer=setTimeout(flushSave,180)}
async function decodeImage(blob){
 const url=URL.createObjectURL(blob);
 try{const im=new Image();im.src=url;await im.decode();const c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext("2d").drawImage(im,0,0);return c}finally{URL.revokeObjectURL(url)}
}
function setImage(source,blob,name){
 const nextRaster=makeRaster(source);speech.stop();image=source;raster=nextRaster;imageBlob=blob;imageName=name||"photo";view={zoom:1,x:0,y:0};state=fresh();past=[];future=[];estimated=false;stampScale=1.4;rememberLayout();setMode("view");flushSave()
}
function legacyState(stamps){
 const next=fresh();
 next.added=(stamps||[]).map(s=>({x:s.x,y:s.y,rx:Math.max(1,s.radius/.56),ry:Math.max(1,s.radius/.56)}));
 return next;
}
async function restoreWorkspace(){
 try{
  const saved=await loadWorkspace();if(!saved?.imageBlob)return;
  const source=await decodeImage(saved.imageBlob);const nextRaster=makeRaster(source);
  image=source;raster=nextRaster;imageBlob=saved.imageBlob;imageName=saved.imageName||"photo";
  if(saved.integrated){
   const data=saved.integrated;state=data.state;past=data.past||[];future=data.future||[];estimated=!!data.estimated;stampScale=data.stampScale||1.4;
   rememberLayout();const fit=previousLayout?.fit||1;view={zoom:data.view?.zoom||1,x:(data.view?.x||0)*fit,y:(data.view?.y||0)*fit};
  }else{
   state=legacyState(saved.stamps);
   past=state.added.map((_,i)=>({...fresh(),added:state.added.slice(0,i)}));
   const redo=(saved.redo||[]).slice().reverse();
   future=redo.map((_,i)=>legacyState([...(saved.stamps||[]),...redo.slice(0,i+1)])).reverse();
   rememberLayout();
  }
  status("前回の作業を復元しました。");
 }catch(error){console.error("Restore failed",error);status("前回の作業を復元できませんでした。")}
}
const discardDialog=$("discardDialog");
$("reset").onclick=()=>{if(!image||processing)return;$("discardStatus").textContent="";discardDialog.showModal()};
$("discardCancel").onclick=()=>{if(!discarding)discardDialog.close()};
discardDialog.oncancel=e=>{if(discarding)e.preventDefault()};
$("discardConfirm").onclick=async()=>{
 if(discarding||!image)return;
 discarding=true;processing=true;clearGestures();speech.stop();clearTimeout(saveTimer);saveTimer=null;
 $("discardConfirm").disabled=$("discardCancel").disabled=true;$("discardStatus").textContent="消去しています…";update();
 try{
  await pendingSave;await clearWorkspace();
  image=raster=imageBlob=null;imageName="";state=fresh();past=[];future=[];estimated=false;stampScale=1.4;view={zoom:1,x:0,y:0};previousLayout=null;
  $("cameraFile").value=$("file").value="";discardDialog.close();setMode("view");status("写真を選択してください。");
 }catch(error){console.error("Workspace deletion failed",error);$("discardStatus").textContent="消去できませんでした。現在の作業は保持されています。"}
 finally{discarding=false;processing=false;$("discardConfirm").disabled=$("discardCancel").disabled=false;update();if(imageBlob)scheduleSave()}
};
$("settingsButton").onclick=()=>{speech.refreshVoice();$("settings").showModal()};$("settingsClose").onclick=()=>$("settings").close();window.addEventListener("pagehide",()=>{speech.stop();if(saveTimer!==null)flushSave()});document.addEventListener("visibilitychange",()=>{if(document.hidden&&saveTimer!==null)flushSave()});
$("save").onclick=async()=>{if(!image)return;try{const out=document.createElement("canvas");out.width=image.width;out.height=image.height;const c=out.getContext("2d");c.drawImage(image,0,0);drawMarks(c,{x:0,y:0,s:1},true);
 const label=(estimated?"COUNT 約 ":"COUNT ")+marks().length,fs=Math.max(24,Math.round(Math.min(out.width,out.height)*.045)),pad=fs*.5;c.font="bold "+fs+"px system-ui";c.textAlign="left";c.textBaseline="middle";c.fillStyle="#101416df";c.fillRect(pad,pad,c.measureText(label).width+pad*2,fs+pad*2);c.fillStyle=estimated?"#facc15":"#fff";c.fillText(label,pad*2,pad*2+fs/2);const blob=await new Promise(r=>out.toBlob(r,"image/png"));if(!blob)throw Error("PNG生成失敗");const file=new File([blob],"TapCount_"+(estimated?"approx_":"")+marks().length+".png",{type:"image/png"});if(/iPhone|iPad|iPod/i.test(navigator.userAgent)&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file]})}else{const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}status("PNGを保存しました。")}catch(e){if(e.name!=="AbortError")status("PNG保存に失敗しました。")}};
// Local photo review and crop, with source-pixel bounds.
let photo=null,photoURL=null,crop=null,cropDrag=null,sourceInput=null,selectedFile=null;
const review=$("review"),preview=$("preview"),frame=$("cropFrame"),box=$("cropBox");
function closeReview(){review.close();preview.removeAttribute("src");if(photoURL)URL.revokeObjectURL(photoURL);photoURL=null;photo=null;crop=null;cropDrag=null;selectedFile=null}
function layoutCrop(){if(!review.open||!photo)return;const stage=$("cropStage"),s=Math.min((stage.clientWidth-40)/photo.naturalWidth,(stage.clientHeight-40)/photo.naturalHeight);frame.style.width=photo.naturalWidth*s+"px";frame.style.height=photo.naturalHeight*s+"px";drawCrop()}
function drawCrop(){if(!crop)return;box.style.left=crop.l/photo.naturalWidth*100+"%";box.style.top=crop.t/photo.naturalHeight*100+"%";box.style.width=(crop.r-crop.l)/photo.naturalWidth*100+"%";box.style.height=(crop.b-crop.t)/photo.naturalHeight*100+"%";$("cropInfo").textContent=box.hidden?`${photo.naturalWidth}×${photo.naturalHeight} px`:`四隅・辺をドラッグ · ${Math.round(crop.r-crop.l)}×${Math.round(crop.b-crop.t)} px`}
function cropMode(on){box.hidden=!on;$("reviewButtons").hidden=on;$("cropButtons").hidden=!on;layoutCrop()}
async function reviewFile(file,input){if(!file||processing)return;try{selectedFile=file;sourceInput=input;$("retry").textContent=input.id==="cameraFile"?"再撮影":"写真を選び直す";photoURL=URL.createObjectURL(file);photo=new Image();photo.src=photoURL;await photo.decode();preview.src=photoURL;crop={l:0,t:0,r:photo.naturalWidth,b:photo.naturalHeight};review.showModal();cropMode(false);if(image)$("cropInfo").textContent+="｜使用確定で現在の作業を置き換えます。"}catch(e){if(photoURL)URL.revokeObjectURL(photoURL);photoURL=null;photo=null;status("画像を読み込めませんでした。")}}
for(const [id,input] of [["camera","cameraFile"],["open","file"]]){$(id).onclick=()=>{if(processing)return;$(input).value="";$(input).click()};$(input).onchange=e=>reviewFile(e.target.files[0],e.target)}
for(const [edge,x,y] of [["n",50,0],["s",50,100],["w",0,50],["e",100,50],["nw",0,0],["ne",100,0],["sw",0,100],["se",100,100]]){const h=document.createElement("span");h.className="handle";h.dataset.edge=edge;h.style.left=x+"%";h.style.top=y+"%";box.append(h)}
frame.onpointerdown=e=>{const edge=e.target.dataset.edge;if(!edge||cropDrag)return;frame.setPointerCapture(e.pointerId);cropDrag={edge,id:e.pointerId,x:e.clientX,y:e.clientY,c:{...crop}}};
frame.onpointermove=e=>{if(cropDrag?.id!==e.pointerId)return;const a=cropDrag,dx=(e.clientX-a.x)*photo.naturalWidth/frame.clientWidth,dy=(e.clientY-a.y)*photo.naturalHeight/frame.clientHeight,mx=Math.min(photo.naturalWidth,42*photo.naturalWidth/frame.clientWidth),my=Math.min(photo.naturalHeight,42*photo.naturalHeight/frame.clientHeight);if(a.edge.includes("w"))crop.l=clamp(a.c.l+dx,0,a.c.r-mx);if(a.edge.includes("e"))crop.r=clamp(a.c.r+dx,a.c.l+mx,photo.naturalWidth);if(a.edge.includes("n"))crop.t=clamp(a.c.t+dy,0,a.c.b-my);if(a.edge.includes("s"))crop.b=clamp(a.c.b+dy,a.c.t+my,photo.naturalHeight);drawCrop()};
frame.onpointerup=frame.onpointercancel=()=>{cropDrag=null};new ResizeObserver(layoutCrop).observe($("cropStage"));
async function acceptPhoto(trim){if(processing||!photo)return;processing=true;review.querySelectorAll("button").forEach(b=>b.disabled=true);try{const c=document.createElement("canvas"),l=trim?Math.round(crop.l):0,t=trim?Math.round(crop.t):0;c.width=trim?Math.round(crop.r)-l:photo.naturalWidth;c.height=trim?Math.round(crop.b)-t:photo.naturalHeight;const x=c.getContext("2d");if(!x)throw Error("画像メモリ不足");x.drawImage(photo,l,t,c.width,c.height,0,0,c.width,c.height);const blob=trim?await new Promise(r=>c.toBlob(r,"image/png")):selectedFile;if(!blob)throw Error("PNG生成失敗");setImage(c,blob,selectedFile.name);closeReview()}catch(e){$("cropInfo").textContent="画像の処理に失敗しました。範囲を小さくしてください。"}finally{processing=false;review.querySelectorAll("button").forEach(b=>b.disabled=false);update()}}
$("cancelPhoto").onclick=closeReview;$("startCrop").onclick=()=>cropMode(true);$("backCrop").onclick=()=>cropMode(false);$("whole").onclick=()=>acceptPhoto(false);$("useCrop").onclick=()=>acceptPhoto(true);review.oncancel=e=>{e.preventDefault();if(processing)return;if(!box.hidden)cropMode(false);else closeReview()};

$("retry").onclick=()=>{const input=sourceInput;closeReview();input.value="";input.click()};

speech.refreshVoice();update();
await restoreWorkspace();processing=false;update();
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(error=>console.warn("Service Worker registration failed",error));
