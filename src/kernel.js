// Reproducible, dependency-free WebAssembly lag-sum kernel. No external fetch.
// Equivalent to sum((data[j+lag]-data[j])**2), with f64 arithmetic.
// Encoding is intentionally assembled from named sections/opcodes below.
const u=n=>{const a=[];do{let b=n&127;n>>>=7;a.push(b|(n?128:0));}while(n);return a;};
const str=s=>[...u(s.length),...Array.from(s,c=>c.charCodeAt(0))];
const sec=(id,a)=>[id,...u(a.length),...a];
function moduleBytes(){
 const types=sec(1,[1,0x60,2,0x7f,0x7f,1,0x7c]); // (lagBytes, spanBytes) -> f64
 const funcs=sec(3,[1,0]),memory=sec(5,[1,0,1]); // initial 64KiB
 const exports=sec(7,[2,...str('memory'),2,0,...str('sum'),0,0]);
 const body=[
  2,1,0x7f,2,0x7c, // local 2 = byte index; locals 3,4 = accumulator, delta
  0x02,0x40,0x03,0x40, // block, loop
  0x20,2,0x20,1,0x4f,0x0d,1, // if index >= spanBytes break
  0x20,2,0x20,0,0x6a,0x2b,3,0, // data[index+lag]
  0x20,2,0x2b,3,0,0xa1,0x21,4, // subtract data[index]
  0x20,3,0x20,4,0x20,4,0xa2,0xa0,0x21,3, // sum += delta * delta
  0x20,2,0x41,8,0x6a,0x21,2,0x0c,0, // index += 8; loop
  0x0b,0x0b,0x20,3,0x0b
 ];
 return Uint8Array.from([0,97,115,109,1,0,0,0,...types,...funcs,...memory,...exports,...sec(10,[1,...u(body.length),...body])]);
}
let instance=null,attempted=false;
export function jsLagSum(data,lag,span){let e=0;for(let j=0;j<span;j++){const v=data[j]-data[j+lag];e+=v*v;}return e;}
// One data copy per period search, not per lag. CSP or unsupported engines
// transparently use the exact same JS calculation.
export function lagKernel(data,enabled=true){
 if(!enabled)return {backend:'JS',sum:(lag,span)=>jsLagSum(data,lag,span)};
 if(!attempted){attempted=true;try{instance=new WebAssembly.Instance(new WebAssembly.Module(moduleBytes())).exports;}catch{instance=null;}}
 if(instance)try{
  const need=data.byteLength-instance.memory.buffer.byteLength;
  if(need>0)instance.memory.grow(Math.ceil(need/65536));
  new Float64Array(instance.memory.buffer,0,data.length).set(data);
  // All internal offsets are checked so untrusted callers can't access outside the initialized region.
  return {backend:'WASM',sum:(lag,span)=>Number.isInteger(lag)&&Number.isInteger(span)&&lag>=0&&span>=0&&lag+span<=data.length?instance.sum(lag*8,span*8):NaN};
 }catch{}
 return {backend:'JS',sum:(lag,span)=>jsLagSum(data,lag,span)};
}
