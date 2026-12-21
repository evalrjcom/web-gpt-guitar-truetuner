import {openWav} from './reference.js';
import {frameSizeForRate} from './capture.js';
import {estimateForMode} from './dsp.js';
import {spectrum,logProfile,normalizedBands} from './spectrum.js';
// Separate channel energy avoids cancellation during mix/reference comparison.
// Pitch remains mono by design; no polyphonic/singer identity claims.
export async function analyzeReference({file,channels,sr,duration},onProgress=()=>{},cancelled=()=>false){
 let wav=null;if(file){wav=await openWav(file);if(!wav)throw Error('Unsupported PCM reference');sr=wav.sampleRate;duration=wav.duration;}
 const end=Math.min(wav?.length??channels[0].length,Math.floor(sr*30)),n=frameSizeForRate(sr);
 if(duration>300||end<1024)throw Error('Reference duration outside supported range.');
 const frames=Math.min(240,Math.max(1,Math.ceil(end/sr*8)),Math.max(1,end-n+1)),sum=new Float64Array(160),bp=Array(7).fill(0),notes=[],melody=[];
 const countCh=wav?.numberOfChannels??channels.length;let rmsPower=0,count=0;
 const mono=new Float32Array(n),scratch=new Float32Array(n),frameP=new Float64Array(160),frameB=new Float64Array(7);
 for(let i=0;i<frames;i++){
  if(cancelled())throw Error('Reference analysis cancelled');
  const start=Math.floor(i*Math.max(0,end-n)/Math.max(1,frames-1)),length=Math.min(n,end-start);
  const block=wav?await wav.read(start,length):channels.map(x=>x.subarray(start,start+length));
  mono.fill(0);frameP.fill(0);frameB.fill(0);let energy=0;
  for(const ch of block){scratch.fill(0);scratch.set(ch);for(let j=0;j<length;j++)mono[j]+=ch[j]/countCh;
   const spec=spectrum(scratch,sr),p=logProfile(spec);energy+=10**(spec.rmsDb/10)/countCh;
   for(let k=0;k<p.length;k++)frameP[k]+=10**(p[k]/10)/countCh;
   spec.bandPowers.forEach((v,k)=>frameB[k]+=v/countCh);
  }
  if(energy>10**(-75/10)){for(let k=0;k<sum.length;k++)sum[k]+=frameP[k];for(let k=0;k<bp.length;k++)bp[k]+=frameB[k];rmsPower+=energy;count++;
   const r=estimateForMode(mono,sr,'vocal');if(r){notes.push(69+12*Math.log2(r.hz/440));melody.push({t:(start+length/2)/sr,hz:r.hz});}}
  if(i%5===0){onProgress(i/frames);await new Promise(resolve=>setTimeout(resolve,0));}
 }
 if(!count)throw Error('No usable audio above the silence threshold.');
 return {profile:Float32Array.from(sum,v=>10*Math.log10(Math.max(v/count,1e-16))),bands:normalizedBands(bp),nyquist:sr/2,notes,melody,rms:10*Math.log10(rmsPower/count),count,duration:Math.min(30,duration),channels:countCh};
}
