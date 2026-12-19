// Keep the real-time audio callback small; DSP runs in a separate worker.
import {frameSizeForRate} from "./capture.js";
class Capture extends AudioWorkletProcessor {
  constructor(){super();this.buf=new Float32Array(frameSizeForRate(sampleRate));this.pos=0;this.count=0;this.hop=0;}
  process(inputs){
    const channel=inputs[0]?.[0];if(!channel)return true;
    for(const x of channel){
      this.buf[this.pos]=x;this.pos=(this.pos+1)%this.buf.length;this.count=Math.min(this.count+1,this.buf.length);this.hop++;
    }
    if(this.count>=this.buf.length && this.hop>=this.buf.length/4){
      this.hop=0;
      const frame=new Float32Array(this.buf.length);
      frame.set(this.buf.subarray(this.pos));frame.set(this.buf.subarray(0,this.pos),this.buf.length-this.pos);
      this.port.postMessage({frame,sr:sampleRate,t:currentTime+channel.length/sampleRate},[frame.buffer]);
    }
    return true;
  }
}
registerProcessor('capture-input',Capture);
