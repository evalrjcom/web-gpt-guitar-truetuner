import {estimateForMode} from './dsp.js';
import {spectrum} from './spectrum.js';
// AUDIT: always acknowledge a request, even on malformed input, so the
// capture loop does not remain permanently busy after a processing error.
self.onmessage=({data})=>{
 const {frame,sr,t,token,mode}=data;
 try{
  const spectral=spectrum(frame,sr);
  self.postMessage({result:estimateForMode(frame,sr,mode),spectral,t,token},[spectral.magnitude.buffer,spectral.waveform.buffer]);
 }catch(error){self.postMessage({error:String(error?.message||error),token});}
};
