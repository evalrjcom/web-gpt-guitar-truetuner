import {Analysis} from './analysis.js';
const engine=new Analysis();
self.onmessage=({data})=>{
 try{const r=engine.analyze(data);self.postMessage({...r,token:data.token},[r.spectral.magnitude.buffer,r.spectral.waveform.buffer]);}
 catch(error){self.postMessage({error:String(error?.message||error),token:data.token});}
};
