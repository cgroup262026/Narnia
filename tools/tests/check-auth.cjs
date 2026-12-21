const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {JSDOM,VirtualConsole} = require('jsdom');

const email = 'signup@example.com';
const password = 'Registration123!';
const failure = (type,message) => ({ok:false,data:{__type:'cognito#'+type,message}});
const emailCode = () => ({data:{CodeDeliveryDetails:{
  DeliveryMedium:'EMAIL',AttributeName:'email',Destination:'s***@e***.com'
}}});
const success = operation => ['SignUp','ResendConfirmationCode','ForgotPassword'].includes(operation) ? emailCode() : {};

function open(t,file,{storage={},respond=success}={}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError',error=>{
    if (!error.message.includes('navigation')) errors.push(error.message);
  });
  const dom = new JSDOM(fs.readFileSync('frontend/'+file,'utf8'),{
    url:'https://example.org/'+file,runScripts:'outside-only',virtualConsole
  });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal ??= function(){ this.open=true; };
  w.HTMLDialogElement.prototype.close ??= function(){
    this.open=false;
    this.dispatchEvent(new w.Event('close'));
  };
  const d = w.document;
  const calls = [];
  w.NARNIA = {region:'test',clientId:'test-client'};
  Object.assign(w.sessionStorage,storage);
  w.prompt = () => {throw Error('Email verification must not use a browser prompt');};
  w.fetch = async (url,init) => {
    assert.equal(url,'https://cognito-idp.test.amazonaws.com/');
    const operation = init.headers['X-Amz-Target'].split('.').pop();
    const body = JSON.parse(init.body);
    assert.equal(body.ClientId,'test-client');
    calls.push({operation,body});
    const result = await respond(operation,body);
    return {ok:result.ok!==false,json:async()=>result.data || {}};
  };
  for (const script of ['common','auth']) {
    vm.runInContext(fs.readFileSync('frontend/js/'+script+'.js','utf8'),dom.getInternalVMContext());
  }
  t.after(()=>{
    w.close();
    assert.deepEqual(errors,[]);
  });
  return {
    w,d,calls,
    click:selector=>d.querySelector(selector).onclick({preventDefault(){}}),
    message:()=>d.querySelector('dialog.narnia-popup[open] p')?.textContent || '',
    storage:()=>Object.fromEntries(Object.entries(w.sessionStorage))
  };
}

test('recovery stays on the email form without email delivery details',async t=>{
  const f=open(t,'pages/forgot-password.html',{respond:()=>({})});
  f.d.querySelector('main input').value=email;
  await f.click('main .button');
  assert.ok(!f.d.querySelector('#recovery').open);
  assert.match(f.message(),/reset code by email/);
});

test('reset code expires at 60 seconds, resend restarts it and only passwords remain on reset',async t=>{
  const f=open(t,'pages/forgot-password.html');
  let now=100000;
  f.w.Date.now=()=>now;
  f.d.querySelector('main input').value=email;
  await f.click('main .button');
  const dialog=f.d.querySelector('#recovery');
  assert.ok(dialog.open);
  const code=dialog.querySelector('input');
  const submit=value=>{
    code.value=value;
    dialog.querySelector('form').onsubmit({preventDefault(){}});
  };
  submit('12345a');
  assert.ok(dialog.open);
  now+=60000;
  submit('012345');
  assert.ok(code.disabled);
  assert.deepEqual(f.storage(),{});
  await f.click('#resend-code');
  assert.equal(code.value,'');
  assert.equal(code.disabled,false);
  assert.deepEqual(f.calls.map(c=>c.operation),['ForgotPassword','ForgotPassword']);
  now+=59000;
  submit('012345');
  assert.equal(dialog.open,false);
  const r=open(t,'pages/reset-password.html',{storage:f.storage()});
  assert.deepEqual(r.storage(),{});
  const inputs=[...r.d.querySelectorAll('input')];
  assert.deepEqual(inputs.map(i=>i.type),['password','password']);
  inputs[0].value=password;
  inputs[1].value=password+'x';
  await r.click('.button');
  assert.equal(r.calls.length,0);
  inputs[1].value=password;
  await r.click('.button');
  assert.deepEqual(r.calls,[{operation:'ConfirmForgotPassword',body:{
    ClientId:'test-client',Username:email,Password:password,ConfirmationCode:'012345'
  }}]);
});

test('a rejected reset code returns to the dialog without storing the password or code',async t=>{
  const deadline=Date.now()+30000;
  const r=open(t,'pages/reset-password.html',{
    storage:{passwordReset:JSON.stringify({email,deadline,code:'012345'})},
    respond:()=>failure('CodeMismatchException','Invalid code')
  });
  r.d.querySelectorAll('input').forEach(i=>i.value=password);
  await r.click('.button');
  assert.deepEqual(r.storage(),{resetRetry:JSON.stringify({email,deadline})});
  const f=open(t,'pages/forgot-password.html',{storage:r.storage()});
  assert.ok(f.d.querySelector('#recovery').open);
  assert.match(f.d.querySelector('#code-status').textContent,/Incorrect code/);
  assert.deepEqual(f.storage(),{});
});

function register(form) {
  const values = ['Ann','Example','Female','2000-01-01',email,password,password];
  [...form.d.querySelectorAll('input,select')].forEach((field,i)=>field.value=values[i]);
}

test('registration saves only the pending email and verification survives reopening',async t=>{
  const registration = open(t,'pages/register.html');
  register(registration);
  await registration.click('.button');
  assert.deepEqual(registration.calls.map(c=>c.operation),['SignUp']);
  assert.deepEqual(registration.storage(),{pendingConfirmationEmail:email});
  const verification = open(t,'pages/verify-email.html',{storage:registration.storage()});
  assert.equal(verification.d.querySelector('[name=email]').value,email);
  assert.equal(verification.d.querySelector('[name=code]').required,true);
  assert.deepEqual(verification.calls,[],'Opening or refreshing must not invalidate the emailed code');
  const reopened = open(t,'pages/verify-email.html',{storage:verification.storage()});
  assert.equal(reopened.d.querySelector('[name=email]').value,email);
  assert.deepEqual(reopened.calls,[]);
});

test('retrying registration for an existing account resends a code and resumes verification',async t=>{
  const form = open(t,'pages/register.html',{respond:operation=>operation==='SignUp'
    ? failure('UsernameExistsException','User already exists') : emailCode()});
  register(form);
  await form.click('.button');
  assert.deepEqual(form.calls.map(c=>c.operation),['SignUp','ResendConfirmationCode']);
  assert.equal(form.calls[1].body.Username,email);
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
  assert.equal(form.message(),'');
});

test('an already verified account gets login guidance instead of another registration',async t=>{
  const form = open(t,'pages/register.html',{respond:operation=>operation==='SignUp'
    ? failure('UsernameExistsException','User already exists')
    : failure('InvalidParameterException','User is already confirmed.')});
  register(form);
  await form.click('.button');
  assert.match(form.message(),/already verified.*Log in/);
  assert.deepEqual(form.storage(),{});
  assert.ok(form.d.querySelector('a[href="../index.html"]'));
});

test('other signup failures do not start email confirmation',async t=>{
  const form = open(t,'pages/register.html',{
    respond:()=>failure('InvalidPasswordException','Password does not meet policy')
  });
  register(form);
  await form.click('.button');
  assert.equal(form.message(),'Password does not meet policy');
  assert.deepEqual(form.calls.map(c=>c.operation),['SignUp']);
  assert.deepEqual(form.storage(),{});
});

test('an unconfirmed login resends and resumes verification using the service error type',async t=>{
  const form = open(t,'index.html',{respond:operation=>operation==='InitiateAuth'
    ? failure('UserNotConfirmedException','Confirmation required') : emailCode()});
  form.d.querySelector('[type=email]').value=email;
  form.d.querySelector('[type=password]').value=password;
  await form.click('.button');
  assert.deepEqual(form.calls.map(c=>c.operation),['InitiateAuth','ResendConfirmationCode']);
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
});

test('invalid login credentials do not resend verification codes',async t=>{
  const form = open(t,'index.html',{
    respond:()=>failure('NotAuthorizedException','Incorrect username or password.')
  });
  form.d.querySelector('[type=email]').value=email;
  form.d.querySelector('[type=password]').value=password;
  await form.click('.button');
  assert.equal(form.message(),'Incorrect username or password.');
  assert.deepEqual(form.calls.map(c=>c.operation),['InitiateAuth']);
});

for (const type of ['CodeMismatchException','ExpiredCodeException']) {
  test(type+' keeps verification available for retry',async t=>{
    let invalid = true;
    const form = open(t,'pages/verify-email.html',{
      storage:{pendingConfirmationEmail:email},
      respond:()=>invalid ? failure(type,'Try another code') : {}
    });
    form.d.querySelector('[name=code]').value='000000';
    await form.click('.button');
    assert.equal(form.message(),'Try another code');
    assert.equal(form.d.querySelector('[name=code]').value,'000000');
    assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
    invalid = false;
    form.d.querySelector('[name=code]').value=' 123456 ';
    await form.d.querySelector('form').onsubmit({preventDefault(){}});
    assert.equal(form.calls.at(-1).body.ConfirmationCode,'123456');
    assert.deepEqual(form.storage(),{verifiedEmail:email});
    const login = open(t,'index.html',{storage:form.storage()});
    assert.equal(login.d.querySelector('[type=email]').value,email);
    assert.match(login.message(),/Email verified.*Log in/);
    assert.equal(login.w.sessionStorage.getItem('verifiedEmail'),null);
    assert.equal(login.d.querySelector('[type=password]').value,'');
  });
}

test('resending needs only a valid email and never requires a code',async t=>{
  const form = open(t,'pages/verify-email.html');
  await form.click('#resend-code');
  assert.deepEqual(form.calls,[]);
  form.d.querySelector('.narnia-popup .close').click();
  assert.equal(form.d.querySelector('.narnia-popup'),null);
  const field = form.d.querySelector('[name=email]');
  field.value=email;
  field.dispatchEvent(new form.w.Event('input'));
  await form.click('#resend-code');
  assert.deepEqual(form.calls.map(c=>c.operation),['ResendConfirmationCode']);
  assert.equal(form.calls[0].body.Username,email);
  assert.equal(form.d.querySelector('[name=code]').value,'');
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
  assert.match(form.message(),/latest code/);
});

test('a resend failure preserves the email and permits retry with the existing code',async t=>{
  const form = open(t,'pages/verify-email.html',{
    storage:{pendingConfirmationEmail:email},
    respond:operation=>operation==='ResendConfirmationCode'
      ? failure('LimitExceededException','Try again later') : {}
  });
  await form.click('#resend-code');
  assert.equal(form.message(),'Try again later');
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
  form.d.querySelector('[name=code]').value='123456';
  await form.click('.button');
  assert.deepEqual(form.storage(),{verifiedEmail:email});
});

test('successful login clears pending verification and stores the returned token',async t=>{
  const form = open(t,'index.html',{
    storage:{pendingConfirmationEmail:email},
    respond:()=>({data:{AuthenticationResult:{IdToken:'test-token'}}})
  });
  form.d.querySelector('[type=password]').value=password;
  await form.click('.button');
  assert.deepEqual(form.storage(),{idToken:'test-token'});
});

for (const [value,missing] of [
  ['asdasd',[/at least 8/,/uppercase/,/number/,/special character/]],
  ['ASDASD1!',[/lowercase/]],
  ['asdasd1!',[/uppercase/]],
  ['Asdasdas!',[/number/]],
  ['Asdasd12',[/special character/]],
  ['Aa1!',[/at least 8/]],
  ['A'.repeat(254)+'a1!',[/no more than 256/]],
  ['Asdasd 1!',[/whitespace/]],
  ['Asdasd1\t!',[/whitespace/]],
  ['Asdasd1\ud83e\udd81',[/special character/]]
]) {
  test('an invalid password is blocked before signup ('+missing.map(String).join(', ')+')',async t=>{
    const form = open(t,'pages/register.html',{
      respond:()=>{throw Error('An invalid password must never reach Cognito');}
    });
    register(form);
    for (const field of form.d.querySelectorAll('[type=password]')) field.value=value;
    await form.click('.button');
    assert.deepEqual(form.calls,[]);
    assert.deepEqual(form.storage(),{});
    for (const pattern of missing) assert.match(form.message(),pattern);
    assert.ok(form.d.querySelector('dialog.narnia-popup[open]'));
    assert.equal(form.d.querySelector('#registration-message').hidden,true);
  });
}

test('a password mismatch stays on registration without a signup request',async t=>{
  const form = open(t,'pages/register.html');
  register(form);
  form.d.querySelectorAll('[type=password]')[1].value='Different123!';
  await form.click('.button');
  assert.match(form.message(),/Passwords do not match/);
  assert.deepEqual(form.calls,[]);
  assert.deepEqual(form.storage(),{});
});

test('a valid password at the minimum length requests an email code',async t=>{
  const form = open(t,'pages/register.html');
  register(form);
  for (const field of form.d.querySelectorAll('[type=password]')) field.value='Abcdef1!';
  await form.click('.button');
  assert.equal(form.calls[0].operation,'SignUp');
  assert.equal(form.calls[0].body.Password,'Abcdef1!');
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
});

for (const result of [{},{CodeDeliveryDetails:{DeliveryMedium:'SMS',Destination:'***1234'}},
  {CodeDeliveryDetails:{DeliveryMedium:'EMAIL'}}]) {
  test('signup does not open verification without an email code response '+JSON.stringify(result),async t=>{
    const form = open(t,'pages/register.html',{respond:()=>({data:result})});
    register(form);
    await form.click('.button');
    assert.match(form.message(),/did not confirm a verification code request/);
    assert.deepEqual(form.storage(),{});
  });
}

test('a failed code delivery leaves registration available to retry',async t=>{
  const form = open(t,'pages/register.html',{
    respond:()=>failure('CodeDeliveryFailureException','The verification email could not be sent.')
  });
  register(form);
  await form.click('.button');
  assert.equal(form.message(),'The verification email could not be sent.');
  assert.deepEqual(form.storage(),{});
});

test('a resend with no delivery details does not report that a code was sent',async t=>{
  const form = open(t,'pages/verify-email.html',{
    storage:{pendingConfirmationEmail:email},respond:()=>({})
  });
  await form.click('#resend-code');
  assert.match(form.message(),/did not confirm a verification code request/);
  assert.deepEqual(form.storage(),{pendingConfirmationEmail:email});
});

test('re-registering does not open verification when the code cannot be delivered',async t=>{
  const form = open(t,'pages/register.html',{respond:operation=>operation==='SignUp'
    ? failure('UsernameExistsException','User already exists')
    : failure('CodeDeliveryFailureException','The verification email could not be sent.')});
  register(form);
  await form.click('.button');
  assert.deepEqual(form.calls.map(c=>c.operation),['SignUp','ResendConfirmationCode']);
  assert.match(form.message(),/could not be sent/);
  assert.deepEqual(form.storage(),{});
});

test('the local demo refuses email flows and retains the sample login',async t=>{
  const form = open(t,'pages/register.html');
  form.w.eval(fs.readFileSync('tools/preview/demo.js','utf8'));
  const request = async operation => {
    const response = await form.w.fetch('https://cognito-idp.demo.amazonaws.com/',{
      headers:{'X-Amz-Target':'AWSCognitoIdentityProviderService.'+operation}
    });
    return {ok:response.ok,data:await response.json()};
  };
  for (const operation of ['SignUp','ResendConfirmationCode','ConfirmSignUp','ForgotPassword']) {
    const response = await request(operation);
    assert.equal(response.ok,false);
    assert.match(response.data.message,/local demo does not send email codes/);
    assert.equal(response.data.AuthenticationResult,undefined);
  }
  const login = await request('InitiateAuth');
  assert.equal(login.ok,true);
  assert.equal(login.data.AuthenticationResult.IdToken,'local-preview');
});
