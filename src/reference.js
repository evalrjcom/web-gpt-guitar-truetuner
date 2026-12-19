// AUDIT: prevent unrestricted decoding of very long compressed files. A
// metadata-only media element can usually report duration without PCM allocation.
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
// Read only the prefix of ordinary PCM/IEEE-float WAV files. Other formats
// use the bounded browser decoder; never silently misinterpret a WAV codec.
export async function readWavPrefix(file,seconds=30){
 const header=await file.slice(0,65536).arrayBuffer(),v=new DataView(header);
 const tag=i=>String.fromCharCode(...new Uint8Array(header,i,4));
 if(header.byteLength<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')return null;
 let fmt=null,data=null;
 for(let i=12;i+8<=header.byteLength;){const size=v.getUint32(i+4,true),key=tag(i);
  if(key==='fmt '&&size>=16&&i+24<=header.byteLength)fmt={format:v.getUint16(i+8,true),channels:v.getUint16(i+10,true),rate:v.getUint32(i+12,true),align:v.getUint16(i+20,true),bits:v.getUint16(i+22,true)};
  if(key==='data'){data={start:i+8,size};break;}
  i+=8+size+(size%2);
 }
 if(!fmt||!data)return null;
 const {format,channels,rate,align,bits}=fmt;
 if(!([8,16,24,32].includes(bits)&&format===1||bits===32&&format===3))return null;
 if(channels<1||channels>8||rate<8000||rate>192000||align!==channels*bits/8)throw Error('Unsupported WAV dimensions.');
 const available=Math.min(data.size,file.size-data.start),frames=Math.floor(available/align),n=Math.min(frames,Math.floor(seconds*rate));
 if(frames<1||frames/rate>300)throw Error('Invalid or overlong reference WAV.');
 const pcm=new DataView(await file.slice(data.start,data.start+n*align).arrayBuffer()),out=Array.from({length:channels},()=>new Float32Array(n));
 for(let i=0;i<n;i++)for(let c=0;c<channels;c++){const pos=i*align+c*bits/8;let x;
  if(format===3)x=pcm.getFloat32(pos,true);
  else if(bits===8)x=(pcm.getUint8(pos)-128)/128;
  else if(bits===16)x=pcm.getInt16(pos,true)/32768;
  else if(bits===24){let y=pcm.getUint8(pos)|pcm.getUint8(pos+1)<<8|pcm.getUint8(pos+2)<<16;x=(y<<8>>8)/8388608;}
  else x=pcm.getInt32(pos,true)/2147483648;
  out[c][i]=Number.isFinite(x)?Math.max(-1,Math.min(1,x)):0;
 }
 return {sampleRate:rate,numberOfChannels:channels,length:n,duration:frames/rate,getChannelData:c=>out[c]};
}
