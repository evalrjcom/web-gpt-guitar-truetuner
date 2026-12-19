import {cents,frequency,note,targets,tunings,sweeteners,estimate,PluckTracker} from './dsp.js';
import {spectrum} from './spectrum.js';
import {initStudio,acceptStudio,resetStudio,drawStudio,getView} from './studio.js';
const $=id=>document.getElementById(id), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const fmt=v=>Number.isFinite(v)?(v>=0?'+':'')+v.toFixed(1)+' ¢':'—';
let offsets=[...sweeteners.equal], selection='auto', lastString=-1, done=new Set(), history=[], tracker=new PluckTracker();
let fileAudio,fileUrl;
let ctx,stream,source,node,muted,worker,timer,osc,toneGain,session=0,busy=false,mode='off',latest=null,phase=0,lastDraw=0,strobeError=NaN,strobeFreq=0;
const a=()=>clamp(Number($('reference').value)||440,400,480);
const capo=()=>clamp(Math.round(Number($('capo').value)||0),0,12);
const clock=()=>clamp(Number($('clock').value)||0,-1000,1000);
const getTargets=()=>targets($('tuning').value,a(),offsets,capo());
const configKeys=['tuning','sweet','reference','capo','tracking','tolerance','clock','magnify'];
function persist(){try{localStorage.setItem('truetuner-v1',JSON.stringify({offsets,settings:Object.fromEntries(configKeys.map(k=>[k,k==='magnify'?$(k).checked:$(k).value]))}));}catch{}}
try{const saved=JSON.parse(localStorage.getItem('truetuner-v1'));if(saved){for(const k of configKeys)if(saved.settings?.[k]!==undefined){if(k==='magnify')$(k).checked=!!saved.settings[k];else $(k).value=saved.settings[k];}if(Array.isArray(saved.offsets))offsets=saved.offsets.map(x=>clamp(Number(x)||0,-50,50));}}catch{}
if(!tunings[$('tuning').value])$('tuning').value='standard';
function configChanged(){tracker.reset();history=[];done.clear();latest=null;lastString=-1;renderStrings();renderOffsets();idle();persist();}
function renderStrings(){
 const ts=getTargets(),root=$('strings');root.style.setProperty('--n',ts.length);root.textContent='';
 ts.forEach((t,i)=>{const b=document.createElement('button');b.className='string';b.innerHTML='<small>'+ (ts.length-i)+'</small><b>'+note(t.midi)+'</b><small>'+fmt(t.offset)+'</small>';b.addEventListener('click',()=>{selection=i;configChanged();});root.append(b);});
 $('auto').classList.toggle('selected',selection==='auto');$('chromatic').classList.toggle('selected',selection==='chromatic');
 highlight();
}
function highlight(){[...$('strings').children].forEach((b,i)=>{b.classList.toggle('active',selection===i||(selection==='auto'&&lastString===i));b.classList.toggle('done',done.has(i));b.setAttribute('aria-pressed',String(selection===i||(selection==='auto'&&lastString===i)));});}
function renderOffsets(){
 $('offsets').textContent='';getTargets().forEach((t,i)=>{const l=document.createElement('label');l.textContent=note(t.midi);const el=document.createElement('input');el.type='number';el.min=-50;el.max=50;el.step=.1;el.value=t.offset;el.addEventListener('change',()=>{offsets[i]=clamp(Number(el.value)||0,-50,50);$('sweet').value='custom';configChanged();});l.append(el);$('offsets').append(l);});
}
function preset(){
 const key=$('sweet').value,n=tunings[$('tuning').value].length;
 if(key!=='custom'){const values=sweeteners[key]||sweeteners.equal;offsets=n===6?[...values]:Array(n).fill(0);}
 if(n!==6&&key!=='custom')$('sweet').value='equal';
}
$('tuning').onchange=()=>{selection='auto';preset();configChanged();};
$('sweet').onchange=()=>{preset();configChanged();};
$('reset').onclick=()=>{$('sweet').value='equal';preset();configChanged();};
$('auto').onclick=()=>{selection='auto';configChanged();};
$('chromatic').onclick=()=>{selection='chromatic';configChanged();};
for(const k of ['reference','capo','clock','tracking','tolerance'])$(k).onchange=()=>{if(k==='reference')$(k).value=a();if(k==='capo')$(k).value=capo();if(k==='clock')$(k).value=clock();configChanged();};
$('magnify').onchange=persist;
$('clear').onclick=()=>{history=[];tracker.reset();$('attack').textContent=$('sustain').textContent=$('drop').textContent='—';};
function targetFor(hz){
 const ts=getTargets(),midi=Math.round(69+12*Math.log2(hz/a()));
 if(selection==='chromatic')return {midi,hz:frequency(midi,a()),offset:0,index:-1};
 let i=Number.isInteger(selection)?selection:ts.reduce((best,t,j)=>Math.abs(cents(hz,t.hz))<Math.abs(cents(hz,ts[best].hz))?j:best,0);
 // Auto mode does not map unrelated high pitches to an open string.
 if(selection==='auto'&&Math.abs(cents(hz,ts[i].hz))>200)return {midi,hz:frequency(midi,a()),offset:0,index:-1};
 return {...ts[i],index:i};
}
function connection(message,active=false){$('status').textContent=message;$('lamp').classList.toggle('active',active);}
function idle(){
 strobeError=NaN;strobeFreq=0;$('note').textContent='—';$('error').textContent='— ¢';$('error').style.color='';$('direction').textContent='Play one string';
 $('measured').textContent='— Hz';$('target').textContent=Number.isInteger(selection)?getTargets()[selection].hz.toFixed(3)+' Hz':'— Hz';$('confidence').textContent='—';$('stage').textContent='WAITING';$('needle').style.opacity='0';$('level').style.width='0';$('db').textContent='— dBFS';
 $('targetLabel').textContent=$('tuning').selectedOptions[0].textContent.split(' · ')[0]+' · '+(selection==='auto'?'Auto string':selection==='chromatic'?'Chromatic':note(getTargets()[selection].midi));
 $('strobeStatus').textContent='STROBE IDLE';$('attack').textContent=$('sustain').textContent=$('drop').textContent='—';
}
function accept(r,t){
 if(!r){tracker.update(null,t,0,0);latest=null;strobeError=NaN;$('note').textContent='—';$('error').textContent='— ¢';$('error').style.color='';$('direction').textContent='Play one string';$('stage').textContent='WAITING';$('strobeStatus').textContent='STROBE IDLE';$('measured').textContent='— Hz';$('confidence').textContent='—';$('needle').style.opacity='0';$('level').style.width='0';$('db').textContent='— dBFS';lastString=-1;highlight();return;}
 r={...r,hz:r.hz*(1+clock()/1e6)};
 const target=targetFor(r.hz),raw=cents(r.hz,target.hz),track=tracker.update(r,t,target.midi,raw);
 const tracking=$('tracking').value;
 const error=tracking==='sustain'&&Number.isFinite(track.sustain)?track.sustain:tracking==='attack'&&Number.isFinite(track.attack)?track.attack:raw;
 const ready=tracking==='live'||(tracking==='sustain'&&Number.isFinite(track.sustain))||(tracking==='attack'&&Number.isFinite(track.attack));
 const tuned=ready&&Math.abs(error)<=Number($('tolerance').value);
 latest={target,r,error};lastString=target.index;
 if(tuned&&target.index>=0&&track.stage==='Sustain')done.add(target.index);
 else if(target.index>=0&&Math.abs(error)>Number($('tolerance').value)*2)done.delete(target.index);
 highlight();$('note').textContent=note(target.midi);$('error').textContent=fmt(error);$('error').style.color=tuned?'var(--mint)':error>0?'var(--amber)':'var(--ink)';
 $('direction').textContent=!ready?'Waiting for tracking window':tuned?'Within tolerance':error>0?'Sharp · tune down':'Flat · tune up';
 $('stage').textContent=track.stage.toUpperCase();$('measured').textContent=r.hz.toFixed(3)+' Hz';$('target').textContent=target.hz.toFixed(3)+' Hz';$('confidence').textContent=Math.round(r.confidence*100)+'%';
 const db=20*Math.log10(r.rms);$('db').textContent=db.toFixed(0)+' dBFS'+(r.peak>.98?' · clip':'');$('level').style.width=clamp((db+65)/65*100,0,100)+'%';
 $('needle').style.opacity='1';$('needle').style.left=clamp(50+error*2,0,100)+'%';
 strobeError=ready?error:NaN;strobeFreq=target.hz;$('strobeStatus').textContent=!ready?'WAITING':tuned?'NEAR CENTER':error>0?'SHARP':'FLAT';
 $('attack').textContent=fmt(track.attack);$('sustain').textContent=fmt(track.sustain);$('drop').textContent=fmt(track.attack-track.sustain);
 history.push({time:performance.now(),error:raw,stage:track.stage});if(history.length>250)history.shift();
}
function send(frame,sr,t,id){
 if(busy||id!==session)return;busy=true;
 if(worker)worker.postMessage({frame,sr,t,id},[frame.buffer]);
 else{try{receive(estimate(frame,sr),spectrum(frame,sr),t);}finally{busy=false;}}
}
function receive(result,spectral,t){
 accept(result,t);acceptStudio(spectral,result?{...result,hz:result.hz*(1+clock()/1e6)}:null,t,a());
}
async function stop(){
 session++;mode='off';clearInterval(timer);
 if(fileAudio){fileAudio.pause();fileAudio.removeAttribute('src');fileAudio.load();fileAudio=null;}if(fileUrl){URL.revokeObjectURL(fileUrl);fileUrl=null;}$('filePlayer').hidden=true;$('filePlayer').replaceChildren();$('audioFile').value='';$('stopInput').hidden=true;$('studioDemo').textContent='Try demo';timer=undefined;busy=false;
 if(worker){worker.terminate();worker=null;}
 try{source?.disconnect();node?.disconnect();muted?.disconnect();}catch{}
 stream?.getTracks().forEach(t=>t.stop());stream=null;source=node=muted=null;
 stopTone();if(ctx){const closing=ctx;ctx=null;try{await closing.close();}catch{}}
 tracker.reset();resetStudio();idle();lastString=-1;highlight();connection('Microphone off');$('mic').textContent='Enable microphone';$('demo').textContent='Try simulated pluck';
}
function setupWorker(){
 try{worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});worker.onmessage=({data})=>{if(data.id===session){busy=false;receive(data.result,data.spectral,data.t);}};worker.onerror=()=>{worker?.terminate();worker=null;busy=false;};}catch{worker=null;}
}
async function startMic(){
 await stop();const id=++session;mode='starting';$('mic').textContent='Cancel';connection('Requesting microphone…');
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone requires HTTPS or localhost.');
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1};if($('device').value)audio.deviceId={exact:$('device').value};
  const acquired=await navigator.mediaDevices.getUserMedia({audio});if(id!==session){acquired.getTracks().forEach(t=>t.stop());return;}stream=acquired;
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio is unavailable.');
  ctx=new AC();await ctx.resume();if(id!==session)return;
  source=ctx.createMediaStreamSource(stream);muted=ctx.createGain();muted.gain.value=0;muted.connect(ctx.destination);setupWorker();
  try{
   await ctx.audioWorklet.addModule(new URL('./processor.js',import.meta.url));if(id!==session)return;
   node=new AudioWorkletNode(ctx,'capture-input');node.port.onmessage=({data})=>send(data.frame,data.sr,data.t,id);source.connect(node);node.connect(muted);
  }catch(e){if(id!==session)return;node=ctx.createAnalyser();node.fftSize=8192;source.connect(node);node.connect(muted);timer=setInterval(()=>{if(id!==session||busy)return;const frame=new Float32Array(8192);node.getFloatTimeDomainData(frame);send(frame,ctx.sampleRate,ctx.currentTime,id);},55);}
  mode='mic';$('stopInput').hidden=false;$('mic').textContent='Stop microphone';connection('Listening · '+(ctx.sampleRate/1000).toFixed(1)+' kHz',true);
  stream.getAudioTracks()[0].addEventListener('ended',()=>{if(id===session)stop();});
  try{const devices=await navigator.mediaDevices.enumerateDevices();if(id!==session)return;const selected=$('device').value;$('device').replaceChildren(new Option('Default microphone',''));devices.filter(d=>d.kind==='audioinput').forEach((d,i)=>$('device').append(new Option(d.label||'Input '+(i+1),d.deviceId)));$('device').value=selected;}catch{}
 }catch(e){if(id!==session)return;await stop();connection(e.name==='NotAllowedError'?'Microphone permission denied':e.message||'Audio input unavailable');}
}
$('mic').onclick=()=>mode==='mic'||mode==='starting'?stop():startMic();
$('device').onchange=()=>{if(mode==='mic')startMic();};
async function startDemo(){
 if(mode==='demo'){await stop();return;}await stop();const id=++session;mode='demo';setupWorker();$('stopInput').hidden=false;$('studioDemo').textContent='Stop demo';connection('Simulated signal · no microphone',true);$('demo').textContent='Stop simulated pluck';
 const sr=48000,start=performance.now()/1000;
 timer=setInterval(()=>{
  if(id!==session||busy)return;
  const t=performance.now()/1000-start,age=t%3.2,ts=getTargets(),target=ts[Number.isInteger(selection)?selection:Math.min(3,ts.length-1)],f=target.hz*2**(-.6/1200),view=getView();
  const frame=Float32Array.from({length:8192},(_,i)=>{
   const u=age-(8192-i)/sr;
   if(view==='vocal'){
    const v=t-(8192-i)/sr,base=frequency(69,a()),rate=5,delta=base*(2**(28/1200)-1);
    const p=2*Math.PI*base*v-delta/rate*Math.cos(2*Math.PI*rate*v);
    return .23*(Math.sin(p)+.44*Math.sin(2*p)+.19*Math.sin(3*p)+.11*Math.sin(5*p));
   }
   if(view==='engineering'){const z=t-(8192-i)/sr;return .22*Math.sin(2*Math.PI*75*z)+.13*Math.sin(2*Math.PI*350*z)+.12*Math.sin(2*Math.PI*1000*z)+.065*Math.sin(2*Math.PI*3700*z)+.04*Math.sin(2*Math.PI*8500*z);}
   if(u<0||u>2.65)return 0;
   const p=2*Math.PI*f*(u+.0035*.17*(1-Math.exp(-u/.17)));
   return .26*Math.exp(-u/1.0)*(Math.sin(p)+.42*Math.sin(2*p)+.24*Math.sin(3*p));
  });send(frame,sr,t,id);
 },55);
}
$('demo').onclick=startDemo;$('studioDemo').onclick=startDemo;$('stopInput').onclick=stop;
$('audioFile').onchange=async()=>{
 const file=$('audioFile').files[0];if(!file)return;await stop();const id=++session;mode='file';$('stopInput').hidden=false;connection('Opening audio…');
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio unavailable.');
  ctx=new AC();await ctx.resume();if(id!==session)return;
  fileUrl=URL.createObjectURL(file);fileAudio=new Audio(fileUrl);fileAudio.controls=true;fileAudio.preload='metadata';fileAudio.volume=1;
  const name=document.createElement('span');name.textContent=file.name;$('filePlayer').append(name,fileAudio);$('filePlayer').hidden=false;
  source=ctx.createMediaElementSource(fileAudio);source.connect(ctx.destination);
  node=ctx.createAnalyser();node.fftSize=8192;source.connect(node);muted=ctx.createGain();muted.gain.value=0;node.connect(muted);muted.connect(ctx.destination);
  setupWorker();timer=setInterval(()=>{if(id!==session||busy||fileAudio.paused||fileAudio.ended)return;const frame=new Float32Array(8192);node.getFloatTimeDomainData(frame);send(frame,ctx.sampleRate,ctx.currentTime,id);},55);
  fileAudio.onplay=()=>connection('Playing audio file · '+(ctx.sampleRate/1000).toFixed(1)+' kHz',true);
  fileAudio.onpause=()=>{if(id===session)connection('Audio paused');};
  fileAudio.onended=()=>{if(id===session)connection('Audio finished');};
  fileAudio.onerror=()=>{if(id===session)connection('Unable to decode this audio file');};
  try{await fileAudio.play();}catch{if(id===session)connection('Press play to analyze audio');}
 }catch(e){if(id===session){await stop();connection(e.message||'Audio could not be opened');}}
};
function stopTone(){if(osc){try{osc.stop();osc.disconnect();toneGain?.disconnect();}catch{}osc=null;toneGain=null;}$('tone').textContent='Play reference tone';}
$('tone').onclick=async()=>{
 if(osc){stopTone();return;}try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio unavailable');
  if(!ctx)ctx=new AC();const toneCtx=ctx;await toneCtx.resume();if(ctx!==toneCtx)return;
  const ts=getTargets(),f=latest?.target.hz??ts[Number.isInteger(selection)?selection:0].hz;
  osc=ctx.createOscillator();toneGain=ctx.createGain();toneGain.gain.value=.055;osc.frequency.value=f;osc.connect(toneGain);toneGain.connect(ctx.destination);osc.start();
  const current=osc;osc.onended=()=>{if(osc===current)stopTone();};osc.stop(ctx.currentTime+2.5);$('tone').textContent='Stop reference tone';
 }catch(e){connection(e.message||'Reference tone unavailable');}
};
function canvasSize(el){const d=Math.min(devicePixelRatio||1,2),w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d);}const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);return {c,w,h};}
function draw(now){
 const dt=Math.min(.1,(now-lastDraw)/1000||0);lastDraw=now;
 // Virtual strobe: phase integrates frequency difference, not a canned animation.
 // Magnified mode scales drift by 12 for easier visual discrimination.
 if(Number.isFinite(strobeError)){const deltaHz=strobeFreq*(2**(strobeError/1200)-1);phase=(phase+deltaHz*dt*($('magnify').checked?12:1))%1;}
 const {c,w,h}=canvasSize($('strobe'));c.clearRect(0,0,w,h);
 const active=Number.isFinite(strobeError);
 for(let row=0;row<4;row++){
  const height=h/4-5,y=row*h/4+2,period=36-row*6,off=((phase*(row+1)*period)%period+period)%period;
  c.fillStyle='#10272a';c.fillRect(0,y,w,height);
  c.fillStyle=active?'#7ae8bb':'#244340';
  for(let x=off-period;x<w;x+=period){c.fillRect(x,y,period*.43,height);c.fillStyle=active?'#327a65':'#1d3935';c.fillRect(x+period*.43,y,period*.15,height);c.fillStyle=active?'#7ae8bb':'#244340';}
 }
 c.fillStyle='#d7fff0';c.globalAlpha=.55;c.fillRect(w/2-1,0,2,h);c.globalAlpha=1;
 const g=canvasSize($('history'));g.c.clearRect(0,0,g.w,g.h);const nowMs=performance.now();history=history.filter(p=>nowMs-p.time<=6000);
 const max=Math.max(5,...history.map(p=>Math.abs(p.error)));const range=Math.min(1200,max);
 for(const v of [-range,0,range]){const y=g.h/2-v/range*(g.h/2-14);g.c.strokeStyle=v===0?'#649785':'#34434e';g.c.beginPath();g.c.moveTo(35,y);g.c.lineTo(g.w,y);g.c.stroke();g.c.fillStyle='#a1b0bb';g.c.font='10px system-ui';g.c.fillText(v.toFixed(0)+'¢',0,y+3);}
 let prev=null;for(const p of history){const x=35+(1-(nowMs-p.time)/6000)*(g.w-35),y=g.h/2-clamp(p.error/range,-1,1)*(g.h/2-14);g.c.strokeStyle=p.stage==='Attack'?'#f9bc78':'#7cf0c6';g.c.fillStyle=g.c.strokeStyle;if(prev&&p.time-prev.time<250){g.c.beginPath();g.c.moveTo(prev.x,prev.y);g.c.lineTo(x,y);g.c.stroke();}g.c.fillRect(x-1,y-1,2,2);prev={x,y,time:p.time};}
 drawStudio(now);requestAnimationFrame(draw);
}
window.addEventListener('pagehide',()=>{stop();});
initStudio();renderStrings();renderOffsets();idle();requestAnimationFrame(draw);
