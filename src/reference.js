// AUDIT: metadata preflight bounds compressed reference decoding. It is not
// a security boundary: decoding still allocates the accepted compressed file.
export function checkReferenceDuration(file,{maxSeconds=300,timeoutMs=10000}={}){
 return new Promise((resolve,reject)=>{
  const audio=new Audio(),url=URL.createObjectURL(file);
  let timer,finished=false;
  const finish=(error,duration)=>{
   if(finished)return;finished=true;clearTimeout(timer);audio.onloadedmetadata=audio.onerror=null;audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);
   if(error)reject(error);else resolve(duration);
  };
  audio.preload='metadata';
  audio.onloadedmetadata=()=>{
   if(!Number.isFinite(audio.duration)||audio.duration<=0)finish(Error('Reference has an unknown or invalid duration.'));
   else if(audio.duration>maxSeconds)finish(Error('Choose a reference no longer than '+Math.floor(maxSeconds/60)+' minutes.'));
   else finish(null,audio.duration);
  };
  audio.onerror=()=>finish(Error('Unable to read this reference audio format.'));
  timer=setTimeout(()=>finish(Error('Reference metadata timed out. Try a shorter WAV or MP3.')),timeoutMs);
  audio.src=url;
 });
}
// AUDIT: parse chunks without loading audio data; reject truncated declarations,
// non-integral frames and implausible dimensions. Unknown codecs fall back.
export async function openWav(file){
 const header=await file.slice(0,65536).arrayBuffer(),v=new DataView(header);
 const tag=i=>String.fromCharCode(...new Uint8Array(header,i,4));
 if(header.byteLength<12||tag(0)!=='RIFF'||tag(8)!=='WAVE')return null;
 const riffEnd=v.getUint32(4,true)+8;
 if(riffEnd>file.size)throw Error('Truncated WAV container.');
 let fmt=null,data=null;
 for(let i=12;i+8<=Math.min(header.byteLength,riffEnd);){const size=v.getUint32(i+4,true),key=tag(i),end=i+8+size;
  if(end>riffEnd)throw Error('Truncated WAV chunk.');
  if(key==='fmt '&&size>=16&&i+24<=header.byteLength)fmt={format:v.getUint16(i+8,true),channels:v.getUint16(i+10,true),rate:v.getUint32(i+12,true),align:v.getUint16(i+20,true),bits:v.getUint16(i+22,true)};
  if(key==='data'){data={start:i+8,size};break;}
  i=end+(size%2);
 }
 if(!fmt||!data)return null;
 const {format,channels,rate,align,bits}=fmt;
 if(!([8,16,24,32].includes(bits)&&format===1||bits===32&&format===3))return null;
 if(channels<1||channels>8||rate<8000||rate>192000||align!==channels*bits/8||data.size%align)throw Error('Unsupported WAV dimensions.');
 const frames=data.size/align;if(frames<1)throw Error('Empty WAV audio.');
 async function read(start,count){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<0||start+count>frames||count>rate*30)throw RangeError('Invalid WAV read range.');
  const pcm=new DataView(await file.slice(data.start+start*align,data.start+(start+count)*align).arrayBuffer()),out=Array.from({length:channels},()=>new Float32Array(count));
  for(let i=0;i<count;i++)for(let c=0;c<channels;c++){const pos=i*align+c*bits/8;let x;
   if(format===3)x=pcm.getFloat32(pos,true);
   else if(bits===8)x=(pcm.getUint8(pos)-128)/128;
   else if(bits===16)x=pcm.getInt16(pos,true)/32768;
   else if(bits===24){let y=pcm.getUint8(pos)|pcm.getUint8(pos+1)<<8|pcm.getUint8(pos+2)<<16;x=(y<<8>>8)/8388608;}
   else x=pcm.getInt32(pos,true)/2147483648;
   // Float WAV can legally exceed full scale. Preserve overloads for clipping diagnostics.
   out[c][i]=Number.isFinite(x)?Math.max(-16,Math.min(16,x)):0;
  }
  return out;
 }
 return {sampleRate:rate,numberOfChannels:channels,length:frames,duration:frames/rate,read};
}
export async function readWavPrefix(file,seconds=30){
 if(!Number.isFinite(seconds)||seconds<=0||seconds>30)throw RangeError('Reference prefix must be between 0 and 30 seconds.');
 const wav=await openWav(file);if(!wav)return null;
 if(wav.duration>300)throw Error('Invalid or overlong reference WAV.');
 const n=Math.min(wav.length,Math.floor(seconds*wav.sampleRate)),out=await wav.read(0,n);
 return {...wav,length:n,getChannelData:c=>out[c]};
}
// AUDIT: file analysis follows the actual media playhead, with zero padding
// only before the first sample. Random access bounds memory independently of duration.
export async function wavFrame(wav,t,n){
 const end=Math.max(0,Math.min(wav.length,Math.floor(t*wav.sampleRate))),start=Math.max(0,end-n),channels=await wav.read(start,end-start);
 const pad=x=>{const a=new Float32Array(n);a.set(x,n-x.length);return a;};
 const frame=new Float32Array(n),left=channels.length===2?pad(channels[0]):null,right=channels.length===2?pad(channels[1]):null;
 for(let i=0;i<end-start;i++){let total=0;for(const ch of channels)total+=ch[i];frame[n-(end-start)+i]=total/channels.length;}
 return {frame,left,right,t:end/wav.sampleRate,sr:wav.sampleRate};
}
