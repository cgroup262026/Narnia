const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
async function check(file,empty) {
  const dom = new JSDOM(fs.readFileSync('frontend/'+file,'utf8'),{
    runScripts:'outside-only',url:'https://example.org/'+file
  });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal ??= function(){ this.open=true; };
  const d = w.document;
  w.matchMedia = ()=>({addEventListener(){}});
  w.sessionStorage.idToken='dummy';
  w.NARNIA = {api:'https://example.org'};
  const errors=[];
  if(file.includes('my-closet') && !empty) w.sessionStorage.originalSaved='yes';
  let loginBody;

  w.addEventListener('error',e=>errors.push(e.message));
  const ids = file.includes('statistics') ? ['A','B','C'] : ['A','B'];
  const items = empty?[]:ids.map(id=>({id,name:id,category:'Tops',favorite:true,image:'test.png'}));
  const periods = {
    'All Time':{counts:{A:2,B:1,C:1},wears:2},
    'Last Month':{counts:{},wears:0},
    'Last 3 Months':{counts:{A:1,B:1},wears:1}
  };
  const looks = empty?[]:[{ids:['A','B'],occasion:'Work',favorite:true,dates:['2026-01-10']}];
  w.fetch = async (url,init)=>{
    if(url.includes('cognito-idp')) {
      loginBody = JSON.parse(init.body);
      return {ok:false,json:async()=>({message:'Invalid credentials'})};
    }
    return url.endsWith('recommendations')?
    {ok:false,json:async()=>({error:'Model unavailable'})}:
    {ok:true,json:async()=>({items,looks,periods,favorites:0,name:'Ann',categories:['Tops'],styles:['Formal'],users:[{name:'Ann'}],logins:1})};
  };
  for(const script of d.scripts) {
    const path = new URL(script.src).pathname;
    if(path!=='/config.js') vm.runInContext(fs.readFileSync('frontend'+path,'utf8'),dom.getInternalVMContext(),{filename:path});
  }
  await new Promise(resolve=>setTimeout(resolve,25));
  const msg=()=>d.querySelector('dialog.narnia-popup[open]:last-child p')?.textContent ||
    d.querySelector('[role=status], .photo [role=alert]')?.textContent || '';
  if(file.includes('my-closet') && !empty) {
    assert.match(msg(),/original photo/);
    assert.equal(w.sessionStorage.getItem('originalSaved'),null);
  } else assert.equal(msg(),'',file+' '+msg());
  if(file==='index.html') {
    d.querySelector('[type=email]').value='example@example.com';
    d.querySelector('[type=password]').value='dummy';
    d.querySelector('.button').click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(loginBody.AuthFlow,'USER_PASSWORD_AUTH');
    assert.equal(msg(),'Invalid credentials');
  }
  if(file.includes('add-item')) {
    assert.deepEqual([...d.querySelector('main').children].map(el=>el.tagName),['DIV','DIV','DIALOG']);
    assert.equal(d.querySelectorAll('.palette input[type=radio]').length,14);
    assert.deepEqual([...d.querySelectorAll('[name=season]')].map(el=>el.value),['Summer','Spring','Winter','Fall']);
    assert.deepEqual([...d.querySelectorAll('main button, main a.button')].map(el=>el.textContent.trim() || el.getAttribute('aria-label')),
      ['Upload photo','Take a picture','Autofill with AI','i','Clear AI suggestions','Save Item','Clear','Close dialog','Approve','Retake picture']);
    const info=d.querySelector('#ai-info'), help=d.querySelector('#ai-help');
    assert.ok(help.hidden);
    info.click();
    assert.ok(!help.hidden && info.getAttribute('aria-expanded')==='true');
    info.click();
    assert.ok(help.hidden && info.getAttribute('aria-expanded')==='false');
    assert.ok(!d.querySelector('.save-item small'));
    const save=d.querySelector('a.button[href="my-closet.html"]');
    save.click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.match(msg(),/at least one season/);
    d.querySelector('input[type=text]').value='Shirt';
    for(const select of d.querySelectorAll('select')) select.selectedIndex=1;
    d.querySelector('[name=color][value=Blue]').checked=true;
    for(const season of ['Winter','Fall']) d.querySelector('[value='+season+']').checked=true;
    vm.runInContext("approved=new File(['abc'],'shirt.png',{type:'image/png'})",dom.getInternalVMContext());
    let sent;
    w.fetch=async(url,init)=>{
      sent=JSON.parse(init.body);
      return {ok:false,json:async()=>({error:'stop after metadata'})};
    };
    save.click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.deepEqual(sent,{name:'Shirt',color:'Blue',style:'Formal',category:'Tops',season:'Winter, Fall',type:'image/png'});
    w.URL.revokeObjectURL=()=>{};
    w.setTimeout=fn=>fn();
    const calls=[];
    w.fetch=async url=>{
      calls.push(url);
      return {ok:true,json:async()=>url.endsWith('/uploads')?
        {fields:{},url:'https://s3.example/upload',id:'job1'}:
        {state:'rejected',message:'Choose a different photo.'}};
    };
    await save.onclick({preventDefault(){}});
    assert.match(msg(),/different photo/);
    assert.equal(d.querySelector('input[type=text]').value,'Shirt');
    assert.equal(d.querySelectorAll('[name=season]:checked').length,2);
    assert.equal(d.querySelector('#accepted').hidden,true);
    await save.onclick({preventDefault(){}});
    assert.match(msg(),/approve a photo up to 10 MB/);
    assert.equal(calls.length,3);
    d.querySelector('#clear-item').click();
    assert.ok([...d.querySelectorAll('.item-form select, .item-form [name=name], .item-form output')].every(el=>!el.value));
    assert.equal(d.querySelectorAll('.item-form input:checked').length,0);
  }
  if(file.includes('my-closet')) assert.equal(d.querySelectorAll('.grid .product').length,items.length);
  if(file.includes('statistics')) {
    const rankings=()=>[...d.querySelectorAll('.columns section')].map(section=>
      [...section.querySelectorAll('.card strong')].map(el=>el.textContent));
    assert.deepEqual(rankings(),empty?[[],[]]:[['A','B','C'],[]]);
    if(!empty) {
      assert.deepEqual([...d.querySelectorAll('.columns .card p')].map(el=>el.textContent),['2 wears','1 wear','1 wear']);
      assert.match(d.querySelector('.ranking-empty').textContent,/already in Most Worn/);
      d.querySelector('[value="Last Month"]').click();
      assert.deepEqual(rankings(),[[],['C','B','A']]);
      d.querySelector('[value="Last 3 Months"]').click();
      assert.deepEqual(rankings(),[['A','B'],['C']]);
    }
  }
  if(file.includes('recommendation') && !empty) {
    d.querySelector('[name=occasion]').checked=true;
    d.querySelector('[name=weather]').checked=true;
    d.querySelector('.recommendation .button').click();
    await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(msg(),'Model unavailable');
    assert.ok(d.querySelector('#loading').hidden);
  }
  assert.deepEqual(errors,[],file+errors.join());
  w.close();
}
(async()=>{
  for(const file of ['index.html',...fs.readdirSync('frontend/pages').map(f=>'pages/'+f)]) {
    for(const empty of [true,false]) await check(file,empty);
  }
  console.log('All screens OK');
})();
