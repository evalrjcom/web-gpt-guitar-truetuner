import test from 'node:test';
import assert from 'node:assert/strict';
import {lagKernel,jsLagSum} from '../src/kernel.js';
import {estimate,estimateForMode,cents} from '../src/dsp.js';
import {Loudness} from '../src/advanced.js';
import {spectrum} from '../src/spectrum.js';
import {Analysis} from '../src/analysis.js';
import {bestProfile} from '../src/lab.js';
import {analyzeReference} from '../src/reference-analysis.js';
const sr=48000, tone=(f,n=8192,amp=.2)=>Float32Array.from({length:n},(_,i)=>amp*Math.sin(2*Math.PI*f*i/sr));

test('WASM lag search matches JS and fallback; pitch parity on low and high notes',()=>{
 const data=Float64Array.from(tone(440));const k=lagKernel(data);
 assert.equal(k.backend,'WASM');for(const lag of [1,12,50,500])assert.equal(k.sum(lag,1000),jsLagSum(data,lag,1000));
 assert.equal(lagKernel(data,false).backend,'JS');
 for(const f of [41.2,82.4,110,440,880]){const a=estimate(tone(f,16384),sr),b=estimate(tone(f,16384),sr,35,1300,false);assert.ok(a&&b);assert.ok(Math.abs(cents(a.hz,b.hz))<1e-8);assert.equal(a.backend,'WASM');assert.equal(b.backend,'JS');}
});
test('Adaptive window follows high guitar and low vocal notes, accepts plain arrays',()=>{
 for(const [f,mode,hint] of [[330,'guitar',329],[82.4,'vocal',440],[440,'vocal',440]]){const r=estimateForMode(tone(f,16384),sr,mode,hint);assert.ok(r);assert.ok(Math.abs(cents(r.hz,f))<1);}
 assert.ok(estimateForMode(Array.from(tone(440)),sr,'guitar'));
});
test('FFT scratch reuse never mutates previous output',()=>{
 const a=spectrum(tone(1000),sr),saved=Array.from(a.bandPowers);spectrum(tone(4000),sr);assert.deepEqual(Array.from(a.bandPowers),saved);
});
test('Loudness quantum chunks exactly equal one-shot processing, including peak boundary',()=>{
 const x=tone(1000,Math.floor(sr*3.2)),y=tone(220,x.length,.13),a=new Loudness(),b=new Loudness();
 a.push([x,y],sr);for(let i=0;i<x.length;i+=128)b.push([x.subarray(i,i+128),y.subarray(i,i+128)],sr);
 assert.deepEqual(a.snapshot(),b.snapshot());assert.equal(b.snapshot().samples,x.length);assert.equal(b.snapshot().seconds,3.2);b.reset();assert.equal(b.snapshot().samples,0);
});
test('Mock capture processes every quantum even when no analysis frame is consumed',async()=>{
 let Capture;globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage:()=>{}};}};globalThis.sampleRate=sr;globalThis.currentTime=0;globalThis.registerProcessor=(_,c)=>Capture=c;
 try{await import('../src/processor.js');const c=new Capture(),q=tone(1000,128);for(let i=0;i<400;i++){globalThis.currentTime=i*128/sr;c.process([[q,q]]);}assert.equal(c.meter.snapshot().samples,51200);c.port.onmessage({data:{meterReset:true,meterEpoch:7}});assert.equal(c.meter.snapshot().samples,0);c.process([[q,q]]);assert.equal(c.meter.snapshot().samples,128);assert.equal(c.meterEpoch,7);}
 finally{for(const k of ['AudioWorkletProcessor','sampleRate','currentTime','registerProcessor'])delete globalThis[k];}
});
test('Independent stereo spectra and band energy survive phase cancellation',()=>{
 const left=tone(440),right=left.map(x=>-x),frame=new Float32Array(left.length),a=new Analysis();
 const r=a.analyze({frame,left,right,sr,t:1,mode:'engineering',epoch:1,stereoSpectrum:true,harmonics:false,loud:{samples:999}});
 assert.ok(r.spectral.bandPowers.some(x=>x>0));assert.equal(r.spectral.bandBasis,'stereo energy');assert.deepEqual(r.metrics.channels.left,r.metrics.channels.right);assert.equal(r.metrics.loud.samples,999);assert.equal(r.metrics.continuous,true);
});
test('Calibration selects latest exact device/rate profile only',()=>{
 const p={old:{device:'a',rate:48000,date:'2025-01-01',ppm:20},new:{device:'a',rate:48000,date:'2026-01-01',ppm:30},wrong:{device:'a',rate:44100,date:'2026-12-01',ppm:40},legacy:{device:'a',ppm:50}};
 assert.equal(bestProfile(p,{device:'a',rate:48000})[0],'new');assert.equal(bestProfile(p,{device:'b',rate:48000}),null);assert.equal(bestProfile(p,{device:'a',rate:96000}),null);
});
test('Reference analysis retains antiphase stereo energy without inventing mono pitch',async()=>{
 const left=tone(440,sr),right=left.map(x=>-x);const r=await analyzeReference({channels:[left,right],sr,duration:1});
 assert.equal(r.channels,2);assert.ok(r.rms>-20);assert.equal(r.notes.length,0);assert.ok(r.bands.some(x=>x>0));
});
