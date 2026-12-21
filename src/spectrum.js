// Radix-2 FFT with a periodic Hann window. Output is single-sided peak
// amplitude in dBFS per bin, not loudness (LUFS) or calibrated SPL.
export const bands = [
 ['Sub',20,60],['Bass',60,250],['Low mid',250,500],['Mid',500,2000],
 ['Presence',2000,5000],['Brilliance',5000,10000],['Air',10000,20000]
];
export const db = x=>20*Math.log10(Math.max(Number.isFinite(x)?x:0,1e-8));
// Cache Hann and twiddle tables by FFT length; bounded by supported powers of two.
const tables=new Map();
function table(n){if(!tables.has(n)){const win=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)),cos=Float64Array.from({length:n/2},(_,i)=>Math.cos(-2*Math.PI*i/n)),sin=Float64Array.from({length:n/2},(_,i)=>Math.sin(-2*Math.PI*i/n));tables.set(n,{win,cos,sin,re:new Float64Array(n),im:new Float64Array(n),power:new Float64Array(n/2+1)});}return tables.get(n);}
export function spectrum(input,sr){
 const n=input?.length??0;
 if(n<2||n>131072||(n&(n-1))!==0||!Number.isFinite(sr)||sr<=0)throw Error('FFT requires a power-of-two frame and a valid sampling rate.');
 // Internal FFT arrays can be reused; magnitude/waveform returned to callers remain independent.
 const {re,im,power,win,cos,sin}=table(n);im.fill(0);
 let sum=0,squares=0,peak=0,clips=0,mean=0;
 for(let i=0;i<n;i++){
  const x=Number.isFinite(input[i])?input[i]:0;mean+=x;squares+=x*x;peak=Math.max(peak,Math.abs(x));if(Math.abs(x)>=.999)clips++;
 }
 mean/=n;
 for(let i=0;i<n;i++){const w=win[i];re[i]=((Number.isFinite(input[i])?input[i]:0)-mean)*w;sum+=w;}
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[re[i],re[j]]=[re[j],re[i]];}
 for(let len=2;len<=n;len*=2){
  const stride=n/len;
  for(let i=0;i<n;i+=len){for(let j=0;j<len/2;j++){const c=cos[j*stride],s=sin[j*stride];
   const k=i+j,l=k+len/2,r=re[l]*c-im[l]*s,v=re[l]*s+im[l]*c;
   re[l]=re[k]-r;im[l]=im[k]-v;re[k]+=r;im[k]+=v;

  }}
 }
 const magnitude=new Float32Array(n/2+1),hzPerBin=sr/n;
 let sumPower=0,centroid=0,dominant=-Infinity,dominantK=0;
 for(let k=0;k<magnitude.length;k++){
  const endpoint=k===0||k===n/2;
  const amp=Math.hypot(re[k],im[k])*(endpoint?1:2)/sum;
  magnitude[k]=db(amp);
  // Hann equivalent noise bandwidth = 1.5 bins. Power is RMS-squared.
  power[k]=amp*amp/(endpoint?1.5:3);
  if(k>0){sumPower+=power[k];centroid+=power[k]*k*hzPerBin;}
 }
 // Initialize dominant correctly for signals below 0 dBFS.
 for(let k=1;k<magnitude.length;k++)if(k*hzPerBin>=20&&magnitude[k]>dominant){dominant=magnitude[k];dominantK=k;}
 let peakHz=dominantK*hzPerBin;
 if(dominantK>0&&dominantK<magnitude.length-1){const l=magnitude[dominantK-1],m=magnitude[dominantK],r=magnitude[dominantK+1],den=l-2*m+r;if(Math.abs(den)>1e-9)peakHz+=Math.max(-.5,Math.min(.5,.5*(l-r)/den))*hzPerBin;}
 const bandPowers=bands.map(([,lo,hi])=>{let p=0;for(let k=Math.max(1,Math.ceil(lo/hzPerBin));k<Math.min(power.length,Math.ceil(hi/hzPerBin));k++)p+=power[k];return p;});
 const rms=Math.sqrt(squares/n);
 // Min/max waveform envelope preserves narrow transients.
 const columns=Math.min(192,n),waveform=new Float32Array(columns*2);
 for(let i=0;i<columns;i++){let lo=Infinity,hi=-Infinity;for(let j=Math.floor(i*n/columns);j<Math.floor((i+1)*n/columns);j++){const v=Number.isFinite(input[j])?input[j]:0;lo=Math.min(lo,v);hi=Math.max(hi,v);}waveform[i*2]=lo;waveform[i*2+1]=hi;}
 return {magnitude,fftSize:n,hzPerBin,nyquist:sr/2,bandPowers,peakDb:db(peak),rmsDb:db(rms),crest:peak>0&&rms>0?db(peak/rms):null,peakHz:peak>1e-5&&dominant>-100?peakHz:null,centroid:sumPower>1e-12?centroid/sumPower:null,clips,waveform};
}
export function logProfile(spec,count=160,lo=20,hi=20000){
 if(!Number.isInteger(count)||count<1||count>4096||!(lo>0&&hi>lo)||!(spec?.hzPerBin>0))throw Error('Invalid spectrum profile parameters');
 return Float32Array.from({length:count},(_,i)=>{
  const start=lo*(hi/lo)**(i/count),end=lo*(hi/lo)**((i+1)/count),nyquist=(spec.magnitude.length-1)*spec.hzPerBin;
  if(start>nyquist)return -160;
  // AUDIT: only use bins inside the interval; a sub-bin-width interval
  // uses its nearest bin rather than duplicating peaks across neighboring bins.
  let from=Math.max(1,Math.ceil(start/spec.hzPerBin)),to=Math.min(spec.magnitude.length-1,Math.ceil(end/spec.hzPerBin)-1);
  if(to<from)from=to=Math.max(1,Math.min(spec.magnitude.length-1,Math.round(Math.sqrt(start*end)/spec.hzPerBin)));
  let value=-160;for(let k=from;k<=to;k++)value=Math.max(value,spec.magnitude[k]);return value;
 });
}
export function normalizedBands(powers){
 const clean=Array.from(powers,p=>Number.isFinite(p)&&p>0?p:0),total=clean.reduce((a,b)=>a+b,0);
 return total>0?clean.map(p=>100*p/total):clean.map(()=>0);
}
export function nearestScaleMidi(hz,a=440,root=0,scale='chromatic'){
 if(!Number.isFinite(hz)||hz<=0||!Number.isFinite(a)||a<=0)return null;
 const m=69+12*Math.log2(hz/a);
 const list=scale==='major'?[0,2,4,5,7,9,11]:scale==='minor'?[0,2,3,5,7,8,10]:[0,1,2,3,4,5,6,7,8,9,10,11];
 let best=Math.round(m),dist=Infinity;
 for(let i=Math.floor(m)-3;i<=Math.ceil(m)+3;i++)if(list.includes(((i-root)%12+12)%12)&&Math.abs(i-m)<dist){best=i;dist=Math.abs(i-m);}
 return best;
}
// Approximate periodic modulation rate over a continuous sustained note.
// Returns null for insufficient duration, silence, note changes or weak periodicity.
export function vibrato(points){
 if(!Array.isArray(points)||points.length<16||points.some(p=>!Number.isFinite(p.t)||!Number.isFinite(p.hz)||p.hz<=0))return null;
 const end=points.at(-1).t, recent=points.filter(p=>p.t>=end-1.8);
 if(recent.length<16||end-recent[0].t<1.1)return null;
 if(recent.some((p,i)=>i>0&&(p.t<=recent[i-1].t||p.t-recent[i-1].t>.13)))return null;
 if((end-recent[0].t)/(recent.length-1)>.075)return null;
 const pitch=recent.map(p=>1200*Math.log2(p.hz));
 if(Math.max(...pitch)-Math.min(...pitch)>250)return null;
 const dt=.025, vals=[];let j=0;
 for(let t=recent[0].t;t<=end;t+=dt){while(j+1<recent.length-1&&recent[j+1].t<t)j++;const a=recent[j],b=recent[j+1];if(!b)break;const frac=(t-a.t)/(b.t-a.t);vals.push(pitch[j]+frac*(pitch[j+1]-pitch[j]));}
 const n=vals.length,mean=vals.reduce((s,v)=>s+v,0)/n,mid=(n-1)/2;
 let num=0,den=0;vals.forEach((v,i)=>{num+=(i-mid)*(v-mean);den+=(i-mid)**2;});const slope=num/den;
 const x=vals.map((v,i)=>v-mean-slope*(i-mid)),rms=Math.sqrt(x.reduce((s,v)=>s+v*v,0)/n);
 if(rms<4)return null;
 const corr=lag=>{let a=0,b=0,c=0;for(let i=0;i<n-lag;i++){a+=x[i]*x[i+lag];b+=x[i]**2;c+=x[i+lag]**2;}return a/Math.sqrt(b*c||1);};
 let best=0,strength=0;
 for(let lag=5;lag<=13;lag++){const c=corr(lag);if(c>strength&&c>=corr(lag-1)&&c>=corr(lag+1)){best=lag;strength=c;}}
 if(!best||strength<.65)return null;
 const l=corr(best-1),r=corr(best+1),d=l-2*strength+r;
 const refined=best+(Math.abs(d)>1e-9?.5*(l-r)/d:0);
 const rate=1/(dt*refined);return Number.isFinite(rate)&&rate>=3&&rate<=8.5?{rate,depth:rms*Math.SQRT2,confidence:strength}:null;
}
