// App shell only. Never cache microphone data, user-selected audio or blob URLs.
const CACHE='truetuner-studio-1.2.5',ASSETS=['./','./index.html','./style.css','./manifest.webmanifest','./icon-192.png','./icon-512.png','./src/app.js','./src/advanced.js','./src/analysis.js','./src/capture.js','./src/dsp.js','./src/kernel.js','./src/lab.js','./src/lifecycle.js','./src/processor.js','./src/reference.js','./src/reference-analysis.js','./src/reference-worker.js','./src/spectrum.js','./src/studio.js','./src/worker.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('truetuner-studio-')&&k!==CACHE).map(k=>caches.delete(k))))));
const urls=new Set(ASSETS.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||!urls.has(e.request.url))return;e.respondWith(caches.open(CACHE).then(c=>c.match(e.request).then(r=>r||fetch(e.request))));});
