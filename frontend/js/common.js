const $ = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const page = location.pathname.split('/').pop().split('.')[0] || 'index';
const cfg = window.NARNIA;
const inlineNotice = $('.item-form .photo [role=alert], .auth .auth-notice');
const notice = inlineNotice || document.createElement('p');
if (!inlineNotice) notice.setAttribute('role', 'status');
function progress(text) {
  if (text && !inlineNotice) $('main').prepend(notice);
  notice.textContent = text;
  if (!inlineNotice || notice.classList.contains('auth-notice')) notice.hidden = !text;
}

// Each dialog owns its controls so closing a nested message preserves the editor.
function popup({title, text='', accept='OK', cancel=false, input, options, danger=false, focusAfter}) {
  const box = document.createElement('dialog');
  box.className = 'narnia-popup';
  box.setAttribute('aria-label', title);
  box.innerHTML = `
    <button type="button" class="close" aria-label="Close dialog">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/></svg>
    </button>
    <h2></h2><p></p>
    <form novalidate>
      <div class="popup-actions"><button type="submit" class="button"></button></div>
    </form>`;
  $('h2',box).textContent = title;
  const description = $('p',box);
  description.textContent = text;
  description.hidden = !text;
  if (text) {
    description.id = 'popup-description-' + all('.narnia-popup').length;
    box.setAttribute('aria-describedby', description.id);
    description.classList.toggle('multiline',text.includes('\n'));
  }
  const form = $('form',box), buttons = $('.popup-actions',box);
  const submit = $('.button',buttons);
  submit.textContent = accept;
  let field;
  if (input !== undefined || options) {
    field = document.createElement(options ? 'select' : 'input');
    field.setAttribute('aria-label',title);
    if (options) {
      for (const {id,name,color} of options) field.add(new Option([name,color].filter(Boolean).join(' · '),id));
    } else {
      field.value = input;
      field.placeholder = 'Enter name';
      field.oninput = () => { submit.disabled = !field.value.trim(); };
      field.oninput();
    }
    form.prepend(field);
  }
  let initial = field || submit;
  const dismiss = () => box.close();
  $('.close',box).onclick = dismiss;
  if (cancel) {
    const back = Object.assign(document.createElement('button'),{
      type:'button',className:'button secondary',textContent:'Cancel',onclick:dismiss
    });
    buttons.append(back);
    if (danger) initial = back;
  }
  initial.autofocus = true;
  return new Promise(resolve=>{
    let result = null;
    form.onsubmit = event=>{
      event.preventDefault();
      if (submit.disabled) return;
      result = field ? field.value.trim() : true;
      box.close();
    };
    box.onclose = ()=>{
      box.remove();
      focusAfter?.focus();
      resolve(result);
    };
    document.body.append(box);
    box.showModal();
    if (field && !options) field.select();
  });
}
function message(text, title='Something went wrong', focusAfter) {
  progress('');
  return popup({title,text,focusAfter});
}
function action(button, fn) {
  button.removeAttribute('disabled');
  button.onclick = async e => {
    e.preventDefault();
    if (button.busy) return;
    button.busy = true;
    button.setAttribute('aria-busy','true');
    try {
      await fn();
    } catch (e) { message(e.message); }
    finally { button.busy = false; button.removeAttribute('aria-busy'); }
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
  progress('Loading…');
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
      progress('');
      if ($('.profile')) $('.profile').firstChild.textContent = data.name || 'User';
      await render(data);
      if (inlineNotice) $('.item-form').inert = false;
      all(':scope > *',main).forEach(x=>x.style.visibility='');
    } catch (e) {
      progress('');
      if (await popup({title:'Couldn’t load this page',text:e.message,accept:'Try again'})) location.reload();
    }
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
const accessoryRoles = new Set(['bag','scarf','hat','belt','sunglasses']);
function clothingRole(item) {
  return item.role || ({Tops:'top', Sweaters:'top', Outerwear:'layer', Dresses:'full',
    Jumpsuits:'full', Bottoms:'bottom', Bags:'bag', Shoes:'shoes', Scarves:'scarf',
    Hats:'hat', Belts:'belt', Sunglasses:'sunglasses'})[item.category];
}
function outfit(card,look,items) {
  const rows = [[],[],[],[]];
  for (const id of look.ids) {
    const item = items.find(i=>i.id===id);
    const role = clothingRole(item);
    const row = role==='shoes' ? 3 : accessoryRoles.has(role) ? 2 : role==='bottom' ? 1 : 0;
    if (role==='layer' || accessoryRoles.has(role)) rows[row].push(item);
    else rows[row].unshift(item);
  }
  const accessories = rows[2];
  const firstRow = rows.findIndex((pieces,index)=>index!==2 && pieces.length);
  $('.outfit',card).replaceChildren(...rows.flatMap((pieces,index)=>{
    if (index===2 && firstRow!==-1) return [];
    if (!pieces.length) return [];
    const row = document.createElement('div');
    row.className = 'outfit-row';
    if (index===3) row.classList.add('footwear');
    row.append(...pieces.map(photo));
    if (index===firstRow && accessories.length) {
      row.classList.add('with-accessories');
      for (const item of accessories) {
        const image = photo(item);
        image.classList.add('accessory');
        row.append(image);
      }
    }
    return [row];
  }));
  const caption = $('.caption',card);
  if (caption) {
    caption.textContent = rows.flat().map(i=>i.name).join(' · ');
    if (look.explanation) {
      const note = document.createElement('details');
      note.className = 'saved-note';
      const title = document.createElement('summary');
      title.textContent = 'Stylist’s note';
      note.append(title, look.explanation);
      caption.before(note);
    }
  }
  for (const [selector,field] of [['.heart','favorite'],['.worn','worn']]) {
    const button = $(selector,card);
    if (!button) continue;
    const pressed = () => field==='favorite'?!!look.favorite:!!look.dates?.includes(new Date().toISOString().slice(0,10));
    const update = () => button.setAttribute('aria-pressed',String(pressed()));
    update();
    action(button,async()=>{
      const body = {ids:look.ids, occasion:look.occasion, [field]:!pressed()};
      if (look.explanation && body[field]) body.explanation = look.explanation;
      Object.assign(look,await api(field==='worn'?'/history':'/looks','POST',body));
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
