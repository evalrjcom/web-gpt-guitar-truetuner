import {estimate, note, cents, frequency} from './dsp.js';
import {spectrum,logProfile,normalizedBands,bands,nearestScaleMidi,vibrato} from './spectrum.js';
const $=id=>document.getElementById(id),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const hz=v=>Number.isFinite(v)?v.toFixed(1)+' Hz':'— Hz';
const dec=v=>Number.isFinite(v)&&v>-150?v.toFixed(1):'—';
let view='guitar',current=null,liveSignal=null,held=null,profile=null,reference=null,refGeneration=0,frozen=false,lastPitch=null,waterfall=[],voice=[],voiceSession=[],score={count:0,hit:0,abs:0,low:Infinity,high:-Infinity},peakHold=-160,clipped=false;
let lastRender=0,refA=440;
const rangeBounds={full:[20,20000],voice:[60,8000],low:[20,500]};
export function getView(){return view;}
function resetVoice(){voice=[];voiceSession=[];score={count:0,hit:0,abs:0,low:Infinity,high:-Infinity};for(const k of ['vocalNote','vocalGoal','vocalScore','vocalRange','vocalMae','vibratoRate','vibratoDepth'])$(k).textContent='—';$('vocalFreq').textContent='— Hz';$('vocalError').textContent='— ¢';}
export function resetStudio(){current=null;liveSignal=null;held=null;profile=null;lastPitch=null;waterfall=[];peakHold=-160;clipped=false;frozen=false;$('freeze').textContent='Freeze';$('freeze').setAttribute('aria-pressed','false');$('dominant').textContent=$('centroid').textContent=$('resolution').textContent='— Hz';resetVoice();updateMeters();updateBands();}
export function initStudio(){
 for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{
  view=b.dataset.mode;document.body.dataset.view=view;
  document.querySelectorAll('[data-mode]').forEach(el=>{el.classList.toggle('selected',el===b);el.setAttribute('aria-pressed',String(el===b));});
  $('guitarLayout').hidden=view!=='guitar';$('vocalPanel').hidden=view!=='vocal';
  if(view==='vocal')$('range').value='voice';else $('range').value='full';
  resetVoice();waterfall=[];
 };
 for(let i=0;i<12;i++)$('key').append(new Option(note(60+i).replace(/4$/,''),i));
 for(let i=36;i<=84;i++)$('vocalTarget').append(new Option(note(i),i));
 for(const id of ['key','scale','vocalTarget','vocalTolerance'])$(id).onchange=resetVoice;
 $('vocalClear').onclick=resetVoice;
 $('freeze').onclick=()=>{frozen=!frozen;$('freeze').textContent=frozen?'Resume':'Freeze';$('freeze').setAttribute('aria-pressed',String(frozen));};
 $('resetPeaks').onclick=()=>held=null;
 $('resetMeter').onclick=()=>{peakHold=-160;clipped=false;updateMeters();};
 $('clearWaterfall').onclick=()=>waterfall=[];
 $('range').onchange=()=>waterfall=[];
 $('clearRef').onclick=()=>{refGeneration++;reference=null;$('referenceFile').value='';$('refStatus').textContent='Upload an isolated singer, instrument or mix. Analyzed locally.';$('refRange').textContent=$('refRms').textContent='—';updateBands();};
 $('referenceFile').onchange=()=>{const file=$('referenceFile').files[0];if(file)loadReference(file);};
 for(const [label] of bands){const row=document.createElement('div');row.className='band-row';row.innerHTML='<span>'+label+'</span><div class="band-track"><i></i><b></b></div><strong>—</strong><small class="delta">—</small>';$('bandBalance').append(row);}
}
function voiceUpdate(r,t){
 if(view!=='vocal')return;
 const now=performance.now()/1000;
 if(!r){$('vocalNote').textContent='—';$('vocalFreq').textContent='— Hz';$('vocalError').textContent='— ¢';$('vibratoRate').textContent=$('vibratoDepth').textContent='—';voice.push({t:now,hz:null});voiceSession=[];return;}
 const midi=69+12*Math.log2(r.hz/refA),target=$('vocalTarget').value==='auto'?nearestScaleMidi(r.hz,refA,Number($('key').value),$('scale').value):Number($('vocalTarget').value);
 const err=cents(r.hz,frequency(target,refA));score.count++;score.hit+=Math.abs(err)<=Number($('vocalTolerance').value)?1:0;score.abs+=Math.abs(err);score.low=Math.min(score.low,midi);score.high=Math.max(score.high,midi);
 $('vocalNote').textContent=note(Math.round(midi));$('vocalFreq').textContent=hz(r.hz);$('vocalGoal').textContent=note(target);$('vocalError').textContent=(err>=0?'+':'')+err.toFixed(1)+' ¢';
 $('vocalScore').textContent=(score.hit/score.count*100).toFixed(0)+'%';$('vocalRange').textContent=note(Math.round(score.low))+' – '+note(Math.round(score.high));$('vocalMae').textContent=(score.abs/score.count).toFixed(1)+' ¢';
 voice.push({t:now,midi,target,hz:r.hz});voiceSession.push({t:now,hz:r.hz});voiceSession=voiceSession.filter(p=>p.t>=now-2);
 const vib=vibrato(voiceSession);$('vibratoRate').textContent=vib?vib.rate.toFixed(1)+' Hz':'—';$('vibratoDepth').textContent=vib?'±'+vib.depth.toFixed(0)+' ¢':'—';
}
export function acceptStudio(spec,r,t,a){
 refA=a;voiceUpdate(r,t);
 if(!spec)return;
 // Freeze affects spectrum and waterfall only; meters remain live.
 liveSignal=spec;peakHold=Math.max(peakHold,spec.peakDb);clipped ||= spec.clips>0;
 updateMeters(spec);
 if(!frozen){
  current=spec;lastPitch=r?.hz??null;profile=logProfile(spec);
  if(!held||held.length!==profile.length)held=profile.slice();else for(let i=0;i<held.length;i++)held[i]=Math.max(held[i],profile[i]);
  waterfall.push(profile);if(waterfall.length>130)waterfall.shift();
  $('dominant').textContent=hz(spec.peakHz);$('centroid').textContent=hz(spec.centroid);$('resolution').textContent=hz(spec.hzPerBin);
  $('fftInfo').textContent='8,192-point Hann FFT · '+(spec.hzPerBin*8192/1000).toFixed(1)+' kHz sample rate';updateBands();
 }
}
function updateMeters(s=liveSignal){
 const pk=s?.peakDb??-160,rms=s?.rmsDb??-160;
 $('peakMeter').style.height=clamp((pk+60)/60*100,0,100)+'%';$('rmsMeter').style.height=clamp((rms+60)/60*100,0,100)+'%';$('peakMarker').style.bottom=clamp((peakHold+60)/60*100,0,100)+'%';
 $('peakValue').textContent=dec(pk);$('rmsValue').textContent=dec(rms);$('crestValue').textContent=s?.crest==null?'—':dec(s.crest)+' dB';$('clipValue').textContent=clipped?'CLIPPED':'CLEAR';$('clipValue').classList.toggle('hot',clipped);
}
function updateBands(){
 const live=current?normalizedBands(current.bandPowers):null,ref=reference?.bands;
 [...$('bandBalance').children].forEach((row,i)=>{const v=live?.[i]??0;row.querySelector('i').style.width=v+'%';const marker=row.querySelector('b');marker.style.display=ref?'block':'none';marker.style.left=clamp(ref?.[i]??0,0,99.5)+'%';row.querySelector('strong').textContent=live?v.toFixed(0)+'%':'—';const delta=row.querySelector('.delta');const diff=v-(ref?.[i]??0);delta.textContent=live&&ref?(diff>=0?'+':'')+diff.toFixed(0)+'pp':'—';delta.title=ref?'Reference '+ref[i].toFixed(1)+'%':'';});
}
async function loadReference(file){
 const id=++refGeneration;reference=null;updateBands();$('refRange').textContent=$('refRms').textContent='—';
 if(file.size>60*1024*1024){$('refStatus').textContent='Choose an audio file smaller than 60 MB.';return;}
 $('refStatus').textContent='Analyzing '+file.name+'…';let decoder;
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio is unavailable.');
  decoder=new AC();const audio=await decoder.decodeAudioData(await file.arrayBuffer());if(id!==refGeneration)return;
  const sr=audio.sampleRate,n=8192,end=Math.min(audio.length,Math.floor(sr*30)),channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
  if(end<1024)throw Error('Reference is too short.');
  const frames=Math.min(90,Math.max(1,Math.ceil(end/n))),sum=new Float64Array(160),bp=Array(7).fill(0),notes=[];
  let rmsPower=0,count=0;
  for(let i=0;i<frames;i++){
   const start=Math.floor(i*Math.max(0,end-n)/Math.max(1,frames-1)),data=new Float32Array(n);
   for(let j=0;j<n&&start+j<end;j++){let a=0;for(const ch of channels)a+=ch[start+j];data[j]=a/channels.length;}
   const spec=spectrum(data,sr);if(spec.rmsDb>-75){
    const p=logProfile(spec);for(let k=0;k<p.length;k++)sum[k]+=10**(p[k]/10);
    spec.bandPowers.forEach((x,k)=>bp[k]+=x);rmsPower+=10**(spec.rmsDb/10);count++;
    const r=estimate(data,sr);if(r)notes.push(69+12*Math.log2(r.hz/440));
   }
   if(i%5===0){await new Promise(resolve=>setTimeout(resolve,0));if(id!==refGeneration)return;}
  }
  if(!count)throw Error('No usable audio above the silence threshold.');
  reference={profile:Float32Array.from(sum,v=>10*Math.log10(Math.max(v/count,1e-16))),bands:normalizedBands(bp)};
  $('refStatus').textContent=file.name+' · '+Math.min(30,audio.duration).toFixed(1)+' s sample · '+count+' active frames';
  $('refRange').textContent=notes.length?note(Math.round(Math.min(...notes)))+' – '+note(Math.round(Math.max(...notes))):'No clear pitch';
  $('refRms').textContent=(10*Math.log10(rmsPower/count)).toFixed(1)+' dBFS';updateBands();
 }catch(e){if(id===refGeneration)$('refStatus').textContent=e.message||'Could not decode reference.';}finally{if(decoder)try{await decoder.close();}catch{}}
}
function canvas(el){const d=Math.min(devicePixelRatio||1,2),w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d);}const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);return {c,w,h};}
const labels=[20,30,50,60,100,200,250,500,1000,2000,5000,8000,10000,20000];
const fLabel=f=>f>=1000?(f/1000)+'k':String(f);
const profileF=(f,n=160)=>clamp(Math.floor(Math.log(f/20)/Math.log(1000)*n),0,n-1);
function drawSpectrum(){
 const {c,w,h}=canvas($('spectrum')),[lo,hi]=rangeBounds[$('range').value],left=34,right=w-9,top=12,bottom=h-23;
 const x=f=>left+Math.log(f/lo)/Math.log(hi/lo)*(right-left),y=d=>top+(0-clamp(d,-100,0))/100*(bottom-top);
 c.font='10px system-ui';c.textBaseline='middle';c.fillStyle='#8da3b6';c.strokeStyle='#263949';c.lineWidth=1;
 for(let v=0;v>=-100;v-=20){c.beginPath();c.moveTo(left,y(v));c.lineTo(right,y(v));c.stroke();c.fillText(v,4,y(v));}
 let last=-100;for(const f of labels){if(f<lo||f>hi||x(f)-last<30)continue;last=x(f);c.beginPath();c.moveTo(last,top);c.lineTo(last,bottom);c.stroke();c.fillText(fLabel(f),Math.min(last-8,right-19),h-10);}
 if($('harmonics').checked&&lastPitch&&profile){c.setLineDash([3,4]);c.strokeStyle='#416d7c';c.fillStyle='#83d5e4';for(let n=1;n<=12;n++){const f=lastPitch*n;if(f<lo||f>hi)continue;c.beginPath();c.moveTo(x(f),top);c.lineTo(x(f),bottom);c.stroke();if(n<=6)c.fillText('H'+n,x(f)+2,top+9);}c.setLineDash([]);}
 function line(p,color,width,fill=false){
  if(!p)return;const norm=$('normalize').checked?Math.max(...p):0;c.beginPath();let first=true;
  for(let i=0;i<p.length;i++){const f=20*1000**((i+.5)/p.length);if(f<lo||f>hi)continue;const px=x(f),py=y(p[i]-norm);if(first){c.moveTo(px,py);first=false;}else c.lineTo(px,py);}
  if(fill){c.lineTo(right,bottom);c.lineTo(left,bottom);c.closePath();const grad=c.createLinearGradient(0,top,0,bottom);grad.addColorStop(0,'#43d8f738');grad.addColorStop(1,'#43d8f700');c.fillStyle=grad;c.fill();line(p,color,width,false);return;}
  c.strokeStyle=color;c.lineWidth=width;c.stroke();
 }
 if($('holdPeaks').checked)line(held,'#ae94ff',1);line(reference?.profile,'#ffc477',1.5);line(profile,'#43d8f7',2,true);
 $('specUnits').textContent=$('normalize').checked?'dB relative to each peak':'dBFS / bin';
}
function drawWaterfall(){
 const {c,w,h}=canvas($('waterfall')),[lo,hi]=rangeBounds[$('range').value],left=32,right=w-5,top=5,bottom=h-18;
 const y=f=>top+(1-Math.log(f/lo)/Math.log(hi/lo))*(bottom-top);
 c.font='10px system-ui';c.fillStyle='#91a6ba';for(const f of [20,60,100,250,500,1000,2000,5000,10000,20000])if(f>=lo&&f<=hi)c.fillText(fLabel(f),2,y(f)+3);
 const width=(right-left)/130,height=(bottom-top)/100;
 for(let i=0;i<waterfall.length;i++){const p=waterfall[i],xx=right-(waterfall.length-i)*width;for(let j=0;j<100;j++){const f=lo*(hi/lo)**(j/100),d=p[profileF(f)],v=clamp((d+90)/90,0,1);c.fillStyle=v<.35?'rgb('+Math.round(15+v*50)+','+Math.round(23+v*80)+','+Math.round(50+v*190)+')':v<.72?'hsl('+Math.round(237-(v-.35)*300)+',75%,'+Math.round(45+v*12)+'%)':'hsl('+Math.round(125-(v-.72)*260)+',90%,'+Math.round(50+v*27)+'%)';c.fillRect(xx,bottom-(j+1)*height,width+1,height+1);}}
 c.fillStyle='#91a6ba';c.fillText('older',left,h-5);c.fillText('now',right-24,h-5);
}
function drawWave(){
 const {c,w,h}=canvas($('waveform'));c.strokeStyle='#334a5c';c.beginPath();c.moveTo(0,h/2);c.lineTo(w,h/2);c.stroke();
 if(!liveSignal)return;c.strokeStyle='#43d8f7';c.beginPath();const p=liveSignal.waveform;for(let i=0;i<p.length/2;i++){const x=i/(p.length/2-1)*w;c.moveTo(x,h/2-p[2*i]*h*.46);c.lineTo(x,h/2-p[2*i+1]*h*.46);}c.stroke();
}
function drawVoice(now){
 if(view!=='vocal')return;voice=voice.filter(p=>p.t>=now-8);
 const {c,w,h}=canvas($('vocalGraph')),left=42,right=w-10,top=10,bottom=h-22;
 const good=voice.filter(p=>p.hz),values=good.flatMap(p=>[p.midi,p.target]);
 let low=values.length?Math.floor(Math.min(...values))-2:55,high=values.length?Math.ceil(Math.max(...values))+2:67;
 if(high-low<8){low-=Math.floor((8-high+low)/2);high=low+8;}
 const y=m=>top+(high-m)/(high-low)*(bottom-top),x=t=>left+(1-(now-t)/8)*(right-left);
 c.font='10px system-ui';for(let m=low;m<=high;m++){if((high-low>22)&&m%2)continue;c.fillStyle='#91a6ba';c.fillText(note(m),5,y(m)+3);c.strokeStyle='#263949';c.beginPath();c.moveTo(left,y(m));c.lineTo(right,y(m));c.stroke();}
 for(let s=0;s<=8;s+=2){const xx=x(now-s);c.fillStyle='#91a6ba';c.fillText(s===0?'NOW':'−'+s+'s',Math.min(xx,right-22),h-5);}
 let prev=null;for(const p of voice){if(!p.hz){prev=null;continue;}const xx=x(p.t);c.strokeStyle='#ffc477';c.beginPath();c.moveTo(xx-2,y(p.target));c.lineTo(xx+2,y(p.target));c.stroke();if(prev&&p.t-prev.t<.2){c.strokeStyle='#43d8f7';c.lineWidth=2;c.beginPath();c.moveTo(x(prev.t),y(prev.midi));c.lineTo(xx,y(p.midi));c.stroke();}prev=p;}
}
export function drawStudio(now){
 if(now-lastRender<70)return;lastRender=now;drawSpectrum();drawWaterfall();drawWave();drawVoice(now/1000);
}
