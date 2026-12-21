// Run from the repository root with Node and playwright-core. All requests are intercepted.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async()=>{
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(5000);
    const errors = [], writes = [];
    page.on('dialog',d=>{errors.push(d.type()); return d.dismiss()});
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>sessionStorage.idToken='local');
    const items = ['Shirt','Jeans','Coat'].map(name=>({id:name,name,image:'/assets/images/clothing/tee.png'}));
    const data = {
      '/api/admin':{users:[{id:'1',name:'Alex'}],logins:1,categories:['Tops'],styles:['Formal']},
      '/api/wardrobe':{items}, '/api/looks':{looks:[]},
      '/api/recommendations':{looks:[{ids:['Shirt','Jeans'],explanation:'Test look'}]}
    };
    await page.route('**/*',route=>{
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin!=='https://local.test') return route.abort();
      if (path==='/config.js') return route.fulfill({contentType:'text/javascript',body:'window.NARNIA={api:"/api"}'});
      if (req.method==='POST') writes.push(req.postDataJSON());
      if (data[path]) return route.fulfill({json:data[path]});
      return fs.existsSync('frontend'+path) ? route.fulfill({path:'frontend'+path}) : route.abort();
    });
    const popup = page.locator('.narnia-popup[open]');
    const submit = popup.locator('[type=submit]');
    await page.goto('https://local.test/pages/admin.html');
    await page.click('tbody button:last-child');
    assert.equal(await popup.locator(':focus').textContent(),'Cancel');
    assert.ok(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await popup.locator('.secondary').click();
    await page.locator('.row button:last-child').first().click();
    await popup.locator('.close').click();
    await page.locator('.row button:first-of-type').first().click();
    assert.equal(await popup.locator('input').inputValue(),'Tops');
    await popup.locator('input').fill('  ');
    assert.ok(await submit.isDisabled());
    await page.keyboard.press('Escape');
    await page.waitForSelector('.narnia-popup',{state:'detached'});
    assert.deepEqual(writes,[]);

    await page.goto('https://local.test/pages/recommendation.html');
    for (const key of ['occasion','weather']) await page.locator('label:has([name='+key+'])').first().click();
    await page.click('.recommendation .button');
    for (const cancel of [true,false]) {
      await page.getByText('Change an Item',{exact:true}).click();
      await popup.locator('select').selectOption('Shirt');
      await submit.click();
      await popup.getByText('Choose a replacement').waitFor();
      if (cancel) await page.keyboard.press('Escape');
      else await submit.click();
      await page.waitForSelector('.narnia-popup',{state:'detached'});
      assert.equal(await page.locator('.outfit img').first().getAttribute('alt'),cancel?'Shirt':'Coat');
    }
    assert.deepEqual(errors,[]);
    console.log('Mobile admin and outfit popup checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
