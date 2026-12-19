import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrum,logProfile,normalizedBands,nearestScaleMidi,vibrato} from '../src/spectrum.js';
const n=8192,sr=48000;
function sine(f,amp){return Float32Array.from({length:n},(_,i)=>amp*Math.sin(2*Math.PI*f*i/sr));}
test('FFT bin amplitude, RMS, peak, centroid and crest factor',()=>{
 const f=sr/n*128,s=spectrum(sine(f,.5),sr);
 assert.ok(Math.abs(s.magnitude[128]+6.0206)<.002);
 assert.ok(Math.abs(s.peakDb+6.0206)<.002);
 assert.ok(Math.abs(s.rmsDb+9.0309)<.002);
 assert.ok(Math.abs(s.crest-3.0103)<.002);
 assert.ok(Math.abs(s.peakHz-f)<.01);
 assert.ok(Math.abs(s.centroid-f)<.1);
 assert.ok(Math.abs(normalizedBands(s.bandPowers)[3]-100)<.001);
 assert.equal(logProfile(s).length,160);
});
test('silence, clipping and non-pitched signals have valid meters',()=>{
 const silence=spectrum(new Float32Array(n),sr);
 assert.equal(silence.peakHz,null);assert.equal(silence.centroid,null);assert.equal(silence.crest,null);
 const clip=spectrum(new Float32Array(n).fill(1),sr);assert.equal(clip.clips,n);
 assert.equal(clip.peakDb,0);
});
test('vocal scale targeting and 5 Hz vibrato',()=>{
 assert.equal(nearestScaleMidi(440,440,0,'major'),69);
 assert.equal(nearestScaleMidi(277.18,440,0,'major'),60);
 const pts=Array.from({length:85},(_,i)=>({t:i*.025,hz:440*2**(30*Math.sin(2*Math.PI*5*i*.025)/1200)}));
 const v=vibrato(pts);assert.ok(v);assert.ok(Math.abs(v.rate-5)<.15);assert.ok(Math.abs(v.depth-30)<5);
 assert.equal(vibrato(pts.map(p=>({...p,hz:440}))),null);
});
