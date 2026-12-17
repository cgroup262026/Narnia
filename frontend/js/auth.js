const fields = all('input,select');
fields.forEach(field => field.required = true);
async function signIn(Username, PASSWORD) {
  let result;
  try {
    result = await cognito('InitiateAuth', {AuthFlow:'USER_PASSWORD_AUTH',AuthParameters:{USERNAME:Username,PASSWORD}});
  } catch (error) {
    if (!/not confirmed/i.test(error.message)) throw error;
    await cognito('ResendConfirmationCode',{Username});
    return confirmEmail(Username,PASSWORD);
  }
  if (!result.AuthenticationResult) throw Error('Additional authentication required.');
  sessionStorage.idToken = result.AuthenticationResult.IdToken;
  location.assign(page==='index'?'pages/home.html':'home.html');
}
async function confirmEmail(Username,password) {
  const ConfirmationCode = prompt('Enter the verification code sent by email');
  if (!ConfirmationCode) throw Error('Sign in again to receive a new code.');
  await cognito('ConfirmSignUp',{Username,ConfirmationCode});
  await signIn(Username,password);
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
  if (values.at(-1)!==values.at(-2)) throw Error('Passwords do not match.');
  if (page==='register') {
    await cognito('SignUp',{Username:email,Password:password,
      UserAttributes:Object.entries({given_name:first,family_name:last,gender,birthdate,email})
        .map(([Name,Value])=>({Name,Value}))});
    await confirmEmail(email,password);
  } else {
    await cognito('ConfirmForgotPassword',{Username:sessionStorage.resetEmail,ConfirmationCode:first,Password:last});
    sessionStorage.removeItem('resetEmail');
    logout();
  }
});
if (page==='reset-password') action($('button'),async()=>{
  await cognito('ForgotPassword',{Username:sessionStorage.resetEmail});
  message('Code sent.');
});
