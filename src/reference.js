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
