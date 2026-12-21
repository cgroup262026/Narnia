// Run from the repo root with playwright-core and a fixture directory from photo-fixtures.py.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name=>fs.readFileSync(path.join(process.argv[2],name));

(async()=>{
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true});
    await page.addInitScript(()=>sessionStorage.idToken='test');
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (url.origin!=='https://local.test') return route.abort();
      if (url.pathname==='/config.js') return route.fulfill({contentType:'text/javascript',body:'window.NARNIA={api:"/api"}'});
      if (url.pathname==='/api/catalog') return route.fulfill({json:{categories:['Tops'],styles:['Casual']}});
      if (url.pathname==='/api/wardrobe') return route.fulfill({json:{items:[]}});
      const file='frontend'+url.pathname;
      if (url.pathname.endsWith('.html')) return route.fulfill({path:file,headers:{
        'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'"
      }});
      return fs.existsSync(file) ? route.fulfill({path:file}) : route.abort();
    });
    await page.goto('https://local.test/pages/add-item.html');
    const pick = (name,mimeType,buffer=read(name))=>page.setInputFiles('[type=file]',{name,mimeType,buffer});
    for (const [name,mime,w,h] of [
      ['sample.jpeg','image/jpeg',960,640],['sample.png','image/png',960,640],
      ['sample.webp','image/webp',960,640],['sample.avif','image/avif',960,640],
      ['sample.heif','image/heif',960,640],['large.jpg','image/jpeg',1600,1200],
      ['large.heic','image/heic',1600,1200],['rotate.jpg','image/jpeg',3000,4000]
    ]) {
      await pick(name,mime);
      await page.waitForSelector('dialog[open]',{timeout:60000});
      assert.equal(await page.locator('.narnia-popup p').count(),0,name+' '+await page.locator('.narnia-popup p').allTextContents());
      await page.click('#approve');
      const [type,size,width,height]=await page.evaluate(()=>[approved.type,approved.size,preview.naturalWidth,preview.naturalHeight]);
      assert.deepEqual([width,height],[w,h],name);
      assert.ok(size>0 && size<=3_000_000 && ['image/png','image/jpeg'].includes(type));
      const colors=await page.evaluate(()=>{
        const canvas=document.createElement('canvas');
        const ctx=canvas.getContext('2d');
        ctx.drawImage(preview,0,0,20,20);
        return [4,16].map(i=>[...ctx.getImageData(i,i,1,1).data]);
      });
      assert.ok(colors[0][0]>180 && colors[0][2]<60 && colors[1][2]>180 && colors[1][0]<60,name+' '+colors);
      console.log(name,type,size,width,height);
    }
    const limit=Buffer.alloc(10_000_000);
    read('rotate.jpg').copy(limit);
    await pick('limit.jpg','image/jpeg',limit);
    await page.click('#approve');
    assert.deepEqual(await page.evaluate(()=>[preview.naturalWidth,preview.naturalHeight,approved.size<=3_000_000]),[1200,1600,true]);
    const selected=await page.getAttribute('#accepted','src');
    for (const bad of [Buffer.alloc(10_000_001),Buffer.from('broken')]) {
      await pick('bad.jpg','image/jpeg',bad);
      await page.click('.narnia-popup .button');
      assert.equal(await page.getAttribute('#accepted','src'),selected);
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
