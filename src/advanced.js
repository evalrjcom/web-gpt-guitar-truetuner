// Pure, testable studio calculations. Cents are 1/100 of a semitone.
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const med=xs=>{const a=xs.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:NaN;};
export const cent=(f,g)=>Number.isFinite(f)&&Number.isFinite(g)&&f>0&&g>0?1200*(Math.log2(f)-Math.log2(g)):NaN;
export function stableReading(points){
 const p=points.filter(x=>Number.isFinite(x.t)&&Number.isFinite(x.hz)&&x.hz>0&&x.confidence>=.85);
 if(p.length<5||p.at(-1).t-p[0].t<.25||p.some((x,i)=>i&&(x.t<=p[i-1].t||x.t-p[i-1].t>.16)))return null;
 const hz=med(p.map(x=>x.hz)),spread=med(p.map(x=>Math.abs(cent(x.hz,hz))));
 // AUDIT: MAD alone accepts mixed notes when a majority repeats. Reject wide outliers.
 return spread<=2&&p.every(x=>Math.abs(cent(x.hz,hz))<=8)?{hz,spread,count:p.length}:null;
}
export function clockFit(samples){
 const vals=samples.filter(x=>Number.isFinite(x.expected)&&Number.isFinite(x.measured)&&x.expected>0&&x.measured>0).map(x=>1e6*(x.expected/x.measured-1));
 if(vals.length<3)return null;
 const ppm=med(vals),spread=med(vals.map(x=>Math.abs(x-ppm)));
 // AUDIT: three readings with two identical values could hide a huge outlier in MAD.
 const maxDeviation=Math.max(...vals.map(x=>Math.abs(x-ppm)));
 return {ppm,spread,maxDeviation,valid:vals.length===samples.length&&Math.abs(ppm)<=1000&&spread<=100&&maxDeviation<=200};
}
export function intonation(open,fret){return cent(fret,open*2);}
export function fitSweetener(rows){
 // Balance the open note against measured 12th-fret bias; do not overcorrect.
 return rows.map(r=>{const error=intonation(med(r.open),med(r.fret));return Number.isFinite(error)?clamp(-error/2,-5,5):null;});
}
export function partials(spec,f){
 if(!spec?.magnitude||!Number.isFinite(spec.hzPerBin)||spec.hzPerBin<=0||!Number.isFinite(f)||!(f>0))return null;
 const a=spec.magnitude,d=spec.hzPerBin,est=[];
 for(let n=2;n<=8;n++){
  const center=n*f/d,lo=Math.max(1,Math.floor(center*.97)),hi=Math.min(a.length-2,Math.ceil(center*1.04));
  if(hi<=lo)continue;
  let k=lo;for(let j=lo+1;j<=hi;j++)if(a[j]>a[k])k=j;
  if(a[k]<-85||k===lo||k===hi)continue;
  const den=a[k-1]-2*a[k]+a[k+1],p=(k+(den?clamp(.5*(a[k-1]-a[k+1])/den,-.5,.5):0))*d;
  const r=(p/(n*f))**2,b=(r-1)/(n*n-r);
  if(Number.isFinite(b)&&Math.abs(b)<.005)est.push({n,hz:p,cents:cent(p,n*f),b});
 }
 return est.length>=2?{count:est.length,b:Math.max(0,med(est.map(x=>x.b))),items:est}:null;
}
// Bounded DTW with time penalty, endpoint alignment and independent error measures.
// Relative phrase start is used, not a claim of absolute onset synchronization.
export function alignPitch(live,ref){
 const valid=p=>Number.isFinite(p.t)&&Number.isFinite(p.hz)&&p.hz>0;
 const a=live.filter(valid).slice(-240),b=ref.filter(valid).slice(0,240);
 if(a.length<4||b.length<4||[a,b].some(xs=>xs.some((x,i)=>i&&x.t<=xs[i-1].t)))return null;
 const n=a.length,m=b.length,w=m+1,dp=new Float64Array((n+1)*w).fill(Infinity),back=new Uint8Array(dp.length);dp[0]=0;
 for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){
  const k=i*w+j,x=Math.abs(cent(a[i-1].hz,b[j-1].hz)),t=Math.abs((a[i-1].t-a[0].t)-(b[j-1].t-b[0].t));
  const costs=[dp[k-w-1],dp[k-w]+35,dp[k-1]+35],v=Math.min(...costs);
  dp[k]=v+Math.min(1200,x)+Math.min(300,t*35);back[k]=costs.indexOf(v);
 }
 let i=n,j=m,pitch=0,timing=0,count=0,errors=[];
 while(i&&j){const k=i*w+j;const e=cent(a[i-1].hz,b[j-1].hz);errors.push(e);pitch+=Math.abs(e);timing+=Math.abs((a[i-1].t-a[0].t)-(b[j-1].t-b[0].t));count++;const d=back[k];if(d!==2)i--;if(d!==1)j--;}
 return {errors:errors.reverse(),pitch:pitch/count,timing:timing/count,points:count,liveDuration:a.at(-1).t-a[0].t,referenceDuration:b.at(-1).t-b[0].t};
}
export function stereoMetrics(l,r){
 if(!l?.length||l.length!==r?.length)return null;
 let ll=0,rr=0,lr=0,mid=0,side=0,peak=0,clips=0;
 for(let i=0;i<l.length;i++){const a=Number.isFinite(l[i])?l[i]:0,b=Number.isFinite(r[i])?r[i]:0;peak=Math.max(peak,Math.abs(a),Math.abs(b));clips+=Number(Math.abs(a)>=.999)+Number(Math.abs(b)>=.999);ll+=a*a;rr+=b*b;lr+=a*b;mid+=((a+b)/2)**2;side+=((a-b)/2)**2;}
 const db=x=>10*Math.log10(Math.max(x/l.length,1e-16));
 return {peakDb:20*Math.log10(Math.max(peak,1e-8)),clips,left:db(ll),right:db(rr),mid:db(mid),side:db(side),correlation:ll*rr>1e-16?clamp(lr/Math.sqrt(ll*rr),-1,1):null};
}
// 4x cubic interpolated peak approximation (not a BS.1770 certified true-peak meter).
export function peakEstimate(x){
 const sample=i=>Number.isFinite(x[i])?x[i]:0;let p=0;for(let i=0;i<x.length;i++)p=Math.max(p,Math.abs(sample(i)));
 for(let i=1;i<x.length-2;i++){const a=sample(i-1),b=sample(i),c=sample(i+1),d=sample(i+2);for(const t of [.25,.5,.75])p=Math.max(p,Math.abs(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t)));}
 return 20*Math.log10(Math.max(p,1e-8));
}
// K-weighting via a high shelf and a high-pass biquad. Streaming 100 ms
// blocks; absolute and relative gates on overlapping 400 ms blocks.
function filter(sr,f,q,gain){
 const w=2*Math.PI*f/sr,c=Math.cos(w),s=Math.sin(w),a=s/(2*q);let b0,b1,b2,a0,a1,a2;
 if(gain){const A=10**(gain/40),z=2*Math.sqrt(A)*a;b0=A*((A+1)+(A-1)*c+z);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-z);a0=(A+1)-(A-1)*c+z;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-z;}
 else {b0=(1+c)/2;b1=-(1+c);b2=b0;a0=1+a;a1=-2*c;a2=1-a;}
 b0/=a0;b1/=a0;b2/=a0;a1/=a0;a2/=a0;let z1=0,z2=0;return x=>{const y=b0*x+z1;z1=b1*x-a1*y+z2;z2=b2*x-a2*y;return y;};
}
const lu=e=>e>0?-0.691+10*Math.log10(e):null;
// Chunk-streaming meter: every unique sample contributes to energy and peak,
// including interpolation across quantum boundaries. The worklet calls push()
// for each render quantum and only snapshots on analysis hops.
export class Loudness {
 constructor(){this.reset();}
 reset(){this.sr=0;this.last=null;this.blocks=[];this.gates=[];this.count=0;this.sum=0;this.peak=0;this.samples=0;this.integrated=null;this.dirty=false;this.filters=[];this.tail=[];}
 valid(ch,sr){return Array.isArray(ch)&&ch.length>0&&ch.length<=2&&ch[0]?.length>0&&ch.every(c=>c?.length===ch[0].length)&&Number.isFinite(sr)&&sr>=8000&&sr<=192000;}
 ensure(ch,sr){if(this.sr!==sr||this.filters.length!==ch.length){this.reset();this.sr=sr;this.filters=ch.map(()=>[filter(sr,1681.974,.707,4),filter(sr,38.135,.5,0)]);this.tail=ch.map(()=>({a:0,b:0,c:0,n:0}));}}
 push(ch,sr,start=0){
  if(!this.valid(ch,sr)||!Number.isInteger(start)||start<0||start>ch[0].length)return false;
  this.ensure(ch,sr);const n=ch[0].length,blockN=Math.round(sr/10);
  for(let i=start;i<n;i++){
   for(let j=0;j<ch.length;j++){
    const x=Number.isFinite(ch[j][i])?ch[j][i]:0,[s,h]=this.filters[j],v=h(s(x));this.sum+=v*v;
    const q=this.tail[j];this.peak=Math.max(this.peak,Math.abs(x));
    // 4x cubic interpolation (estimated true peak, not normative FIR).
    if(q.n>=3){const a=q.a,b=q.b,c=q.c,d=x,A=-a+c,B=2*a-5*b+4*c-d,C=-a+3*b-3*c+d;
     this.peak=Math.max(this.peak,Math.abs(b+(A*.25+B*.0625+C*.015625)*.5),Math.abs(b+(A*.5+B*.25+C*.125)*.5),Math.abs(b+(A*.75+B*.5625+C*.421875)*.5));}
    q.a=q.b;q.b=q.c;q.c=x;q.n=Math.min(3,q.n+1);
   }
   this.samples++;
   if(++this.count>=blockN){this.blocks.push(this.sum/this.count);if(this.blocks.length>30)this.blocks.shift();
    if(this.blocks.length>=4){const k=this.blocks.length,e=(this.blocks[k-1]+this.blocks[k-2]+this.blocks[k-3]+this.blocks[k-4])/4;
     if(e>0&&lu(e)>=-70){this.gates.push(e);if(this.gates.length>36000)this.gates.shift();this.dirty=true;}}
    this.count=0;this.sum=0;
   }
  }return true;
 }
 snapshot(){
  const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
  // Gate only when a block changes instead of scanning an hour of data every frame.
  if(this.dirty){const rel=avg(this.gates)/10;let sum=0,n=0;for(const v of this.gates)if(v>=rel){sum+=v;n++;}this.integrated=n?lu(sum/n):null;this.dirty=false;}
  return {momentary:this.blocks.length>=4?lu(avg(this.blocks.slice(-4))):null,short:this.blocks.length>=30?lu(avg(this.blocks)):null,integrated:this.integrated,peak:20*Math.log10(Math.max(this.peak,1e-8)),samples:this.samples,seconds:this.sr?this.samples/this.sr:0};
 }
 update(ch,sr,t){
  if(!this.valid(ch,sr)||!Number.isFinite(t))return null;
  const n=ch[0].length;
  if(this.last!==null&&(t<=this.last||t-this.last>n/sr+.025))this.reset();
  this.ensure(ch,sr);const take=this.last===null?n:clamp(Math.round((t-this.last)*sr),0,n);this.last=t;
  this.push(ch,sr,n-take);return this.snapshot();
 }
}
