import {estimate} from './dsp.js';
self.onmessage=({data:{frame,sr,t,id}})=>{self.postMessage({result:estimate(frame,sr),t,id});};
