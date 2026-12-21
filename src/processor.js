// Capture mono mix for pitch and native L/R for stereo diagnostics.
import {frameSizeForRate} from './capture.js';
import {Loudness} from './advanced.js';
class Capture extends AudioWorkletProcessor {
 constructor(){super();const n=frameSizeForRate(sampleRate);this.buf=new Float32Array(n);this.left=new Float32Array(n);this.right=new Float32Array(n);this.pos=0;this.count=0;this.hop=0;this.stereo=false;this.epoch=0;this.meter=new Loudness();this.meterEpoch=0;this.port.onmessage=({data})=>{if(data.reset){this.pos=this.count=this.hop=0;this.epoch=data.epoch??0;this.meter.reset();}if(data.meterReset||data.reset){this.meter.reset();this.meterEpoch=data.meterEpoch??0;}};}
 process(inputs){
  const l=inputs[0]?.[0],r=inputs[0]?.[1];if(!l)return true;
  if(this.stereo!==!!r){this.stereo=!!r;this.pos=this.count=this.hop=0;this.meter.reset();}
  // Continuous audio-quantum processing; worker backpressure cannot lose meter samples.
  this.meter.push(r?[l,r]:[l],sampleRate);
  for(let i=0;i<l.length;i++){this.buf[this.pos]=r?(l[i]+r[i])/2:l[i];this.left[this.pos]=l[i];this.right[this.pos]=r?.[i]??0;this.pos=(this.pos+1)%this.buf.length;this.count=Math.min(this.count+1,this.buf.length);this.hop++;}
  if(this.count>=this.buf.length&&this.hop>=this.buf.length/4){
   this.hop=0;const copy=b=>{const f=new Float32Array(b.length);f.set(b.subarray(this.pos));f.set(b.subarray(0,this.pos),b.length-this.pos);return f;};
   const frame=copy(this.buf),left=this.stereo?copy(this.left):null,right=this.stereo?copy(this.right):null;
   this.port.postMessage({frame,left,right,epoch:this.epoch,meterEpoch:this.meterEpoch,loud:this.meter.snapshot(),sr:sampleRate,t:currentTime+l.length/sampleRate},[frame.buffer,...(left?[left.buffer,right.buffer]:[])]);
  }return true;
 }
}
registerProcessor('capture-input',Capture);
