import {analyzeReference} from './reference-analysis.js';
self.onmessage=async({data})=>{
 try{const result=await analyzeReference(data,progress=>self.postMessage({progress}));self.postMessage({result},[result.profile.buffer]);}
 catch(e){self.postMessage({error:e.message||String(e)});}
};
