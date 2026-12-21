import {createRequire} from 'node:module';const {chromium,firefox,webkit}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
const engine=process.env.BROWSER||'chromium',browser=await ({chromium,firefox,webkit}[engine]).launch(process.env.CHROMIUM_PATH&&engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const sr=48000,n=sr*12,wav=Buffer.alloc(44+n*4);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(sr,24);wav.writeUInt32LE(sr*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(n*4,40);
for(let i=0;i<n;i++){const v=Math.round(10000*Math.sin(2*Math.PI*440*i/sr));wav.writeInt16LE(v,44+i*4);wav.writeInt16LE(Math.round(v*.8),46+i*4);}
const fixture={name:'a440.wav',mimeType:'audio/wav',buffer:wav};
try{
 await page.goto(process.env.APP_URL||'http://127.0.0.1:8080');
 await page.locator('[data-mode=vocal]').click();
 await page.locator('#studioDemo').click();await page.waitForFunction(()=>document.querySelector('#vocalCents').textContent!=='— ¢',{},{timeout:15000});
 assert.equal(await page.locator('#vocalNeedle').evaluate(e=>e.style.opacity),'1');
 await page.locator('#stopInput').click();assert.equal(await page.locator('#vocalCents').textContent(),'— ¢');
 await page.locator('#referenceFile').setInputFiles(fixture);await page.waitForFunction(()=>document.querySelector('#refRange').textContent.includes('A4'),{},{timeout:30000});
 const choose=page.waitForEvent('filechooser');await page.locator('#audioFile').click();await (await choose).setFiles(fixture);
 const audio=page.locator('#filePlayer audio');await audio.waitFor({state:'attached'});await page.locator('#filePlay').click();
 await page.waitForFunction(()=>document.querySelector('#vocalNote').textContent==='A4',{},{timeout:20000});
 await page.waitForTimeout(1400);assert.notEqual(await page.locator('#stereoLR').textContent(),'Mono / unknown');assert.match(await page.locator('#fftInfo').textContent(),/stereo energy/);assert.match(await page.locator('#meterCoverage').textContent(),/s measured/);await page.locator('#stereoSpectrum').uncheck();await page.waitForFunction(()=>document.querySelector('#fftInfo').textContent.includes('mono mix'));await page.locator('#stereoSpectrum').check();assert.match(await page.locator('#vocalCents').textContent(),/^[+-]?[0-9]+\.[0-9] ¢$/);
 await page.locator('#filePlay').click();await page.waitForFunction(()=>document.querySelector('#vocalCents').textContent==='— ¢');
 await page.locator('#matchMelody').click();assert.notEqual(await page.locator('#matchPitch').textContent(),'—');
 if(await page.locator('#fileSeek').isVisible()){await page.locator('#fileSeek').fill('2');}else await audio.evaluate(e=>{e.currentTime=2;});await page.locator('#filePlay').click();
 await page.waitForFunction(()=>document.querySelector('#vocalNote').textContent==='A4',{},{timeout:15000});
 await page.locator('[data-mode=engineering]').click();await page.locator('#harmonics').uncheck();
 await page.waitForFunction(()=>document.querySelector('#loudI').textContent!=='—',{},{timeout:15000});
 await page.locator('#clearRef').click();assert.equal(await page.locator('#refRange').textContent(),'—');
 await page.locator('#stopInput').click();await page.locator('[data-mode=guitar]').click();await page.locator('#studioDemo').click();await page.locator('[data-mode=vocal]').click();await page.locator('#stopInput').click();
 for(const width of [320,390,768,1920]){await page.setViewportSize({width,height:900});for(const mode of ['guitar','vocal','engineering']){await page.locator('[data-mode='+mode+']').click();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),mode+' overflow '+width);}}
 assert.deepEqual(errors,[]);console.log(engine+' browser smoke passed');
}catch(error){console.error(await page.evaluate(()=>({status:document.querySelector('#status')?.textContent,note:document.querySelector('#vocalNote')?.textContent,media:[...document.querySelectorAll('audio')].map(a=>({paused:a.paused,currentTime:a.currentTime,readyState:a.readyState,error:a.error?.message})),version:document.querySelector('footer')?.textContent})));console.error(errors);throw error;}finally{await browser.close();}
