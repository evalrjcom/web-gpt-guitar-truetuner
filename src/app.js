import {Analysis} from './analysis.js';
import {initLab,syncLab,acceptLab,resetLab,clearTake,selectDeviceProfile} from './lab.js';
import {cents,frequency,note,targets,tunings,sweeteners,PluckTracker} from './dsp.js';
import {openWav,wavFrame} from './reference.js';
import {initStudio,acceptStudio,resetStudio,drawStudio,getView,clearLiveStudio} from './studio.js';
import {FrameGate} from './lifecycle.js';
import {frameSizeForRate} from './capture.js';
const $=id=>document.getElementById(id), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const fmt=v=>Number.isFinite(v)?(v>=0?'+':'')+v.toFixed(1)+' ¢':'—';
let offsets=[...sweeteners.equal], selection='auto', lastString=-1, done=new Set(), history=[], tracker=new PluckTracker();
let fileAudio,fileUrl;
let ctx,stream,source,node,muted,worker,timer,osc,toneGain,session=0,mode='off',latest=null,phase=0,lastDraw=0,strobeError=NaN,strobeFreq=0;
const gate=new FrameGate(),fallbackEngine=new Analysis();
let meterEpoch=0,labReady=false,lastFrameAt=0,captureEpoch=0;
let toneRequest=0, toneCtx,micIdentity=null;
const a=()=>clamp(Number($('reference').value)||440,400,480);
const capo=()=>clamp(Math.round(Number($('capo').value)||0),0,12);
const clock=()=>clamp(Number($('clock').value)||0,-1000,1000);
const getTargets=()=>targets($('tuning').value,a(),offsets,capo());
const configKeys=['tuning','sweet','reference','capo','tracking','tolerance','clock','magnify'];
function persist(){try{localStorage.setItem('truetuner-v1',JSON.stringify({offsets,settings:Object.fromEntries(configKeys.map(k=>[k,k==='magnify'?$(k).checked:$(k).value]))}));}catch{}}
try{const saved=JSON.parse(localStorage.getItem('truetuner-v1'));if(saved){for(const k of configKeys)if(saved.settings?.[k]!==undefined){if(k==='magnify')$(k).checked=!!saved.settings[k];else $(k).value=saved.settings[k];}if(Array.isArray(saved.offsets))offsets=saved.offsets.map(x=>clamp(Number(x)||0,-50,50));}}catch{}
if(!Object.hasOwn(tunings,$('tuning').value))$('tuning').value='standard';
for(const k of ['sweet','tracking','tolerance'])if(!$(k).value)$(k).selectedIndex=0;
$('reference').value=a();$('capo').value=capo();$('clock').value=clock();
function configChanged(){gate.invalidate();tracker.reset();history=[];done.clear();latest=null;lastString=-1;renderStrings();renderOffsets();idle();persist();if(labReady){syncLab();resetLab();}resetAnalysisMeter();}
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
$('clear').onclick=()=>{gate.invalidate();history=[];tracker.reset();$('attack').textContent=$('sustain').textContent=$('drop').textContent='—';};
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
 if(!r){tracker.reset();latest=null;idle();lastString=-1;highlight();if(history.at(-1)?.error!=null)history.push({time:performance.now(),error:null});return;}
 r={...r,hz:r.hz*(1+(mode==='mic'?clock():0)/1e6)};
 const target=targetFor(r.hz),raw=cents(r.hz,target.hz),track=tracker.update(r,t,target.midi,raw);
 const tracking=$('tracking').value;
 const error=tracking==='sustain'&&Number.isFinite(track.sustain)?track.sustain:tracking==='attack'&&Number.isFinite(track.attack)?track.attack:raw;
 const ready=tracking==='live'||(tracking==='sustain'&&Number.isFinite(track.sustain))||(tracking==='attack'&&Number.isFinite(track.attack));
 const tuned=ready&&Math.abs(error)<=Number($('tolerance').value);
 latest={target,r,error};lastString=target.index;
 if(tuned&&target.index>=0&&track.stage==='Sustain')done.add(target.index);
 else if(target.index>=0&&Math.abs(error)>Number($('tolerance').value)*2)done.delete(target.index);
 highlight();$('note').textContent=note(Math.round(69+12*Math.log2(r.hz/a())));$('error').textContent=ready?fmt(error):'— ¢';$('error').style.color=tuned?'var(--mint)':error>0?'var(--amber)':'var(--ink)';
 $('direction').textContent=!ready?'Waiting for tracking window':tuned?'Within tolerance':error>0?'Sharp · tune down':'Flat · tune up';
 $('stage').textContent=track.stage.toUpperCase();$('measured').textContent=r.hz.toFixed(3)+' Hz';$('target').textContent=target.hz.toFixed(3)+' Hz';$('confidence').textContent=Math.round(r.confidence*100)+'%';
 const db=20*Math.log10(r.rms);$('db').textContent=db.toFixed(0)+' dBFS'+(r.peak>.98?' · clip':'');$('level').style.width=clamp((db+65)/65*100,0,100)+'%';
 $('needle').style.opacity=ready?'1':'0';$('needle').style.left=clamp(50+error*2,0,100)+'%';
 strobeError=ready?error:NaN;strobeFreq=target.hz;$('strobeStatus').textContent=!ready?'WAITING':tuned?'NEAR CENTER':error>0?'SHARP':'FLAT';
 $('attack').textContent=fmt(track.attack);$('sustain').textContent=fmt(track.sustain);$('drop').textContent=fmt(track.attack-track.sustain);
 history.push({time:performance.now(),error:raw,stage:track.stage});if(history.length>250)history.shift();
}
function dropWorker(){
 const old=worker;worker=null;
 if(old){old.onmessage=null;old.onerror=null;old.onmessageerror=null;old.terminate();}
}
function send(frame,sr,t,id,left=null,right=null,loud=null){
 if(id!==session)return;
 // AUDIT: timeout or error falls back to the main-thread engine; reject stale tokens.
 const now=performance.now();
 if(gate.expired(now)){dropWorker();gate.invalidate();}
 const token=gate.begin(id,now);if(!token)return;
 const requestedMode=getView();
 const payload={frame,left,right,sr,t,token,mode:requestedMode,epoch:meterEpoch,harmonics:$('harmonics').checked,stereoSpectrum:$('stereoSpectrum').checked,loud};
 if(worker){try{worker.postMessage(payload,[frame.buffer,...(left&&right?[left.buffer,right.buffer]:[])]);return;}catch{dropWorker();}}
 try{if(frame.byteLength){const x=fallbackEngine.analyze(payload);receive(x.result,x.spectral,t,x.metrics);}}
 catch(error){console.warn('Audio analysis skipped:',error);}
 finally{gate.finish(token);}
}
function receive(result,spectral,t,metrics){
 if(mode==='mic'&&!lastFrameAt)connection('Listening · microphone',true);lastFrameAt=performance.now();
 const corrected=result?{...result,hz:result.hz*(1+(mode==='mic'?clock():0)/1e6)}:null;
 if(getView()==='guitar')accept(result,t);acceptStudio(spectral,corrected,t,a(),metrics);acceptLab(result,corrected,spectral,t,metrics,getView(),mode);
}
function resetAnalysisMeter(){meterEpoch++;gate.invalidate();if(node?.port)node.port.postMessage({meterReset:true,meterEpoch});}
function clearCurrent(){
 lastFrameAt=0;meterEpoch++;
 if(node?.port)node.port.postMessage({reset:true,epoch:++captureEpoch,meterEpoch});
 // AUDIT: invalidate queued frames as soon as playback stops or seeks.
 gate.invalidate();tracker.reset();latest=null;lastString=-1;idle();highlight();clearLiveStudio();resetLab(true);
}
function stop(preserveTake=true){
 // AUDIT: synchronous ownership transfer before asynchronous context close.
 session=gate.restart();lastFrameAt=0;mode='off';clearInterval(timer);timer=undefined;
 if(fileAudio){fileAudio.onplay=fileAudio.onpause=fileAudio.onended=fileAudio.onerror=fileAudio.onseeking=null;fileAudio.pause();fileAudio.removeAttribute('src');fileAudio.load();fileAudio=null;}
 if(fileUrl){URL.revokeObjectURL(fileUrl);fileUrl=null;}
 $('filePlayer').hidden=true;$('filePlayer').replaceChildren();$('audioFile').value='';$('stopInput').hidden=true;$('studioDemo').textContent='Try demo';
 dropWorker();
 for(const n of [source,node,muted])try{n?.disconnect();}catch{}
 stream?.getTracks().forEach(t=>t.stop());stream=null;micIdentity=null;source=node=muted=null;
 stopTone();const closing=ctx;ctx=null;if(closing&&closing.state!=='closed')closing.close().catch(()=>{});
 tracker.reset();resetStudio();resetLab(preserveTake!==false);meterEpoch++;latest=null;history=[];done.clear();idle();lastString=-1;highlight();connection('Microphone off');$('mic').textContent='Enable microphone';$('demo').textContent='Try simulated pluck';
}
function setupWorker(){
 try{
  const active=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});worker=active;
  active.onmessage=({data})=>{if(worker!==active||!gate.finish(data.token))return;if(data.error){dropWorker();return;}receive(data.result,data.spectral,data.t,data.metrics);};
  const recover=()=>{if(worker===active){dropWorker();gate.invalidate();}};active.onerror=recover;active.onmessageerror=recover;
 }catch{worker=null;}
}
async function startMic(){
 stop(false);const id=session;mode='starting';$('mic').textContent='Cancel';connection('Requesting microphone…');
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone requires HTTPS or localhost.');
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:2}};if($('device').value)audio.deviceId={exact:$('device').value};
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio is unavailable.');
  // Open from the click gesture (mobile Safari); request permission without
  // waiting for resume, so a suspended context cannot deadlock the prompt.
  const opening=new AC();ctx=opening;opening.resume().catch(()=>{});
  const acquired=await navigator.mediaDevices.getUserMedia({audio});if(id!==session){acquired.getTracks().forEach(t=>t.stop());return;}stream=acquired;
  if(id!==session)return;
  const actual=stream.getAudioTracks()[0]?.getSettings?.();micIdentity=actual?.deviceId?{device:actual.deviceId,rate:opening.sampleRate}:null;selectDeviceProfile(micIdentity);
  opening.resume().catch(()=>{});
  source=ctx.createMediaStreamSource(stream);muted=ctx.createGain();muted.gain.value=0;muted.connect(ctx.destination);setupWorker();
  try{
   await ctx.audioWorklet.addModule(new URL('./processor.js',import.meta.url));if(id!==session)return;
   node=new AudioWorkletNode(ctx,'capture-input',{channelCountMode:'max'});captureEpoch=0;node.port.postMessage({meterReset:true,meterEpoch});node.port.onmessage=({data})=>{if(data.epoch===captureEpoch&&data.meterEpoch===meterEpoch)send(data.frame,data.sr,data.t,id,data.left,data.right,data.loud);};source.connect(node);node.connect(muted);
  }catch(e){if(id!==session)return;node=ctx.createAnalyser();node.fftSize=frameSizeForRate(ctx.sampleRate);source.connect(node);node.connect(muted);timer=setInterval(()=>{if(id!==session||ctx.state!=='running')return;const frame=new Float32Array(node.fftSize);node.getFloatTimeDomainData(frame);send(frame,ctx.sampleRate,ctx.currentTime,id);},55);}
  mode='mic';$('stopInput').hidden=false;$('mic').textContent='Stop microphone';connection('Listening · '+(ctx.sampleRate/1000).toFixed(1)+' kHz',true);
  stream.getAudioTracks()[0].addEventListener('ended',()=>{if(id===session)stop();});
  opening.onstatechange=()=>{if(id===session&&mode==='mic'){connection(opening.state==='running'?'Listening · '+(opening.sampleRate/1000).toFixed(1)+' kHz':'Microphone suspended · tap Resume',opening.state==='running');$('mic').textContent=opening.state==='running'?'Stop microphone':'Resume microphone';}};
  if(opening.state!=='running'){$('mic').textContent='Resume microphone';connection('Microphone suspended · tap Resume');}
  try{const devices=await navigator.mediaDevices.enumerateDevices();if(id!==session)return;const selected=$('device').value;$('device').replaceChildren(new Option('Default microphone',''));devices.filter(d=>d.kind==='audioinput').forEach((d,i)=>$('device').append(new Option(d.label||'Input '+(i+1),d.deviceId)));$('device').value=selected;}catch{}
 }catch(e){if(id!==session)return;stop();connection(e.name==='NotAllowedError'?'Microphone permission denied':e.message||'Audio input unavailable');}
}
$('mic').onclick=()=>{if(mode==='mic'&&ctx?.state==='suspended'){ctx.resume().catch(()=>connection('Unable to resume microphone'));return;}if(mode==='mic'||mode==='starting')stop();else startMic();};
$('device').onchange=()=>{if(mode==='mic')startMic();};
async function startDemo(){
 if(mode==='demo'){stop();return;}stop(false);const id=session;mode='demo';setupWorker();$('stopInput').hidden=false;$('studioDemo').textContent='Stop demo';connection('Simulated signal · no microphone',true);$('demo').textContent='Stop simulated pluck';
 const sr=48000,start=performance.now()/1000;
 timer=setInterval(()=>{
  if(id!==session)return;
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
 const file=$('audioFile').files[0];if(!file)return;stop(false);const id=session;mode='file';$('stopInput').hidden=false;connection('Opening audio…');
 try{
  // AUDIT: expose a trusted play button before asynchronous decoding. WAV
  // analysis uses bounded random access to PCM, not a MediaElementSource
  // graph (Firefox can produce silence in that graph).
  fileUrl=URL.createObjectURL(file);const player=new Audio(fileUrl);fileAudio=player;player.controls=true;player.preload='metadata';
  const name=document.createElement('span');name.textContent=file.name;
  const play=document.createElement('button');play.textContent='Play / analyze';play.id='filePlay';play.disabled=true;
  $('filePlayer').append(name,play,player);$('filePlayer').hidden=false;
  const active=()=>id===session&&fileAudio===player;
  let wav=null,silent=false,silentPlaying=false,silentT=0,silentStart=0,mediaFailed=false;
  const seek=document.createElement('input');seek.type='range';seek.min='0';seek.step='.01';seek.value='0';seek.hidden=true;seek.setAttribute('aria-label','Silent analysis position');seek.id='fileSeek';
  $('filePlayer').append(seek);
  const time=()=>silent?Math.min(wav.duration,silentT+(silentPlaying?(performance.now()-silentStart)/1000:0)):player.currentTime;
  function useSilent(){
   if(!active()||!wav)return;
   // AUDIT: native playback can fail independently of valid PCM (headless
   // Firefox or unavailable output device). Preserve analysis, never imply sound.
   if(!silent){silentT=Math.min(wav.duration,Number.isFinite(player.currentTime)?player.currentTime:0);silent=true;player.pause();player.hidden=true;seek.hidden=false;seek.max=String(wav.duration);seek.value=String(silentT);clearCurrent();}
   connection('Silent WAV analysis · audio playback unavailable');
  }
  seek.oninput=()=>{if(!silent)return;silentT=Number(seek.value);silentStart=performance.now();clearCurrent();clearTake();};

  let parsed=false,playRequested=false;
  function startPlayback(){if(!active())return;playRequested=true;const res=ctx?.state==='suspended'?ctx.resume():Promise.resolve();const p=player.play();res.catch(()=>{});p.catch(()=>{if(active()&&wav&&mediaFailed){useSilent();if(!silentPlaying){silentStart=performance.now();silentPlaying=true;play.textContent='Pause analysis';connection('Silent WAV analysis · no audio output',true);}}else if(active())connection('Press Play / analyze to start audio');});}
  play.onclick=()=>{
   if(silent){if(silentPlaying){silentT=time();silentPlaying=false;clearCurrent();play.textContent='Play / analyze';connection('Silent analysis paused');}
    else{if(silentT>=wav.duration)silentT=0;silentStart=performance.now();silentPlaying=true;play.textContent='Pause analysis';connection('Silent WAV analysis · no audio output',true);}return;}
   if(player.paused)startPlayback();else player.pause();
  };
  player.addEventListener('pointerdown',()=>{if(active()&&ctx?.state==='suspended')ctx.resume().catch(()=>{});});
  player.addEventListener('keydown',()=>{if(active()&&ctx?.state==='suspended')ctx.resume().catch(()=>{});});
  player.onplay=()=>{if(active()&&!silent){if(ctx?.state==='suspended')ctx.resume().catch(()=>{});play.textContent='Pause analysis';connection('Playing audio file',true);}};
  player.onpause=()=>{if(active()&&!silent){clearCurrent();play.textContent='Play / analyze';connection('Audio paused');}};
  player.onended=()=>{if(active()&&!silent){clearCurrent();play.textContent='Play / analyze';connection('Audio finished');}};
  player.onerror=()=>{if(active()){
   mediaFailed=true;
   if(wav){const wasPlaying=play.textContent==='Pause analysis'||playRequested;useSilent();if(wasPlaying&&!silentPlaying){silentStart=performance.now();silentPlaying=true;play.textContent='Pause analysis';connection('Silent WAV analysis · no audio output',true);}}
   else if(parsed){const reason=player.error?.message;stop();connection('Unable to play audio'+(reason?' · '+reason:''));}
  }};
  player.onseeking=()=>{if(active()){clearCurrent();clearTake();}};
  wav=await openWav(file);parsed=true;if(!active())return;if(mediaFailed&&wav)useSilent();else if(mediaFailed)throw Error('Browser cannot play this audio format.');
  setupWorker();
  if(wav){
   const n=frameSizeForRate(wav.sampleRate);let reading=false,previous=-1;
   timer=setInterval(async()=>{
    if(!active()||reading||(silent?!silentPlaying:player.paused||player.ended||player.seeking))return;
    const t=time();if(silent){seek.value=String(t);if(t>=wav.duration){silentPlaying=false;silentT=wav.duration;clearCurrent();play.textContent='Play / analyze';connection('Silent analysis finished');return;}}if(t===previous)return;previous=t;reading=true;const epoch=meterEpoch;
    try{const x=await wavFrame(wav,t,n);if(active()&&epoch===meterEpoch&&(silent?silentPlaying:!player.paused&&!player.seeking&&!player.ended))send(x.frame,x.sr,x.t,id,x.left,x.right);}
    catch{if(active()){stop();connection('Unable to read WAV samples');}}finally{reading=false;}
   },45);
  }else{
   const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio unavailable.');
   const opening=new AC();ctx=opening;opening.resume().catch(()=>{});
   source=opening.createMediaElementSource(player);source.connect(opening.destination);
   // Analyser fallback is connected before worklet startup so it can recover
   // stalled or unsupported worklets without changing the audible signal.
   const analyser=opening.createAnalyser();analyser.fftSize=frameSizeForRate(opening.sampleRate);source.connect(analyser);
   muted=opening.createGain();muted.gain.value=0;analyser.connect(muted);muted.connect(opening.destination);
   let lastWorklet=-Infinity;node=analyser;
   timer=setInterval(()=>{if(!active()||player.paused||player.ended||player.seeking||opening.state!=='running'||performance.now()-lastWorklet<350)return;const frame=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(frame);send(frame,opening.sampleRate,opening.currentTime,id);},55);
   try{await opening.audioWorklet.addModule(new URL('./processor.js',import.meta.url));if(!active())return;
    node=new AudioWorkletNode(opening,'capture-input',{channelCountMode:'max'});captureEpoch=0;node.port.postMessage({meterReset:true,meterEpoch});
    node.port.onmessage=({data})=>{if(active()&&data.epoch===captureEpoch&&data.meterEpoch===meterEpoch&&!player.paused&&!player.ended&&!player.seeking){lastWorklet=performance.now();send(data.frame,data.sr,data.t,id,data.left,data.right,data.loud);}};source.connect(node);node.connect(muted);
   }catch{if(!active())return;node=analyser;}
  }
  if(!active())return;play.disabled=false;connection(silent?'Ready · silent WAV analysis':'Ready · Play / analyze');
 }catch(e){if(id===session){stop();connection(e.message||'Audio could not be opened');}}
};
function stopTone(){
 toneRequest++;const playing=osc,gain=toneGain,closing=toneCtx;osc=toneGain=toneCtx=null;
 if(playing){playing.onended=null;try{playing.stop();}catch{}try{playing.disconnect();}catch{}}
 try{gain?.disconnect();}catch{}
 if(closing&&closing.state!=='closed')closing.close().catch(()=>{});
 $('tone').textContent='Play reference tone';
}
$('tone').onclick=async()=>{
 if(osc||toneCtx||$('tone').textContent==='Cancel tone'){stopTone();return;}
 const request=++toneRequest;$('tone').textContent='Cancel tone';
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio unavailable');
  const audioCtx=ctx||new AC();if(!ctx)toneCtx=audioCtx;
  await audioCtx.resume();if(request!==toneRequest)return;
  const ts=getTargets(),f=latest?.target.hz??ts[Number.isInteger(selection)?selection:0].hz;
  osc=audioCtx.createOscillator();toneGain=audioCtx.createGain();toneGain.gain.value=.055;osc.frequency.value=f;osc.connect(toneGain);toneGain.connect(audioCtx.destination);osc.start();
  const playing=osc;osc.onended=()=>{if(osc===playing)stopTone();};osc.stop(audioCtx.currentTime+2.5);$('tone').textContent='Stop reference tone';
 }catch(e){if(request===toneRequest){stopTone();connection(e.message||'Reference tone unavailable');}}
};
function canvasSize(el){const d=Math.min(devicePixelRatio||1,2),w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d);}const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);return {c,w,h};}
function draw(now){
 const dt=Math.min(.1,(now-lastDraw)/1000||0);lastDraw=now;
 // AUDIT: suspended contexts/backgrounded devices must not leave a false live note.
 if(lastFrameAt&&now-lastFrameAt>1500){clearCurrent();if(mode==='mic')connection('Waiting for audio input');}
 // Virtual strobe: phase integrates frequency difference, not a canned animation.
 // Magnified mode scales drift by 12 for easier visual discrimination.
 if(Number.isFinite(strobeError)&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const deltaHz=strobeFreq*Math.expm1(Math.LN2*strobeError/1200);phase=(phase+clamp(deltaHz*($('magnify').checked?12:1),-2,2)*dt)%1;}
 if(getView()==='guitar'){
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
 const max=Math.max(5,...history.filter(p=>p.error!=null).map(p=>Math.abs(p.error)));const range=Math.min(1200,max);
 for(const v of [-range,0,range]){const y=g.h/2-v/range*(g.h/2-14);g.c.strokeStyle=v===0?'#649785':'#34434e';g.c.beginPath();g.c.moveTo(35,y);g.c.lineTo(g.w,y);g.c.stroke();g.c.fillStyle='#a1b0bb';g.c.font='10px system-ui';g.c.fillText(v.toFixed(0)+'¢',0,y+3);}
 let prev=null;for(const p of history){if(p.error==null){prev=null;continue;}const x=35+(1-(nowMs-p.time)/6000)*(g.w-35),y=g.h/2-clamp(p.error/range,-1,1)*(g.h/2-14);g.c.strokeStyle=p.stage==='Attack'?'#f9bc78':'#7cf0c6';g.c.fillStyle=g.c.strokeStyle;if(prev&&p.time-prev.time<250){g.c.beginPath();g.c.moveTo(prev.x,prev.y);g.c.lineTo(x,y);g.c.stroke();}g.c.fillRect(x-1,y-1,2,2);prev={x,y,time:p.time};}
 }
 drawStudio(now);requestAnimationFrame(draw);
}
window.addEventListener('pagehide',()=>{stop();});
initStudio(()=>{clearCurrent();resetLab();history=[];});initLab({targets:getTargets,a,capo,clock,inputMode:()=>mode,device:()=>micIdentity?.device??$("device").value,identity:()=>micIdentity,applyClock:v=>{$('clock').value=Math.round(v);configChanged();},applyOffsets:vs=>{offsets=getTargets().map((x,i)=>vs[i]??x.offset);$('sweet').value='custom';configChanged();},resetMeter:resetAnalysisMeter});labReady=true;renderStrings();renderOffsets();idle();requestAnimationFrame(draw);

if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('./sw.js').catch(()=>{});
