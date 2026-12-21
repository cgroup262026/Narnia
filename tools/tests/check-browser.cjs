// Run with check-integration.py --browser. Only the two ephemeral localhost servers receive traffic.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const [site,api]=process.argv.slice(2);
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const p=await browser.newPage({viewport:{width:1366,height:820}});
    p.setDefaultTimeout(9000);
    const errors=[];
    p.on('dialog',d=>{errors.push('Unexpected native dialog: '+d.type());return d.dismiss()});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,160))});
    await p.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===site||url.origin===api)return route.continue();
      if(url.host==='cognito-idp.test.amazonaws.com')return route.fulfill({
        headers:{'Access-Control-Allow-Origin':site},
        json:{AuthenticationResult:{IdToken:'one'}}
      });
      return route.abort();
    });
    const go=async name=>{
      await p.goto(site+'/pages/'+name+'.html');
      await p.waitForFunction(()=>!document.querySelector('[role=status],[role=alert]')?.textContent.includes('Loading'));
    };
    await p.goto(site);
    await p.click('.button');
    await p.waitForSelector('.narnia-popup[open]');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.narnia-popup',{state:'detached'});
    assert.ok(await p.locator('[type=email]').evaluate(el=>document.activeElement===el));
    await p.fill('[type=email]','demo@example.com');
    await p.fill('[type=password]','TestOnly123!');
    await p.click('.button');
    await p.waitForURL('**/home.html');
    await p.waitForSelector('#empty:visible');
    // Routing can bypass Chromium preflight. The remaining traffic is local.
    await p.unrouteAll();
    const denied = await p.evaluate(async api=>{
      try {
        await fetch(api+'/wardrobe',{headers:{'X-Not-Allowed':'test'}});
        return false;
      } catch {return true}
    },api);
    assert.ok(denied,'Browser must reject an unlisted CORS header');
    for(const [name,category,file] of [['Shirt','Tops','tee'],['Jeans','Bottoms','jeans']]){
      await go('add-item');
      await p.fill('input[type=text]',name);
      await p.locator('select').first().selectOption(category);
      await p.locator('select').last().selectOption('Casual');
      await p.click('[value=Blue]');
      await p.locator('label').filter({has:p.locator('[value=Winter]')}).click();
      await p.setInputFiles('[type=file]','frontend/assets/images/clothing/'+file+'.png');
      assert.ok(await p.locator('#ai-tools').isHidden());
      await p.click('#approve');
      if(file==='tee') {
        await p.locator('select').first().evaluate(el=>el.selectedIndex=0);
        await p.fill('[name=name]','');
        await p.click('#autofill');
        await p.fill('[name=name]','My own name');
        await p.waitForSelector('#autofill:enabled');
        assert.equal(await p.inputValue('[name=name]'),'My own name');
        assert.equal(await p.inputValue('[name=category]'),'Tops');
        assert.equal(await p.inputValue('[name=style]'),'Casual');
        assert.equal(await p.inputValue('[name=color]:checked'),'Blue');
        assert.deepEqual(await p.locator('[name=season]:checked').evaluateAll(list=>list.map(el=>el.value)),['Winter']);
        await p.fill('[name=name]','');
        await p.click('#autofill');
        await p.waitForSelector('#autofill:enabled');
        assert.equal(await p.inputValue('[name=name]'),'Blue Tee');
        await p.fill('[name=name]',name);
        await p.click('#clear-suggestions');
        assert.equal(await p.inputValue('[name=name]'),name);
        assert.equal(await p.inputValue('[name=category]'),'');
        assert.equal(await p.inputValue('[name=color]:checked'),'Blue');
        await p.locator('select').first().selectOption(category);
      }
      await p.click('a.button[href="my-closet.html"]');
      await p.waitForURL('**/my-closet.html',{timeout:14000});
      await p.click('.narnia-popup .button');
      await p.waitForFunction(()=>document.querySelector('.grid .product img')?.naturalWidth>0);
    }
    assert.equal(await p.locator('.grid .product').count(),2);
    await p.locator('.grid .heart').first().click();
    await p.waitForSelector('.grid .heart[aria-pressed=true]');
    await p.reload();
    await p.waitForSelector('.grid .heart[aria-pressed=true]');
    await p.locator('.grid .product').filter({hasText:'Shirt'}).locator('.details').click();
    await p.click('#edit-item');
    const name=p.locator('#item-editor [name=name]');
    assert.equal(await name.getAttribute('maxlength'),'80');
    await name.fill('Blue shirt');
    await p.click('#item-editor .button:not(#cancel-edit)');
    await p.locator('.grid .product').filter({hasText:'Blue shirt'}).waitFor();
    await go('recommendation');
    for(const key of ['occasion','weather']) {
      await p.locator('label').filter({has:p.locator('[name='+key+']')}).first().click();
      await p.click('.clear-choice:visible');
      assert.equal(await p.locator('[name='+key+']:checked').count(),0);
    }
    await p.click('.recommendation .button');
    await p.waitForSelector('.example .worn');
    assert.equal(await p.textContent('#explanation'),'Test outfit');
    assert.deepEqual(await p.locator('.outfit img').evaluateAll(imgs=>imgs.map(i=>i.alt)),['Blue shirt','Jeans']);
    await p.click('.example .worn');
    await p.waitForSelector('.example .worn[aria-pressed=true]');
    await p.setViewportSize({width:390,height:844});
    await go('history');
    await p.waitForSelector('.grid .product');
    await p.click('.saved-note summary');
    assert.match(await p.innerText('.saved-note'),/Test outfit/);
    await go('my-closet');
    await p.click('[aria-label="Delete Jeans"]');
    await p.click('#confirm-delete');
    await p.waitForFunction(()=>document.querySelectorAll('.grid .product').length===1 && document.querySelector('.grid').textContent.includes('Blue shirt'));
    assert.deepEqual(errors,[]);
    console.log('Edge local integration passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
