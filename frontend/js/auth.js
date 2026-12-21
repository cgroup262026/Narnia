const fields = all('main input,main select');
fields.forEach(field => field.required = true);
fields.filter(field=>field.type==='password').forEach((input,index)=>{
  const label = input.closest('label');
  const wrapper = document.createElement('div');
  wrapper.className = 'password-field';
  label.before(wrapper);
  wrapper.append(label);
  input.id ||= 'auth-password-' + (index+1);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'password-toggle';
  toggle.setAttribute('aria-controls',input.id);
  toggle.setAttribute('aria-label','Show password');
  toggle.setAttribute('aria-pressed','false');
  toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="m3 3 18 18"/></svg>';
  toggle.onclick = () => {
    const visible = input.type==='password';
    input.type = visible?'text':'password';
    toggle.setAttribute('aria-label',visible?'Hide password':'Show password');
    toggle.setAttribute('aria-pressed',String(visible));
  };
  wrapper.append(toggle);
});
function passwordProblems(password) {
  const problems = [];
  if (password.length<8) problems.push('Use at least 8 characters.');
  if (password.length>256) problems.push('Use no more than 256 characters.');
  if (!/[a-z]/.test(password)) problems.push('Add a lowercase letter (a-z).');
  if (!/[A-Z]/.test(password)) problems.push('Add an uppercase letter (A-Z).');
  if (!/[0-9]/.test(password)) problems.push('Add a number (0-9).');
  if (!/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)) {
    problems.push('Add a special character, such as !, @, # or $.');
  }
  if (/\s/.test(password)) problems.push('Remove spaces and other whitespace.');
  return problems;
}
function requireEmailDelivery(result, recovery=false) {
  const delivery = result?.CodeDeliveryDetails;
  if (delivery?.DeliveryMedium!=='EMAIL' || !delivery.Destination) {
    if (recovery) throw Error('Unable to request a reset code by email. Check your email address and try again.');
    throw Error('The email service did not confirm a verification code request. Please try registering again with the same email, or log in to request a new code.');
  }
  return result;
}
function confirmEmail(Username) {
  sessionStorage.pendingConfirmationEmail = Username;
  location.assign(page==='index'?'pages/verify-email.html':'verify-email.html');
}
async function resendConfirmation(Username) {
  try {
    return requireEmailDelivery(await cognito('ResendConfirmationCode',{Username}));
  } catch (error) {
    if (error.name==='InvalidParameterException' && /already confirmed|already verified/i.test(error.message)) {
      throw Error('This email is already verified. Log in to continue, or reset your password.');
    }
    throw error;
  }
}
async function signIn(Username, PASSWORD) {
  let result;
  try {
    result = await cognito('InitiateAuth', {AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:Username,PASSWORD}});
  } catch (error) {
    if (error.name!=='UserNotConfirmedException') throw error;
    await resendConfirmation(Username);
    return confirmEmail(Username);
  }
  if (!result.AuthenticationResult) throw Error('Additional authentication required.');
  sessionStorage.idToken = result.AuthenticationResult.IdToken;
  if (sessionStorage.pendingConfirmationEmail===Username) sessionStorage.removeItem('pendingConfirmationEmail');
  location.assign(page==='index'?'pages/home.html':'home.html');
}
function invalidField(field) {
  if (field.checkValidity()) return false;
  const label = field.closest('label')?.firstChild.textContent.trim() || field.name || 'Field';
  message(field.validationMessage, 'Check your '+label.toLowerCase(), field);
  return true;
}
// Carry the code across one navigation only. Cognito verifies it with the new password.
const reset = page==='reset-password' ? JSON.parse(sessionStorage.getItem('passwordReset')) : null;
if (page==='reset-password') {
  sessionStorage.removeItem('passwordReset');
  if (!reset?.code || !reset.email) location.replace('forgot-password.html');
  window.addEventListener('pagehide',()=>{ if (reset) reset.code=''; });
  window.addEventListener('pageshow',event=>{
    if (event.persisted) location.replace('forgot-password.html');
  });
}
action($('.button'), async () => {
  if (fields.some(invalidField)) return;
  const values = fields.map(f=>f.value);
  const [first,last,gender,birthdate,email,password,repeat] = values;
  if (page==='index') return signIn(first,last);
  if (page==='forgot-password') {
    const address=first.trim();
    requireEmailDelivery(await cognito('ForgotPassword',{Username:address}),true);
    return showResetCode(address,Date.now()+60000);
  }
  if (page==='verify-email') {
    const Username = first.trim();
    sessionStorage.pendingConfirmationEmail = Username;
    await cognito('ConfirmSignUp',{Username,ConfirmationCode:last.trim()});
    sessionStorage.removeItem('pendingConfirmationEmail');
    sessionStorage.verifiedEmail = Username;
    location.assign('../index.html');
    return;
  }
  if (page==='register') {
    const problems = passwordProblems(password);
    if (password!==repeat) problems.push('Passwords do not match.');
    if (problems.length) throw Error('Please fix your password:\n' + problems.map(problem=>'\u2022 ' + problem).join('\n'));
    const Username = email.trim();
    let result;
    try {
      result = await cognito('SignUp',{Username,Password:password,
        UserAttributes:Object.entries({given_name:first,family_name:last,gender,birthdate,email:Username})
          .map(([Name,Value])=>({Name,Value}))});
    } catch (error) {
      if (error.name!=='UsernameExistsException') throw error;
      result = await resendConfirmation(Username);
    }
    requireEmailDelivery(result);
    confirmEmail(Username);
  } else if (page==='reset-password' && reset?.code) {
    if (first!==last) throw Error('Passwords do not match.');
    const problems = passwordProblems(first);
    if (problems.length) throw Error(problems.join('\n'));
    try {
      await cognito('ConfirmForgotPassword',{Username:reset.email,ConfirmationCode:reset.code,Password:first});
    } catch (error) {
      if (!['CodeMismatchException','ExpiredCodeException'].includes(error.name)) throw error;
      reset.code='';
      if (error.name==='ExpiredCodeException') reset.deadline=0;
      sessionStorage.setItem('resetRetry',JSON.stringify({email:reset.email,deadline:reset.deadline}));
      location.replace('forgot-password.html');
      return;
    }
    reset.code='';
    logout();
  }
});
if (page==='verify-email') {
  const email = $('[type=email]');
  email.value = sessionStorage.pendingConfirmationEmail || '';
  email.oninput = () => {
    sessionStorage.pendingConfirmationEmail = email.value.trim();
  };
  $('form').noValidate = true;
  $('form').onsubmit = $('.button').onclick;
  action($('#resend-code'),async()=>{
    if (invalidField(email)) return;
    const Username = email.value.trim();
    sessionStorage.pendingConfirmationEmail = Username;
    await resendConfirmation(Username);
    message('A new code has been sent. Enter the latest code from your email.', 'Check your email');
  });
}
if (page==='index') {
  $('[type=email]').value = sessionStorage.verifiedEmail || sessionStorage.pendingConfirmationEmail || '';
  if (sessionStorage.verifiedEmail) {
    message('Email verified. Log in with the password you chose when you registered.', 'You’re ready to log in');
    sessionStorage.removeItem('verifiedEmail');
  }
}
function showResetCode(email,deadline,retry=false) {
  const box = $('#recovery'), input = $('input',box), timer = $('#code-time');
  const submit = $('button[type=submit]',box), resend = $('#resend-code');
  const status = $('#code-status');
  function tick() {
    const seconds = Math.max(0,Math.ceil((deadline-Date.now())/1000));
    timer.textContent = seconds ? 'Time left: '+(seconds===60?'1:00':'0:'+String(seconds).padStart(2,'0')) : 'Time is up. Select Resend Code to try again.';
    input.disabled = !seconds || resend.disabled;
    submit.disabled = input.disabled || !input.validity.valid;
    if (!seconds) {
      clearInterval(interval);
      input.value='';
      status.hidden=true;
    }
  }
  let interval = setInterval(tick,1000);
  let active=true;
  box.onclose = ()=>{ active=false; clearInterval(interval); input.value=''; };
  status.hidden = !retry;
  status.textContent = 'Incorrect code. Check your email and try again.';
  input.value='';
  input.oninput=tick;
  $('form',box).onsubmit=event=>{
    event.preventDefault();
    tick();
    if (submit.disabled) return;
    sessionStorage.setItem('passwordReset',JSON.stringify({email,deadline,code:input.value}));
    box.close();
    location.assign('reset-password.html');
  };
  action(resend,async()=>{
    resend.disabled=true;
    tick();
    try {
      requireEmailDelivery(await cognito('ForgotPassword',{Username:email}),true);
    } finally {
      if (active && box.open) {
        resend.disabled=false;
        tick();
      }
    }
    if (!active || !box.open) return;
    clearInterval(interval);
    deadline=Date.now()+60000;
    input.value='';
    status.textContent='New code requested. Use the latest email.';
    status.hidden=false;
    interval=setInterval(tick,1000);
    tick();
    input.focus();
  });
  tick();
  box.showModal();
  (input.disabled ? resend : input).focus();
}
if (page==='forgot-password') {
  sessionStorage.removeItem('passwordReset');
  const retry = JSON.parse(sessionStorage.getItem('resetRetry'));
  sessionStorage.removeItem('resetRetry');
  if (retry) {
    fields[0].value=retry.email;
    showResetCode(retry.email,retry.deadline,true);
  }
}
