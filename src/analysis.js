import {estimateForMode} from './dsp.js';
import {spectrum} from './spectrum.js';
import {Loudness,stereoMetrics} from './advanced.js';
export class Analysis {
 constructor(){this.meter=new Loudness();this.epoch=null;}
 analyze({frame,left,right,sr,t,mode,epoch,harmonics=true}){
  const start=performance.now();if(epoch!==this.epoch){this.epoch=epoch;this.meter.reset();}
  const spectral=spectrum(frame,sr);
  const result=mode==='engineering'&&!harmonics?null:estimateForMode(frame,sr,mode);
  const stereo=left&&right?stereoMetrics(left,right):null;
  const loud=this.meter.update(stereo?[left,right]:[frame],sr,t);
  return {result,spectral,metrics:{stereo,loud,ms:performance.now()-start},t};
 }
}
