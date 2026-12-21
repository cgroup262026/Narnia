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
      '/api/statistics':{periods:{'All Time':{wears:1,counts:{Shirt:1}}},favorites:0},
      '/api/catalog':{categories:['Tops'],styles:['Casual']},
      '/api/recommendations':{looks:[
        {ids:['Shirt','Jeans','Boots'],explanation:'Test look'},
        {ids:['Shirt','Jacket','Jeans','Boots'],explanation:'Long styling advice. '.repeat(22)}
      ]}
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
    await page.click('#build');
    const builder = page.locator('#look');
    assert.equal(await builder.locator('.heart').count(),0);
    const accessories = builder.locator('[data-slot=accessories]');
    assert.equal(await accessories.count(),1);
    await accessories.locator('.choose').click();
    const selectExtra = name=>accessories.locator('.options').getByRole('button',{name:new RegExp(name)}).click();
    await selectExtra('Scarf');
    await selectExtra('Shawl');
    await selectExtra('Hat');
    assert.equal(await accessories.locator('.choose img').count(),2);
    assert.ok(await accessories.getByRole('button',{name:/Belt/}).isDisabled());
    await selectExtra('Hat');
    assert.equal(await accessories.locator('.choose img').count(),1);
    await page.keyboard.press('Escape');

    await page.goto('https://local.test/pages/statistics.html');
    await page.locator('.columns section').first().getByText('Style this item').click();
    await page.click('#us');
    await page.waitForURL('**/recommendation.html*');
    await page.locator('.outfit img[alt=Shirt]').waitFor();
    assert.deepEqual(writes,[{item:'Shirt'}]);
    await page.reload();
    await page.waitForSelector('.recommendation .button:enabled');
    assert.equal(writes.length,1,'Reload should not generate another look');
    writes.length=0;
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
    await start('add');
    assert.equal(await editor.getByText('Scarf').count(),0);
    await pick('Jacket');
    await page.click('#add-accessories');
    await pick('Shawl');
    await pick('Scarf');
    assert.equal(await editor.locator('[aria-pressed=true]').count(),1);
    await pick('Hat');
    assert.ok(await editor.getByRole('button',{name:'Belt'}).isDisabled());
    await page.click('#apply-accessories');
    assert.deepEqual(await pieces(),['Sweater','Jacket','Scarf','Hat','Jeans','Boots']);
    const checkCorners=async count=>{
      const row=page.locator('.outfit-row').first();
      assert.equal(await row.locator('.accessory').count(),count);
      const bounds=await row.boundingBox();
      const right=await row.locator('.accessory').first().boundingBox();
      const clothes=await row.locator('img:not(.accessory)').evaluateAll(imgs=>imgs.map(img=>img.getBoundingClientRect().toJSON()));
      assert.equal(right.y,bounds.y);
      assert.ok(right.x>=clothes.at(-1).right);
      if (count===2) {
        const left=await row.locator('.accessory').last().boundingBox();
        assert.equal(left.y,right.y);
        assert.ok(left.x+left.width<=clothes[0].left);
        assert.ok(Math.abs(left.x-bounds.x-(bounds.x+bounds.width-right.x-right.width))<1);
      }
    };
    await checkCorners(2);
    await page.click('#add-accessories');
    assert.match(await editor.locator('#edit-hint').textContent(),/already has two/);
    await page.keyboard.press('Escape');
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
    await checkCorners(1);
    await page.click('#add-accessories');
    assert.equal(await editor.getByText('Hat').count(),0);
    await pick('Shades');
    await page.click('#apply-accessories');
    assert.deepEqual(await pieces(),['Sweater','Hat','Shades','Jeans','Boots']);
    await checkCorners(2);
    await page.setViewportSize({width:1366,height:850});
    await checkCorners(2);
    const sizes=()=>page.locator('.recommendation > section, .stylist-note').evaluateAll(
      panels=>panels.map(panel=>[panel.offsetWidth,panel.offsetHeight]));
    for(const width of [1366,1024,390]){
      await page.setViewportSize({width,height:850});
      const before=await sizes();
      assert.equal(before.length,4);
      await page.click('[aria-label="Next look"]');
      assert.match(await page.locator('#explanation').textContent(),/Long styling/);
      assert.deepEqual(await sizes(),before,'Panel sizes changed at '+width);
      await page.click('[aria-label="Previous look"]');
      assert.deepEqual(await sizes(),before);
    }
    assert.equal(writes.length,1,'Editing should send no additional requests');
    assert.deepEqual(errors,[]);
    console.log('Mobile admin and outfit popup checks passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
