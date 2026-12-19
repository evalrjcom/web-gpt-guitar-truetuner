import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {FrameGate} from '../src/lifecycle.js';
import {frameSizeForRate} from '../src/capture.js';
import {estimate,estimateForMode,cents,targets,PluckTracker} from '../src/dsp.js';
import {spectrum,logProfile,normalizedBands,nearestScaleMidi,vibrato} from '../src/spectrum.js';
const synthetic=(f,sr,n=frameSizeForRate(sr),amps=[.2,.2,.08])=>Float32Array.from({length:n},(_,i)=>amps.reduce((sum,a,k)=>sum+a*Math.sin(2*Math.PI*(k+1)*f*i/sr),0));
test('generation gate rejects cancelled and duplicate responses, allows recovery',()=>{
 const g=new FrameGate(),s1=g.restart(),first=g.begin(s1,0);
 assert.equal(g.begin(s1,1),null);assert.equal(g.expired(1300),true);
 const s2=g.restart();assert.equal(g.finish(first),false);assert.equal(g.begin(s1,2),null);
 const valid=g.begin(s2,4);g.invalidate();const next=g.begin(s2,5);
 assert.equal(g.finish(valid),false);assert.equal(g.finish(next),true);assert.equal(g.finish(next),false);
});
test('high rate capture retains low fundamental periods at 44.1–192 kHz',()=>{
 for(const sr of [44100,48000,88200,96000,176400,192000])for(const f of [35,41.2,82.4]){
  const r=estimate(synthetic(f,sr),sr);assert.ok(r,`${f} at ${sr}`);
  assert.ok(Math.abs(cents(r.hz,f))<.6,`${f} at ${sr}: ${cents(r.hz,f)}`);
 }
});
test('dominant harmonic correction does not invent a missing fundamental in a pure sine',()=>{
 for(const a of [.08,.04]){
  const r=estimate(synthetic(110,48000,8192,[a,.5,.03]),48000);
  assert.ok(r&&Math.abs(cents(r.hz,110))<.5);
 }
 const pure=estimate(synthetic(220,48000,8192,[.5]),48000);
 assert.ok(pure&&Math.abs(cents(pure.hz,220))<.5);
});
test('short vocal window tracks synthetic vibrato more accurately than guitar window',()=>{
 const sr=48000,n=8192,f=440,rate=5,delta=f*(2**(28/1200)-1),short=[],long=[];
 for(let i=0;i<70;i++){
  const t=i*.04,frame=Float32Array.from({length:n},(_,j)=>{const v=t-(n-j)/sr,p=2*Math.PI*f*v-delta/rate*Math.cos(2*Math.PI*rate*v);return .23*(Math.sin(p)+.44*Math.sin(2*p)+.19*Math.sin(3*p));});
  const a=estimateForMode(frame,sr,'vocal'),b=estimate(frame,sr);if(a)short.push({t,hz:a.hz});if(b)long.push({t,hz:b.hz});
 }
 const v=vibrato(short),old=vibrato(long);assert.ok(v&&old);assert.ok(Math.abs(v.rate-5)<.2);
 assert.ok(Math.abs(v.depth-28)<Math.abs(old.depth-28));assert.ok(v.depth>20);
});
test('invalid input, unknown presets, silence reset and backwards timestamps',()=>{
 assert.equal(estimate(null,48000),null);assert.equal(estimate(new Float32Array(8192),NaN),null);
 assert.equal(estimate(synthetic(110,48000),48000,0,1000),null);
 const t=targets('unknown',NaN,[Infinity],NaN);assert.equal(t.length,6);assert.equal(t[0].offset,0);
 const p=new PluckTracker(),r={rms:.1};p.update(r,1,40,4);p.update(r,1.5,40,2);
 assert.ok(Number.isNaN(p.update(null,2,40,0).attack));assert.equal(p.update(r,3,40,2).stage,'Attack');
 assert.equal(p.update(r,2,40,5).stage,'Attack');
 assert.equal(nearestScaleMidi(0),null);
});
test('spectral bounds, no fake waveform values for short input, normalization handles invalid values',()=>{
 const s=spectrum(Float32Array.of(.2,-.1),8000);assert.equal(s.waveform.length,4);assert.ok(s.waveform.every(v=>Number.isFinite(v)));
 const low=spectrum(synthetic(1000,16000,8192,[.3]),16000);
 const p=logProfile(low);assert.equal(p.at(-1),-160);assert.ok(p.every(Number.isFinite));
 assert.deepEqual(normalizedBands([0,NaN,-1,2]),[0,0,0,100]);
 assert.throws(()=>logProfile(low,0));
 assert.throws(()=>spectrum(new Float32Array(1234),48000));
});
test('vibrato rejects discontinuous, duplicate, invalid and sparse capture timestamps',()=>{
 const pts=Array.from({length:80},(_,i)=>({t:i*.025,hz:440*2**(25*Math.sin(2*Math.PI*5*i*.025)/1200)}));
 assert.equal(vibrato(pts.map(p=>({...p,t:0}))),null);
 assert.equal(vibrato(pts.map((p,i)=>({...p,hz:i===79?0:p.hz}))),null);
 assert.equal(vibrato(pts.map((p,i)=>({...p,t:i*.12}))),null);
});
test('all browser modules parse, imports exist, and static DOM IDs are unique and resolved',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const file of readdirSync(new URL('../src/',import.meta.url)).filter(f=>f.endsWith('.js'))){
  const path=new URL('../src/'+file,import.meta.url),source=readFileSync(path,'utf8');
  const syntax=spawnSync(process.execPath,['--check',path.pathname],{encoding:'utf8'});assert.equal(syntax.status,0,syntax.stderr);
  for(const match of source.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(match[1]),`${file} missing ID ${match[1]}`);
  for(const match of source.matchAll(/from\s+['"]\.\/(.*?)['"]/g))assert.doesNotThrow(()=>readFileSync(new URL(match[1],path)));
 }
});

test('AUDIT: invalid preset prototype keys and null vocal samples are safe',()=>{
 assert.equal(targets('__proto__',440,[],0).length,6);
 assert.equal(targets('constructor',440,[],0).length,6);
 assert.equal(estimateForMode(null,48000,'vocal'),null);
 const p=new PluckTracker(),r={rms:.1};p.update(r,1,40,4);p.update(r,1.1,40,3);
 assert.equal(p.update(r,2,40,2).stage,'Attack');
});
test('AUDIT: service worker shell lists every shipped module, and version matches app',()=>{
 const root=new URL('../',import.meta.url),sw=readFileSync(new URL('sw.js',root),'utf8'),pkg=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
 assert.ok(sw.includes('truetuner-studio-'+pkg.version));assert.ok(readFileSync(new URL('index.html',root),'utf8').includes('v'+pkg.version));
 for(const f of readdirSync(new URL('src/',root)).filter(f=>f.endsWith('.js')))assert.ok(sw.includes('./src/'+f),f);
 const syntax=spawnSync(process.execPath,['--check',new URL('sw.js',root).pathname],{encoding:'utf8'});assert.equal(syntax.status,0,syntax.stderr);
});
