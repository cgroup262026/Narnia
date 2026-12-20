const fields = all('input,select');
fields.forEach(field => field.required = true);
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
function requireEmailDelivery(result) {
  const delivery = result?.CodeDeliveryDetails;
  if (delivery?.DeliveryMedium!=='EMAIL' || !delivery.Destination) {
    throw Error('The email service did not confirm a verification code request. Please try again, or select Verify your email on the login page to request a code.');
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
action($('.button'), async () => {
  if (fields.some(field=>!field.reportValidity())) return;
  const values = fields.map(f=>f.value);
  const [first,last,gender,birthdate,email,password,repeat] = values;
  if (page==='index') return signIn(first,last);
  if (page==='forgot-password') {
    await cognito('ForgotPassword',{Username:first});
    sessionStorage.resetEmail = first;
    location.assign('reset-password.html');
    return;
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
  } else {
    if (values.at(-1)!==values.at(-2)) throw Error('Passwords do not match.');
    await cognito('ConfirmForgotPassword',{Username:sessionStorage.resetEmail,ConfirmationCode:first,Password:last});
    sessionStorage.removeItem('resetEmail');
    logout();
  }
});
if (page==='verify-email') {
  const email = $('[type=email]');
  email.value = sessionStorage.pendingConfirmationEmail || '';
  email.oninput = () => {
    sessionStorage.pendingConfirmationEmail = email.value.trim();
  };
  $('form').onsubmit = $('.button').onclick;
  action($('#resend-code'),async()=>{
    if (!email.reportValidity()) return;
    const Username = email.value.trim();
    sessionStorage.pendingConfirmationEmail = Username;
    await resendConfirmation(Username);
    message('A new code has been sent. Enter the latest code from your email.');
  });
}
if (page==='index') {
  $('[type=email]').value = sessionStorage.verifiedEmail || sessionStorage.pendingConfirmationEmail || '';
  if (sessionStorage.verifiedEmail) {
    message('Email verified. Log in with the password you chose when you registered.');
    sessionStorage.removeItem('verifiedEmail');
  }
}
if (page==='reset-password') action($('button'),async()=>{
  await cognito('ForgotPassword',{Username:sessionStorage.resetEmail});
  message('Code sent.');
});
