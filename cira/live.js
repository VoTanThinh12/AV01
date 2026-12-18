// Runs in CiRA's page. Reuse the active stream and stop when PythonScript stops.
const sources = [...document.querySelectorAll('video[id^="videoInput-"]')]
  .filter(v => v.srcObject?.active && v.videoWidth && !v.paused);
if (sources.length !== 1) throw Error("Select one webcam in CiRA");
const source = sources[0];
const track = source.srcObject.getVideoTracks()[0];
async function tuneCamera(){
  await track.applyConstraints({width:640,height:480,frameRate:{ideal:30}}).catch(()=>{});
  if(track.getCapabilities?.().exposureMode?.includes('continuous')){
    await track.applyConstraints({advanced:[{exposureMode:'continuous'}]}).catch(()=>{});
  }
}
tuneCamera();
const panel = document.createElement('div');
panel.style.cssText = 'position:fixed;right:12px;top:100px;width:min(48vw,640px);z-index:9999;background:#142132;color:white;font:15px Segoe UI;padding:8px;border-radius:10px;box-shadow:0 4px 16px #0005';
const bar = document.createElement('div');
const canvas = document.createElement('canvas');
canvas.width = Math.round(640 * source.videoWidth / Math.max(source.videoWidth,source.videoHeight));
canvas.height = Math.round(640 * source.videoHeight / source.videoWidth);
canvas.style.width = '100%';
const ctx = canvas.getContext('2d');
const capture = document.createElement('canvas');
capture.width = canvas.width;
capture.height = canvas.height;
const pixels = capture.getContext('2d', {willReadFrequently:true});
panel.append(bar, canvas);
document.body.append(panel);
const state = {last:performance.now(), fps:0, ms:0, result:'[]', error:'', seq:0, closed:false};
let start = state.last, count = 0, next = 0, busy = false, sent = -1000, plates = [];
async function scan(now) {
  busy = true;
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(), 1400);
  try {
    const {width,height} = capture;
    pixels.drawImage(source,0,0,width,height);
    const jpeg = capture.toDataURL('image/jpeg',.92).split(',')[1];
    const response = await fetch('http://127.0.0.1:8768/ocr',{
      method:'POST', headers:{'Content-Type':'application/json'},signal:abort.signal,
      body:JSON.stringify({crops:[{width,height,jpeg}]})
    });
    if (!response.ok) throw Error('HTTP '+response.status);
    const result = (await response.json()).texts[0];
    state.ms = result.ms;
    state.error = '';
    sent = now;
    plates = result.plates;
    state.seq++;
  } catch(e) {
    state.error = 'Check plate_fast.py :8768 | '+e.message;
    plates = [];
    next = performance.now()+1000;
  } finally {
    clearTimeout(timer);
    busy = false;
  }
}
function render(now) {
  if(now-state.last>3000 || !source.srcObject?.active || state.closed) {
    panel.remove();
    state.closed = true;
    state.result = '[]';
    return;
  }
  count++;
  if(now-start>=1000){
    state.fps = Math.round(1000*count/(now-start));
    count=0;
    start=now;
  }
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  if(now-sent>350) plates = [];
  state.result = JSON.stringify(plates);
  ctx.lineWidth=3;
  ctx.font='bold 21px monospace';
  for (const p of plates) {
    const [x,y,r,b]=p.box;
    ctx.strokeStyle=p.text?'#52fe9a':'#ffd75b';
    ctx.strokeRect(x,y,r-x,b-y);
    ctx.fillStyle='#142132';
    ctx.fillRect(x,Math.max(0,y-28),155,28);
    ctx.fillStyle=ctx.strokeStyle;
    ctx.fillText(p.text || 'plate ?',x+4,Math.max(21,y-6));
  }
  bar.textContent = state.error || 'CiRA LIVE   •   '+state.fps+' FPS   |   ONNX '+state.ms+' ms   |   '+plates.map(p=>p.text||'?').join(' ');
  if(!busy && now>=next) {
    next=now+120;
    scan(now);
  }
  source.requestVideoFrameCallback(render);
}
const watchdog = setInterval(() => {
  if (state.closed || performance.now()-state.last>3000 || !source.srcObject?.active) {
    panel.remove();
    state.closed = true;
    clearInterval(watchdog);
  }
},500);
source.requestVideoFrameCallback(render);
return state;
