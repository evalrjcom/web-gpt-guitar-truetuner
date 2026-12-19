import test from 'node:test';
import assert from 'node:assert/strict';
import {estimate,cents,frequency,targets,PluckTracker} from '../src/dsp.js';
function tone(f,sr,amp=.3,partials=[1,.4,.3],decay=0){
 return Float32Array.from({length:8192},(_,i)=>amp*Math.exp(-decay*i/sr)*partials.reduce((s,a,k)=>s+a*Math.sin(2*Math.PI*f*(k+1)*i/sr+.23*k),0));
}
test('phase-refined synthetic pitch across strings and sample rates',()=>{
 let worst=0;
 for(const sr of [44100,48000,96000])for(const midi of [28,35,40,45,50,55,59,64,76])for(const offset of [-3.1,-.1,0,.1,2.7]){
  const f=frequency(midi,440,offset),r=estimate(tone(f,sr),sr);
  assert.ok(r,`missing ${f} at ${sr}`);
  const err=Math.abs(cents(r.hz,f));worst=Math.max(worst,err);assert.ok(err<.6,`${f} ${sr}: ${err}`);
 }
 console.log('Worst ideal-signal error',worst.toFixed(4),'cents');
});
test('silence and nonperiodic noise rejected',()=>{
 assert.equal(estimate(new Float32Array(8192),48000),null);
 let seed=5;const noise=Float32Array.from({length:8192},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32-.5;});
 assert.equal(estimate(noise,48000),null);
});
test('sweetening and capo applied per string',()=>{
 const t=targets('standard',442,[0,-1,0,-2,-3,0],2);
 assert.equal(t[0].midi,42);assert.ok(Math.abs(cents(t[4].hz,frequency(61,442))+3)<1e-8);
});
test('attack vs sustain and retrigger',()=>{
 const p=new PluckTracker(),r={rms:.1};
 assert.equal(p.update(r,1,40,4).stage,'Attack');
 const s=p.update({rms:.06},1.5,40,0.3);
 assert.equal(s.stage,'Sustain');assert.equal(s.attack,4);assert.equal(s.sustain,.3);
 assert.equal(p.update(r,1.6,40,2).stage,'Attack');
});
