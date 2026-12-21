import {lagKernel} from './kernel.js';
// Fundamental estimation: YIN-style cumulative normalized difference,
// followed by multi-harmonic phase advance between overlapping Hann windows.
export const cents = (f, target) => 1200 * Math.log2(f / target);
export const frequency = (midi, a = 440, offset = 0) => a * 2 ** ((midi - 69 + offset / 100) / 12);
export const note = midi => !Number.isFinite(midi) ? "—" : ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((midi % 12)+12)%12] + (Math.floor(midi/12)-1);
export const median = a => { const s = [...a].sort((x,y)=>x-y); const i = s.length >> 1; return s.length ? (s[i]+s[(s.length-1)>>1])/2 : NaN; };
export const tunings = {
  standard:[40,45,50,55,59,64], dropD:[38,45,50,55,59,64], dadgad:[38,45,50,55,57,62],
  openG:[38,43,50,55,59,62], openD:[38,45,50,54,57,62], halfDown:[39,44,49,54,58,63],
  fullDown:[38,43,48,53,57,62], bass:[28,33,38,43], seven:[35,40,45,50,55,59,64]
};
export const sweeteners = { equal:[0,0,0,0,0,0], balanced:[0,-1,0,-2,-2,0], acoustic:[-2,-1,0,-2,-3,-1], electric:[-1,0,0,-1,-3,0] };
export function targets(tuning, a, offsets, capo=0) {
  // AUDIT: normalize caller inputs so invalid saved settings cannot poison targets.
  const notes=Object.hasOwn(tunings,tuning)?tunings[tuning]:tunings.standard;
  const ref=Number.isFinite(a)&&a>0?a:440, fret=Number.isFinite(capo)?Math.max(0,Math.min(12,Math.round(capo))):0;
  return notes.map((midi,i)=>{const value=offsets?.[i],offset=Number.isFinite(value)?Math.max(-50,Math.min(50,value)):0;return {midi:midi+fret,offset,hz:frequency(midi+fret,ref,offset)};});
}
// Reuse scratch memory synchronously; returned estimates contain no buffers.
const scratch=new Map(),windows=new Map();
function work(n){if(!scratch.has(n)){if(scratch.size>=12)scratch.delete(scratch.keys().next().value);scratch.set(n,{data:new Float64Array(n),diff:new Float64Array(n+2)});}return scratch.get(n);}
function hann(n){if(!windows.has(n)){if(windows.size>=12)windows.delete(windows.keys().next().value);windows.set(n,Float64Array.from({length:n},(_,j)=>.5-.5*Math.cos(2*Math.PI*j/(n-1))));}return windows.get(n);}
export function estimate(input, sr, minHz=35,maxHz=1300,useWasm=true) {
  const n=input?.length??0;
  if(n<1024 || !Number.isFinite(sr) || sr<8000 || !Number.isFinite(minHz) || !Number.isFinite(maxHz) || minHz<=0 || maxHz<=minHz || minHz>=sr/2) return null;
  maxHz=Math.min(maxHz,sr*.42);
  let mean=0, rms=0, peak=0;
  for(const x of input){if(!Number.isFinite(x))return null; mean+=x; peak=Math.max(peak,Math.abs(x));}
  mean/=n;
  for(const x of input)rms+=(x-mean)**2;
  rms=Math.sqrt(rms/n); if(rms<0.0006)return null;
  // Box averaging reduces high-frequency aliasing before the coarse period search.
  const step=Math.max(1,Math.floor(sr/12000)), rate=sr/step, len=Math.floor(n/step);
  const {data,diff:d}=work(len);
  for(let i=0;i<len;i++){let s=0;for(let j=0;j<step;j++)s+=input[i*step+j]-mean;data[i]=s/step;}
  const lo=Math.max(2,Math.floor(rate/maxHz)), hi=Math.min(Math.ceil(rate/minHz)+1,Math.floor(len/2)-1);
  if(hi<=lo)return null;
  const span=len-hi-1,kernel=lagKernel(data,useWasm);
  // The normalized difference at zero lag is defined as 1, not the array default 0.
  d[0]=1;
  let sum=0;
  for(let lag=1;lag<=hi+1;lag++){
    const e=kernel.sum(lag,span);
    sum+=e;d[lag]=sum>0?e*lag/sum:1;
  }
  let p=-1,best=lo;
  for(let i=lo;i<=hi;i++){
    if(d[i]<d[best])best=i;
    if(d[i]<0.13 && d[i]<=d[i-1] && d[i]<=d[i+1]){p=i;break;}
  }
  if(p<0)p=best;
  // AUDIT: a dominant second/third harmonic can make the first dip look
  // periodic at an octave too high. Prefer an integer-multiple lag only
  // when its normalized mismatch is substantially and unambiguously lower.
  const first=p;
  if(d[first]>.014){
    for(const multiplier of [2,3]){
      const center=first*multiplier,lo2=Math.max(lo,center-3),hi2=Math.min(hi-1,center+3);
      let q=lo2;
      for(let k=lo2;k<=hi2;k++)if(d[k]<d[q])q=k;
      if(q>=lo2&&q<=hi2&&d[q]<d[q-1]&&d[q]<=d[q+1]&&d[q]<d[first]*.45&&d[first]-d[q]>.014){p=q;break;}
    }
  }
  const confidence=1-d[p]; if(confidence<0.79 || p===hi)return null;
  const den=d[p-1]-2*d[p]+d[p+1];
  const shift=Math.abs(den)>1e-12?Math.max(-.5,Math.min(.5,.5*(d[p-1]-d[p+1])/den)):0;
  const coarse=rate/(p+shift);
  if(coarse<minHz*.98||coarse>maxHz*1.02)return null;
  // Phase advance at each harmonic: residual phase / elapsed time estimates
  // the small frequency error independently of FFT-bin spacing.
  const w=Math.floor(n*.58), hop=n-w, advance=hop/sr, candidates=[];
  // AUDIT: share one Hann window across partials; eliminates repeated trig calls.
  const window=hann(w);
  let maxMag=0;
  for(let h=1;h<=6 && coarse*h<sr*.42;h++){
    const omega=2*Math.PI*coarse*h/sr;
    let re1=0,im1=0,re2=0,im2=0;
    // Oscillator recurrence avoids costly inner-loop trigonometric calls.
    const c=Math.cos(omega),s=Math.sin(omega);
    let cr=1,si=0;
    for(let j=0;j<w;j++){
      const win=window[j];
      const x=(input[j]-mean)*win,y=(input[j+hop]-mean)*win;
      re1+=x*cr;im1-=x*si;re2+=y*cr;im2-=y*si;
      const next=cr*c-si*s;si=si*c+cr*s;cr=next;
    }
    const mag=Math.min(Math.hypot(re1,im1),Math.hypot(re2,im2))/w;
    maxMag=Math.max(maxMag,mag);
    let residual=Math.atan2(im2,re2)-Math.atan2(im1,re1)-omega*hop;
    residual=Math.atan2(Math.sin(residual),Math.cos(residual));
    const f=coarse+residual/(2*Math.PI*advance*h);
    if(Math.abs(cents(f,coarse))<18)candidates.push({f,mag,h});
  }
  const usable=candidates.filter(x=>x.mag>maxMag*.12&&x.mag>rms*.018);
  // Prefer the actual fundamental over stiff-string partials; otherwise use a
  // robust median of consistent partial estimates, never just the loudest bin.
  const fundamental=usable.find(x=>x.h===1);
  const refined=fundamental?.f ?? median(usable.map(x=>x.f));
  // AUDIT: with fewer than four fundamental cycles per Hann window,
  // cross-harmonic leakage biases phase. Trust the periodic lag instead
  // when the coarse period is already strongly supported.
  const useRefined=Number.isFinite(refined)&&Math.abs(cents(refined,coarse))<18&&!(w*coarse/sr<4&&confidence>.96);
  const hz=useRefined?refined:coarse;
  if(!Number.isFinite(hz)||hz<minHz*.98||hz>maxHz*1.02)return null;
  return {hz,coarse,confidence,rms,peak,refined:useRefined,backend:kernel.backend};
}
// AUDIT: a long guitar window blurs fast vocal modulation. Use a recent,
 // shorter window when sufficient periods exist, and fall back to long analysis.
// Try a recent fixed-size vocal window first. Low notes and ambiguous
// frames retain the full window; avoid the previous mandatory double search.
export function estimateForMode(input,sr,mode='guitar',previousHz=null){
 if(!input?.length||!Number.isFinite(sr)||sr<8000)return null;
 if(!input.subarray)return mode==='vocal'?estimate(input,sr,60,1400):estimate(input,sr);
 if(mode!=='vocal'){
  // High notes need fewer cycles, but verify confidence and same octave.
  if(mode==='guitar'&&previousHz>250){
   const size=Math.min(input.length,Math.max(2048,Math.ceil(sr*.095)));
   const r=estimate(input.subarray(input.length-size),sr);
   if(r&&r.confidence>.94&&r.hz>250&&Math.abs(cents(r.hz,previousHz))<150)return r;
  }
  return estimate(input,sr);
 }
 const base=previousHz>0?previousHz:120;
 const length=Math.min(input.length,Math.max(1024,Math.ceil(sr*Math.max(.045,4/base))));
 const short=estimate(input.subarray(input.length-length),sr,60,1400);
 if(short&&short.confidence>=.90&&short.hz*length/sr>=4)return short;
 const long=estimate(input,sr,60,1400);
 return long??short;
}
export class PluckTracker {
  reset(){this.last=0;this.lastTime=null;this.start=null;this.attack=[];this.sustain=[];this.lastMidi=null;}
  constructor(){this.reset();}
  update(r,t,midi,error){
    if(!r||!Number.isFinite(t)||!Number.isFinite(error)){this.reset();return {stage:'Waiting',attack:NaN,sustain:NaN};}
    if(this.start===null||(this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.5))||midi!==this.lastMidi||(r.rms>this.last*1.65 && r.rms>0.004)){
      this.start=t;this.attack=[];this.sustain=[];
    }
    this.last=r.rms;this.lastMidi=midi;this.lastTime=t;
    const age=t-this.start;
    if(age<.2)this.attack.push(error);
    else if(age>=.32){this.sustain.push(error);if(this.sustain.length>15)this.sustain.shift();}
    return {stage:age<.2?'Attack':age<.32?'Settling':'Sustain',attack:median(this.attack),sustain:median(this.sustain)};
  }
}
