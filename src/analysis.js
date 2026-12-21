import {estimateForMode} from './dsp.js';
import {spectrum,logProfile} from './spectrum.js';
import {Loudness,stereoMetrics} from './advanced.js';
export class Analysis {
 constructor(){this.meter=new Loudness();this.epoch=null;this.previousHz=null;}
 analyze({frame,left,right,sr,t,mode,epoch,harmonics=true,loud=null,stereoSpectrum=false}){
  const start=performance.now();if(epoch!==this.epoch){this.epoch=epoch;this.meter.reset();this.previousHz=null;}
  const spectral=spectrum(frame,sr);
  const result=mode==='engineering'&&!harmonics?null:estimateForMode(frame,sr,mode,this.previousHz);this.previousHz=result?.hz??null;
  const stereo=left&&right?stereoMetrics(left,right):null;
  // AUDIT: mono summation can conceal clipped or anti-phase stereo channels.
  // Keep spectral/mono RMS semantics, but report worst-channel sample peak and clips.
  if(stereo){spectral.peakDb=stereo.peakDb;spectral.clips=stereo.clips;const maxRms=Math.max(stereo.left,stereo.right);spectral.rmsDb=maxRms;spectral.crest=maxRms>-150?stereo.peakDb-maxRms:null;}
  // Optional independent spectra: reduce output to compact log bins before transfer.
  let channels=null;
  if(stereo&&stereoSpectrum){const l=spectrum(left,sr),r=spectrum(right,sr);channels={left:logProfile(l),right:logProfile(r)};spectral.bandPowers=l.bandPowers.map((v,i)=>(v+r.bandPowers[i])/2);}
  spectral.bandBasis=stereo?(channels?'stereo energy':'mono mix'):'mono';
  const continuous=!!loud;const meter=loud??this.meter.update(stereo?[left,right]:[frame],sr,t);
  return {result,spectral,metrics:{stereo,loud:meter,continuous,channels,backend:result?.backend??null,ms:performance.now()-start},t};
 }
}
