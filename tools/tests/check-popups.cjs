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
    const wardrobe = {Shirt:'top', Jeans:'bottom', Sweater:'top', Boots:'shoes', Jacket:'layer',
      Coat:'layer', Scarf:'scarf', Shawl:'scarf', Hat:'hat', Belt:'belt', Shades:'sunglasses'};
    const items = Object.entries(wardrobe).map(([name,role])=>({id:name,name,role,image:'/assets/images/clothing/tee.png'}));
    const data = {
      '/api/admin':{users:[{id:'1',name:'Alex'}],logins:1,categories:['Tops'],styles:['Formal']},
      '/api/wardrobe':{items}, '/api/looks':{looks:[]},
      '/api/catalog':{categories:['Tops'],styles:['Casual']},
      '/api/recommendations':{looks:[{ids:['Shirt','Jeans','Boots'],explanation:'Test look'}]}
    };
    await page.route('**/*',route=>{
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin!=='https://local.test') return route.abort();
      if (path==='/config.js') return route.fulfill({contentType:'text/javascript',body:'window.NARNIA={api:"/api"}'});
      if (req.method()==='POST') writes.push(req.postDataJSON());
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

    await page.goto('https://local.test/pages/my-closet.html');
    const lastItem = page.locator('.grid .details').last();
    await lastItem.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await lastItem.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const offset = await page.evaluate(()=>scrollY);
    assert.ok(offset>0);
    await lastItem.click();
    const details = page.locator('#details[open]');
    assert.equal(await details.locator('#name').textContent(),'Shades');
    assert.equal(await page.evaluate(()=>scrollY),offset);
    assert.ok(await details.evaluate(el=>{
      const rect = el.getBoundingClientRect();
      return rect.top>=0 && rect.bottom<=innerHeight;
    }), 'Item details should open inside the mobile viewport');
    await details.locator('.close').click();
    assert.equal(await page.evaluate(()=>scrollY),offset);

    await page.goto('https://local.test/pages/recommendation.html');
    for (const key of ['occasion','weather']) await page.locator('label:has([name='+key+'])').first().click();
    await page.click('.recommendation .button');
    const editor=page.locator('#look-editor');
    const start=async mode=>{
      await page.click('#edit-look');
      await editor.locator('[data-action='+mode+']').click();
    };
    const pick=name=>editor.getByText(name,{exact:true}).click();
    const pieces=()=>page.locator('.outfit img').evaluateAll(images=>images.map(img=>img.alt));
    for (const cancel of [true,false]) {
      await start('change');
      await pick('Shirt');
      await editor.getByText('Choose a replacement').waitFor();
      if (cancel) await page.keyboard.press('Escape');
      else await pick('Sweater');
      await editor.waitFor({state:'hidden'});
      assert.equal(await page.locator('.outfit img').first().getAttribute('alt'),cancel?'Shirt':'Sweater');
    }
    for (const name of ['Jacket','Scarf','Hat']) {
      await start('add');
      if(name==='Hat') assert.equal(await editor.getByText('Shawl').count(),0);
      await pick(name);
    }
    assert.deepEqual(await pieces(),['Sweater','Jacket','Jeans','Scarf','Hat','Boots']);
    await page.click('#edit-look');
    assert.ok(await editor.locator('[data-action=add]').isDisabled());
    await editor.locator('[data-action=change]').click();
    await pick('Jacket');
    await pick('Coat');
    await start('remove');
    assert.equal(await editor.getByText('Boots').count(),0);
    await pick('Coat');
    await start('add');
    assert.equal(await editor.getByText('Belt').count(),0);
    await pick('Back');
    await editor.locator('[data-action=remove]').click();
    await pick('Scarf');
    await start('add');
    await pick('Shades');
    assert.deepEqual(await pieces(),['Sweater','Jeans','Hat','Shades','Boots']);
    assert.equal(writes.length,1,'Editing should send no additional requests');
    assert.deepEqual(errors,[]);
    console.log('Mobile admin and outfit popup checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
