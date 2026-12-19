import {estimate} from './dsp.js';
import {spectrum} from './spectrum.js';
self.onmessage=({data:{frame,sr,t,id}})=>{
 const spectral=spectrum(frame,sr);
 self.postMessage({result:estimate(frame,sr),spectral,t,id},[spectral.magnitude.buffer,spectral.waveform.buffer]);
};
