// Run via check-integration.py. Execute the real page scripts against local HTTP.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {JSDOM,VirtualConsole} = require('jsdom');
const root = 'http://127.0.0.1:'+Number(process.argv[2]);
const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
let win, upload;
const errors=[];
const $ = selector=>win.document.querySelector(selector);
async function openPage(page,user='one'){
  win?.close();
  const file='pages/'+page+'.html';
  const vc=new VirtualConsole();
  vc.on('jsdomError',err=>{if(!err.message.includes('navigation')) errors.push(err.message)});
  const dom=new JSDOM(fs.readFileSync('frontend/'+file,'utf8'),{
    url:root+'/'+file,runScripts:'outside-only',virtualConsole:vc
  });
  const w=win=dom.window;
  w.matchMedia=()=>({addEventListener(){}});
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.URL.createObjectURL=()=> 'blob:local-test';
  w.URL.revokeObjectURL=()=>{};
  w.sessionStorage.idToken=user;
  w.NARNIA={api:root};
  w.fetch=async(url,opts)=>{
    if(url===upload){
      const form=new FormData();
      for(const [key,value] of opts.body){
        if(key!=='file') form.append(key,value);
        else {
          const reader=new w.FileReader();
          const data=await new Promise((resolve,reject)=>{
            reader.onload=()=>resolve(reader.result);
            reader.onerror=reject;
            reader.readAsArrayBuffer(value);
          });
          form.append(key,new Blob([data],{type:value.type}),value.name);
        }
      }
      return fetch(root+'/mock-s3',{method:opts.method,body:form});
    }
    assert.ok(url.startsWith(root+'/'));
    const res=await fetch(url,opts);
    if(url===root+'/uploads') upload=(await res.clone().json()).url;
    return res;
  };
  for(const script of w.document.scripts){
    const path=new URL(script.src).pathname;
    if(path!=='/config.js') vm.runInContext(fs.readFileSync('frontend'+path,'utf8'),dom.getInternalVMContext(),{filename:path});
  }
  for(let i=0;i<200 && $('[role=status],[role=alert]')?.textContent.includes('Loading');i++) await pause(15);
  assert.equal($('[role=status],[role=alert]')?.textContent.trim()||'','');
  assert.deepEqual(errors,[]);
}
async function click(selector){
  await $(selector).onclick({preventDefault(){}});
  assert.deepEqual(errors,[]);
}
async function add(name,category,file){
  await openPage('add-item');
  $('input[type=text]').value=name;
  $('select').value=category;
  win.document.querySelectorAll('select')[1].value='Casual';
  $('[name=color][value=Blue]').checked=true;
  $('[value=Winter]').checked=true;
  const input=$('[type=file]');
  const bytes=Uint8Array.from(fs.readFileSync('frontend/assets/images/clothing/'+file));
  const image=new win.File([bytes],file,{type:'image/png'});
  Object.defineProperty(input,'files',{value:[image]});
  // jsdom lacks image decoding. Real conversion is covered in the browser tests.
  image.arrayBuffer=async()=>bytes.buffer;
  image.slice=(start,end)=>({arrayBuffer:async()=>bytes.buffer.slice(start,end)});
  Object.defineProperty(win.HTMLImageElement.prototype,'naturalWidth',{value:640});
  Object.defineProperty(win.HTMLImageElement.prototype,'naturalHeight',{value:640});
  win.HTMLImageElement.prototype.decode=async()=>{};
  input.dispatchEvent(new win.Event('change'));
  for (let i=0;i<100 && !$('dialog').open;i++) await pause(10);
  assert.ok($('dialog').open, $('.narnia-popup p')?.textContent || 'No preview');
  $('#approve').click();
  win.setTimeout=fn=>fn();
  await click('a.button[href="my-closet.html"]');
  assert.equal(win.sessionStorage.originalSaved,'yes',$('[role=alert]').textContent);
}
(async()=>{
  await add('My tee','Tops','tee.png');
  await add('My jeans','Bottoms','jeans.png');
  await openPage('my-closet','two');
  assert.equal(win.document.querySelectorAll('.grid .product').length,0);
  await openPage('my-closet');
  assert.equal(win.document.querySelectorAll('.grid .product').length,2);
  assert.match($('.grid').textContent,/My jeans/);
  await click('.grid .product .heart');
  await openPage('my-closet');
  assert.equal($('.grid .product .heart').getAttribute('aria-pressed'),'true');
  await click('.grid .product .details');
  assert.equal($('#details #season').textContent,'Winter');
  await openPage('recommendation');
  await click('.recommendation .button');
  assert.equal($('#explanation').textContent,'Test outfit',$('[role=status]').textContent);
  await click('.example .heart');
  await click('.example .worn');
  await openPage('favorites');
  assert.match($('.saved-note').textContent,/Test outfit/);
  assert.equal(win.document.querySelectorAll('#looks .product').length,1);
  await openPage('statistics');
  assert.deepEqual([...win.document.querySelectorAll('.summary strong')].map(el=>el.textContent),['2','1','1']);
  await openPage('history');
  assert.match($('.saved-note').textContent,/Test outfit/);
  assert.equal(win.document.querySelectorAll('.grid .product').length,1);
  await openPage('my-closet');
  $('[aria-label="Delete My jeans"]').click();
  await click('#confirm-delete');
  await openPage('my-closet');
  assert.equal(win.document.querySelectorAll('.grid .product').length,1);
  assert.match($('.grid').textContent,/My tee/);
  await openPage('history');
  assert.equal(win.document.querySelectorAll('.grid .product').length,0);
  console.log('Frontend -> local HTTP -> Python integration OK');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>win?.close());
