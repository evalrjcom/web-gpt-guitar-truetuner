import test from 'node:test';import assert from 'node:assert/strict';
import {stableReading,clockFit,intonation,fitSweetener,alignPitch,stereoMetrics,peakEstimate,Loudness,partials} from '../src/advanced.js';
import {readWavPrefix} from '../src/reference.js';
import {spectrum} from '../src/spectrum.js';
test('clock calibration rejects inconsistent estimates; stable readings require confidence and duration',()=>{
 const p=Array.from({length:8},(_,i)=>({hz:440,confidence:.99,t:i*.05}));
 assert.equal(stableReading(p).hz,440);assert.equal(stableReading(p.slice(0,3)),null);
 const a=[220,440,880].map(expected=>({expected,measured:expected/1.0001}));
 assert.ok(Math.abs(clockFit(a).ppm-100)<.001);assert.equal(clockFit(a).valid,true);assert.equal(clockFit(a.slice(0,2)),null);
});
test('intonation and constrained sweetener fit',()=>{
 const open=110,fret=220*2**(12/1200);assert.ok(Math.abs(intonation(open,fret)-12)<1e-8);
 assert.deepEqual(fitSweetener([{open:[open],fret:[fret]},{open:[],fret:[]}]),[-5,null]);
});
test('DTW pitch and timing independent, silence and short sequences rejected',()=>{
 const p=Array.from({length:12},(_,i)=>({t:i*.1,hz:220*2**(i/12)}));
 const r=alignPitch(p.map(x=>({t:x.t*1.2,hz:x.hz*2**(10/1200)})),p);
 assert.ok(Math.abs(r.pitch-10)<1e-6);assert.ok(r.timing>.05);assert.equal(alignPitch([],p),null);
});
test('stereo correlation, mid-side and peak interpolation',()=>{
 const l=Float32Array.from({length:1000},(_,i)=>.5*Math.sin(i*.2)),r=l.map(x=>-x);
 assert.ok(stereoMetrics(l,l).correlation>.999);assert.ok(stereoMetrics(l,r).correlation<-.999);assert.ok(stereoMetrics(l,r).mid<-140);assert.equal(stereoMetrics(l,null),null);
 assert.ok(Math.abs(peakEstimate(l)+6.02)<.1);
});
test('K-weighted gated loudness tracks signal level, reset and 3-second short-term',()=>{
 const run=amp=>{const e=new Loudness(),sr=48000,n=4800;let r;for(let i=0;i<35;i++){const x=Float32Array.from({length:n},(_,j)=>amp*Math.sin(2*Math.PI*1000*(i*n+j)/sr));r=e.update([x],sr,(i+1)*.1);}return r;};
 const a=run(.1),b=run(.2);assert.ok(Number.isFinite(a.short));assert.ok(Math.abs(b.integrated-a.integrated-6.0206)<.02);assert.ok(a.peak<-19.9);assert.ok(Math.abs(a.integrated+23)<2);
});
test('limited WAV prefix reads PCM only and clamps malformed samples',async()=>{
 const sr=8000,n=sr*2,b=new ArrayBuffer(44+n*2),v=new DataView(b);const put=(p,s)=>[...s].forEach((x,i)=>v.setUint8(p+i,x.charCodeAt(0)));
 put(0,'RIFF');v.setUint32(4,b.byteLength-8,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,n*2,true);v.setInt16(44,16384,true);
 const a=await readWavPrefix(new Blob([b]),.25);assert.equal(a.length,2000);assert.equal(a.duration,2);assert.equal(a.getChannelData(0)[0],.5);
 assert.equal(await readWavPrefix(new Blob(['not wav'])),null);
});
test('harmonic stiffness rejects missing data and estimates multiple partials',()=>{
 const f=220,sr=48000,n=32768,B=.0002,x=Float32Array.from({length:n},(_,i)=>[1,2,3,4,5].reduce((sum,k)=>sum+.15/k*Math.sin(2*Math.PI*k*f*Math.sqrt((1+B*k*k)/(1+B))*i/sr),0));
 const r=partials(spectrum(x,sr),f);assert.ok(r.count>=2);assert.ok(Math.abs(r.b-B)<.0002);assert.equal(partials(null,f),null);
});

test('AUDIT: unstable notes, invalid timing, calibration outliers and invalid fit are rejected',()=>{
 const p=Array.from({length:8},(_,i)=>({hz:i===7?880:440,confidence:.99,t:i*.05}));
 assert.equal(stableReading(p),null);assert.equal(stableReading(p.map(x=>({...x,hz:440,t:0}))),null);
 assert.equal(clockFit([{expected:220,measured:220},{expected:440,measured:440},{expected:880,measured:879}]).valid,false);
 assert.deepEqual(fitSweetener([{open:[0],fret:[220]}]),[null]);
 const invalid=p.map(x=>({hz:x.hz,t:0}));assert.equal(alignPitch(invalid,invalid),null);
});
test('AUDIT: non-finite samples do not poison meters; stereo clipping survives cancellation',async()=>{
 const {Analysis}=await import('../src/analysis.js');
 const n=8192,left=Float32Array.from({length:n},(_,i)=>Math.sin(i*.15)),right=left.map(x=>-x),frame=new Float32Array(n);
 const result=new Analysis().analyze({frame,left,right,sr:48000,t:1,mode:'engineering',epoch:0,harmonics:false});
 assert.ok(result.spectral.clips>0);assert.ok(result.spectral.peakDb>-.01);assert.ok(result.spectral.rmsDb>-4);assert.ok(result.metrics.stereo.correlation<-.999);
 assert.equal(result.result,null);assert.ok(Number.isFinite(peakEstimate([0,NaN,.5,0])));
 const l=new Loudness();assert.equal(l.update([new Float32Array(10),new Float32Array(9)],48000,1),null);
 assert.equal(l.update([new Float32Array(10)],Infinity,1),null);
});
test('AUDIT: seekable WAV frames preserve native sample rate, stereo and float overs',async()=>{
 const {openWav,wavFrame}=await import('../src/reference.js'),sr=8000,n=8000,b=new ArrayBuffer(44+n*8),v=new DataView(b);
 const tag=(p,s)=>[...s].forEach((x,i)=>v.setUint8(p+i,x.charCodeAt(0)));
 tag(0,'RIFF');v.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,3,true);v.setUint16(22,2,true);v.setUint32(24,sr,true);v.setUint32(28,sr*8,true);v.setUint16(32,8,true);v.setUint16(34,32,true);tag(36,'data');v.setUint32(40,n*8,true);
 for(let i=0;i<n;i++){v.setFloat32(44+i*8,1.2,true);v.setFloat32(48+i*8,-.6,true);}
 const wav=await openWav(new Blob([b]));assert.equal(wav.length,n);const f=await wavFrame(wav,.5,8192);assert.equal(f.sr,sr);assert.equal(f.t,.5);assert.equal(f.frame[0],0);assert.ok(Math.abs(f.left.at(-1)-1.2)<1e-6);assert.ok(Math.abs(f.right.at(-1)+.6)<1e-6);
 await assert.rejects(openWav(new Blob([b.slice(0,-1)])),/Truncated/);await assert.rejects(wav.read(-1,10),RangeError);await assert.rejects(readWavPrefix(new Blob([b]),Infinity),RangeError);
});
