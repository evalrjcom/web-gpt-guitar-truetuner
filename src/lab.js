import {stableReading,clockFit,intonation,fitSweetener,partials,alignPitch,med,cent} from './advanced.js';
import {note,frequency} from './dsp.js';
const $=id=>document.getElementById(id),fmt=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—';
let config,rows=[],signature='',recent=[],rawRecent=[],cal=[],report=[],live=[],reference=[],lastT=-Infinity,lastReport=-Infinity,lastAlign=-Infinity;
let profiles=Object.create(null),calDevice=null;
const keyFor=x=>x?.device&&Number.isFinite(x.rate)?JSON.stringify([x.device,x.rate]):null;
export function bestProfile(all,identity){const key=keyFor(identity);if(!key)return null;return Object.entries(all).filter(([,p])=>keyFor(p)===key&&Number.isFinite(p.ppm)&&Math.abs(p.ppm)<=1000).sort((a,b)=>String(b[1].date).localeCompare(String(a[1].date)))[0]??null;}
// Match actual device plus AudioContext sample rate, not the generic default label.
export function selectDeviceProfile(identity){const match=bestProfile(profiles,identity);cal=[];calDevice=null;if(match){config.applyClock(match[1].ppm);$('calProfiles').value=match[0];$('calStatus').textContent='Matched profile: '+match[0]+' · '+identity.rate+' Hz';}else{config.applyClock(0);$('calStatus').textContent='No exact device/rate profile. Clock correction reset to zero.';}}
// AUDIT: reject malformed persisted profiles instead of throwing on load.
try{const data=JSON.parse(localStorage.getItem('truetuner-calibration')||'{}');for(const [k,v] of Object.entries(data??{})){if(k&&v&&Number.isFinite(v.ppm)&&Math.abs(v.ppm)<=1000&&typeof v.date==='string')profiles[k]=v;}}catch{}
function showProfiles(){ $('calProfiles').replaceChildren(new Option('Choose profile',''));Object.keys(profiles).forEach(k=>$('calProfiles').append(new Option(k,k))); }
export function syncLab(){
 const ts=config.targets(),key=ts.map(x=>x.midi).join(',');
 if(signature!==key){signature=key;rows=ts.map(()=>({open:[],fret:[]}));$('labString').replaceChildren(...ts.map((x,i)=>new Option(note(x.midi)+' · string '+(ts.length-i),i)));renderRows();}
}
function renderRows(){
 const fit=fitSweetener(rows),root=$('fitRows');root.replaceChildren();
 function row(vals){const d=document.createElement('div');d.className='lab-row';vals.forEach(v=>{const s=document.createElement('span');s.textContent=v;d.append(s);});root.append(d);}
 row(['String','Open / 12th','Octave error','Offset fit']);
 rows.forEach((r,i)=>row([note(config.targets()[i].midi),r.open.length+' / '+r.fret.length,fmt(intonation(med(r.open),med(r.fret)))+' ¢',fmt(fit[i])+' ¢']));
}
function capture(which){
 if(config.capo()!==0){$('fitStatus').textContent='Remove the capo and set capo fret to zero.';return;}
 const r=stableReading(recent),i=Number($('labString').value),target=config.targets()[i];
 if(!r||!target||Math.abs(cent(r.hz,frequency(target.midi+(which==='fret'?12:0),config.a())))>100){$('fitStatus').textContent='Hold the selected '+(which==='fret'?'12th-fret':'open')+' note steadily before capture.';return;}
 rows[i][which].push(r.hz);if(rows[i][which].length>12)rows[i][which].shift();recent=[];renderRows();
 const d=intonation(med(rows[i].open),med(rows[i].fret));const spread=x=>x.length>=2?fmt(Math.max(...x.map(v=>cent(v,med(x))))-Math.min(...x.map(v=>cent(v,med(x)))))+' ¢':'need repeats';
 $('fitStatus').textContent=Number.isFinite(d)?(Math.abs(d)<1?'Octave is close to centered.':d>0?'Fretted note sharp: cautiously lengthen the saddle distance.':'Fretted note flat: cautiously shorten the saddle distance.')+' Predicted equal vs fitted octave compromise: '+fmt(Math.abs(d))+' / '+fmt(Math.max(Math.abs(fitSweetener(rows)[i]),Math.abs(d+fitSweetener(rows)[i])))+' ¢ worst case. Repeat range open / fret: '+spread(rows[i].open)+' / '+spread(rows[i].fret)+'.':'Captured; now record the other note.';
}
function fitStatus(){const result=clockFit(cal);$('calStatus').textContent=cal.length+' readings'+(result?' · '+fmt(result.ppm,0)+' ppm · spread '+fmt(result.spread,0)+' ppm'+(result.valid?'':' · inconsistent/out of range'):' · need at least 3');return result;}
function download(name,data,type){const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
export function initLab(c){
 config=c;syncLab();showProfiles();
 $('captureOpen').onclick=()=>capture('open');$('captureFret').onclick=()=>capture('fret');
 $('resetFit').onclick=()=>{rows.forEach(r=>{r.open=[];r.fret=[];});renderRows();$('fitStatus').textContent='Readings cleared.';};
 $('applyFit').onclick=()=>{const fit=fitSweetener(rows);if(fit.every(v=>v===null)){$('fitStatus').textContent='Capture an open and octave note first.';return;}config.applyOffsets(fit);$('fitStatus').textContent='Applied constrained ±5-cent compromise for measured strings only.';};
 $('calCapture').onclick=()=>{const v=Number($('calFreq').value),r=stableReading(rawRecent);if(config.inputMode()!=='mic'||!r||!Number.isFinite(v)||v<50||v>2000||Math.abs(cent(r.hz,v))>20){$('calStatus').textContent='Use a stable independent tone close to the known frequency.';return;}const device=keyFor(config.identity());if(!device){$('calStatus').textContent='Browser did not expose a device identity; use manual correction.';return;}if(calDevice!==device){cal=[];calDevice=device;}cal.push({expected:v,measured:r.hz});if(cal.length>30)cal.shift();rawRecent=[];fitStatus();};
 $('calApply').onclick=()=>{const r=fitStatus();if(r?.valid&&calDevice===keyFor(config.identity())&&new Set(cal.map(x=>x.expected)).size>=2){config.applyClock(r.ppm);$('calStatus').textContent+=' · Applied';}else $('calStatus').textContent+=' · Need consistent readings at two or more frequencies.';};
 $('calReset').onclick=()=>{cal=[];calDevice=null;fitStatus();};$('calSave').onclick=()=>{const k=$('calName').value.trim();if(!k)return;const identity=config.identity();if(!keyFor(identity)){$('calStatus').textContent='Start the microphone before saving a device/rate profile.';return;}profiles[k]={ppm:config.clock(),date:new Date().toISOString(),samples:cal.length,...identity};try{localStorage.setItem('truetuner-calibration',JSON.stringify(profiles));showProfiles();$('calProfiles').value=k;}catch{$('calStatus').textContent='Unable to save profile.';}};
 $('calLoad').onclick=()=>{const p=profiles[$('calProfiles').value];if(p&&Number.isFinite(p.ppm)){if(!keyFor(config.identity())||keyFor(p)!==keyFor(config.identity())){$('calStatus').textContent='Start the matching device and sample rate; older profiles need recalibration.';return;}config.applyClock(p.ppm);$('calStatus').textContent='Loaded '+p.date.slice(0,10)+' · '+p.ppm+' ppm';}};
 $('clearMelody').onclick=()=>{live=[];showAlignment(null);};$('matchMelody').onclick=()=>showAlignment(alignPitch(live,reference));
 $('exportJSON').onclick=()=>download('truetuner-session.json',JSON.stringify({version:'1.2.5',measurements:report,intonation:rows,calibration:cal},null,2),'application/json');
 $('exportCSV').onclick=()=>{const keys=['t','source','view','hz','confidence','rms','peak','centroid','momentary','short','integrated','truePeak','correlation','dspMs'];download('truetuner-session.csv',[keys.join(','),...report.map(r=>keys.map(k=>Number.isFinite(r[k])||['source','view'].includes(k)?r[k]:'').join(','))].join('\n'),'text/csv');};
 $('clearReport').onclick=()=>{report=[];$('reportStatus').textContent='0 measurements';};
 $('resetLoudness').onclick=()=>{config.resetMeter();clearMeter();};
}
function showAlignment(r){const heat=$('melodyHeat');heat.replaceChildren();if(r){const subset=Array.from({length:Math.min(96,r.errors.length)},(_,i)=>r.errors[Math.floor(i*r.errors.length/Math.min(96,r.errors.length))]);for(const e of subset){const bar=document.createElement('i');bar.style.background=Math.abs(e)<=10?'#74e4b4':e>0?'hsl(32,80%,'+Math.max(27,70-Math.abs(e)/5)+'%)':'hsl(205,85%,'+Math.max(25,70-Math.abs(e)/5)+'%)';bar.title=fmt(e)+' cents';heat.append(bar);}heat.setAttribute('aria-label','Pitch deviation heatmap; green near pitch, orange sharp, blue flat');}$('matchPitch').textContent=r?fmt(r.pitch)+' ¢':'—';$('matchTiming').textContent=r?fmt(r.timing*1000,0)+' ms':'—';$('matchStatus').textContent=r?'Phrase-relative alignment · '+r.points+' matched points. Live '+fmt(r.liveDuration)+' s / reference '+fmt(r.referenceDuration)+' s.':'Need a voiced reference and a voiced take of the same phrase.';}
export function clearTake(){live=[];showAlignment(null);}
export function setReferencePitch(p){reference=p;showAlignment(null);}
function clearMeter(){for(const k of ['loudM','loudS','loudI','truePeak','stereoLR','stereoCorr','stereoMS','dspTime'])$(k).textContent='—';$('meterCoverage').textContent='No active input';$('masterAdvice').textContent='Estimates, not certified broadcast meters. Stereo is shown when two channels are captured.';}
export function resetLab(preserveTake=false){recent=[];rawRecent=[];if(!preserveTake)live=[];lastT=lastReport=lastAlign=-Infinity;clearMeter();if(!preserveTake)showAlignment(null);$('stiffness').textContent=$('stability').textContent='—';}
export function acceptLab(raw,corrected,spec,t,metrics,view,sourceMode){
 if(t<lastT){recent=[];rawRecent=[];live=[];lastReport=lastAlign=-Infinity;}lastT=t;
 if(raw){rawRecent.push({...raw,t});recent.push({...corrected,t});rawRecent=rawRecent.filter(x=>x.t>=t-.65);recent=recent.filter(x=>x.t>=t-.65);}else{recent=[];rawRecent=[];}
 const stable=stableReading(recent);$('stability').textContent=stable?fmt(stable.spread,2)+' ¢':'—';
 if(stable&&view==='guitar')$('stability').textContent=fmt(stable.spread,2)+' ¢ (frame MAD)';
 const p=raw&&view==='guitar'?partials(spec,raw.hz):null;$('stiffness').textContent=p?p.b.toExponential(2):'—';
 if(view==='vocal')live=live.filter(x=>x.t>=t-30);
 if(view==='vocal'&&corrected&&t-lastAlign>=.10){live.push({t,hz:corrected.hz});lastAlign=t;live=live.filter(x=>x.t>=t-30).slice(-240);}
 const l=metrics?.loud,s=metrics?.stereo;
 $('meterCoverage').textContent=l?fmt(l.seconds)+' s measured · '+(metrics.continuous?'continuous capture':'frame-based capture')+(metrics.backend?' · '+metrics.backend+' pitch kernel':''):'No active input';
 for(const [id,v] of [['loudM',l?.momentary],['loudS',l?.short],['loudI',l?.integrated],['truePeak',l?.peak],['stereoCorr',s?.correlation],['dspTime',metrics?.ms]])$(id).textContent=fmt(v,id==='stereoCorr'?2:1);
 $('stereoLR').textContent=s?fmt(s.left)+' / '+fmt(s.right):'Mono / unknown';$('stereoMS').textContent=s?fmt(s.mid)+' / '+fmt(s.side):'—';
 $('masterAdvice').textContent=l?.peak>-.9?'Peak headroom is low; check limiting and clipping.':s?.correlation<-.2?'Negative stereo correlation: audition the mix in mono.':'Estimates, not certified broadcast meters. Compare similar material at matched loudness.';
 if(t-lastReport>=.12){lastReport=t;report.push({t,source:sourceMode,view,hz:corrected?.hz,confidence:raw?.confidence,rms:spec?.rmsDb,peak:spec?.peakDb,centroid:spec?.centroid,momentary:l?.momentary,short:l?.short,integrated:l?.integrated,truePeak:l?.peak,correlation:s?.correlation,dspMs:metrics?.ms});if(report.length>10000)report.shift();$('reportStatus').textContent=report.length+' measurements (rolling maximum 10,000)';}
}
