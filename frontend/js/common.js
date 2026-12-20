const $ = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const page = location.pathname.split('/').pop().split('.')[0] || 'index';
const cfg = window.NARNIA;
const inlineNotice = $('.item-form .photo [role=alert], .auth .auth-notice');
const notice = inlineNotice || document.createElement('p');
if (!inlineNotice) notice.setAttribute('role', 'status');
function message(text, kind='status') {
  if (!inlineNotice) ($('dialog[open]') || $('main')).prepend(notice);
  notice.textContent = text;
  notice.dataset.kind = kind;
  if (!inlineNotice || notice.classList.contains('auth-notice')) notice.hidden = !text;
}
function action(button, fn) {
  button.removeAttribute('disabled');
  button.onclick = async e => {
    e.preventDefault();
    if (button.busy) return;
    button.busy = true;
    message('Please wait…');
    try {
      await fn();
      if (notice.textContent === 'Please wait…') message('');
    } catch (e) { message(e.message, 'error'); }
    finally { button.busy = false; }
  };
}
async function cognito(operation, data) {
  if (!cfg) throw Error('Missing site configuration.');
  const response = await fetch('https://cognito-idp.' + cfg.region + '.amazonaws.com/', {
    method:'POST', headers:{'Content-Type':'application/x-amz-json-1.1',
      'X-Amz-Target':'AWSCognitoIdentityProviderService.' + operation},
    body:JSON.stringify({ClientId:cfg.clientId, ...data})
  });
  const result = await response.json();
  if (!response.ok) {
    const error = Error(result.message || 'Authentication failed.');
    error.name = (result.__type || result.code || 'Error').split('#').pop();
    throw error;
  }
  return result;
}
window.addEventListener('pageshow',event=>{
  if (event.persisted && !document.body.classList.contains('auth')) location.reload();
});
function logout() {
  sessionStorage.removeItem('idToken');
  location.replace('../index.html');
}
async function api(path, method='GET', body) {
  if (!cfg) throw Error('Missing site configuration.');
  const response = await fetch(cfg.api + path, {
    method, headers:{Authorization:'Bearer ' + sessionStorage.idToken,'Content-Type':'application/json'},
    body:JSON.stringify(body)
  });
  if (response.status === 401) logout();
  const data = await response.json();
  if (!response.ok) throw Error(data.error || data.message || 'Request failed.');
  return data;
}
all('.close').forEach(b => b.onclick = () => b.closest('dialog').close());
if (!document.body.classList.contains('auth')) {
  if (!sessionStorage.idToken) logout();
  all('a[href="../index.html"]').forEach(b => action(b,logout));
  message('Loading…');
  const main = $('main');
  main.hidden = false;
  if (inlineNotice) $('.item-form').inert = true;
  else all(':scope > *', main).filter(x=>x!==notice).forEach(x=>x.style.visibility='hidden');
  window.addEventListener('DOMContentLoaded', async () => {
    try {
      const extra = {'my-closet':'/catalog', 'add-item':'/catalog', recommendation:'/looks',
        favorites:'/favorites', history:'/history', statistics:'/statistics'}[page];
      const data = await api(page==='admin'?'/admin':'/wardrobe');
      if (extra) Object.assign(data, await api(extra));
      if (data.looks) {
        const owned = new Set(data.items.map(item=>item.id));
        data.looks = data.looks.filter(look=>look.ids.every(id=>owned.has(id)));
      }
      message('');
      if ($('.profile')) $('.profile').firstChild.textContent = data.name || 'User';
      await render(data);
      if (inlineNotice) $('.item-form').inert = false;
      all(':scope > *',main).forEach(x=>x.style.visibility='');
    } catch (e) { message(e.message); }
  });
}
const selected = new URLSearchParams(location.search).get('item');
function photo(item) {
  return Object.assign(new Image(),{src:item.image,alt:item.name});
}
function favorite(card,item) {
  const heart = $('.heart',card);
  heart.setAttribute('aria-pressed',String(!!item.favorite));
  action(heart,async()=>{
    await api('/items/'+item.id,'PATCH',{favorite:!item.favorite});
    item.favorite = !item.favorite;
    heart.setAttribute('aria-pressed',String(item.favorite));
    if (page==='favorites') location.reload();
  });
}
function outfit(card,look,items) {
  const pieces = look.ids.map(id=>items.find(i=>i.id===id));
  $('.outfit',card).replaceChildren(...pieces.map(photo));
  if ($('.caption',card)) $('.caption',card).textContent = pieces.map(i=>i.name).join(' · ');
  for (const [selector,field] of [['.heart','favorite'],['.worn','worn']]) {
    const button = $(selector,card);
    if (!button) continue;
    const pressed = () => field==='favorite'?!!look.favorite:!!look.dates?.includes(new Date().toISOString().slice(0,10));
    const update = () => button.setAttribute('aria-pressed',String(pressed()));
    update();
    action(button,async()=>{
      Object.assign(look,await api(field==='worn'?'/history':'/looks','POST',{ids:look.ids,occasion:look.occasion,[field]:!pressed()}));
      update();
      if (page==='favorites' && !look.favorite) location.reload();
    });
  }
}
function fillList(root,rows,draw) {
  root.replaceChildren();
  if (!rows.length) root.textContent = 'Nothing here yet.';
  rows.forEach(row=>root.append(draw(row)));
}
