function render({items,categories,styles}) {
  if (sessionStorage.getItem('originalSaved')) {
    sessionStorage.removeItem('originalSaved');
    message('Item saved with your original photo. Product image generation was unavailable.', 'Item saved');
  } else if (sessionStorage.getItem('itemSaved')) {
    message(sessionStorage.getItem('itemSaved'), 'Item saved');
    sessionStorage.removeItem('itemSaved');
  }
  const details = $('#details'), editor = $('#item-editor'), deletion = $('#delete-item');
  const grid = $('.grid'), template = $('.product'), look = $('#look');
  const fields = ['name','category','color','style','season'];
  const inputs = itemFields(editor, {categories,styles});
  editor.noValidate = true;
  let active;
  grid.replaceChildren();
  $('#empty-closet').hidden = !!items.length;
  function edit(enabled) {
    editor.hidden = !enabled;
    $('#edit-item').hidden = $('dl',details).hidden = $('img',details).hidden = enabled;
    for (const field of fields) {
      $('#' + field,details).textContent = active[field];
    }
    if (enabled) {
      inputs.load(active);
      editor.elements.namedItem('name').focus();
    }
  }
  $('#edit-item').onclick = () => edit(true);
  $('#cancel-edit').onclick = () => edit(false);
  editor.onsubmit = async event => {
    event.preventDefault();
    try {
      await api('/items/'+active.id,'PATCH',inputs.read());
      location.reload();
    } catch(e) { message(e.message); }
  };
  action($('#confirm-delete'),async()=>{
    await api('/items/'+active.id,'DELETE');
    location.reload();
  });
  for (const item of items) {
    const card = template.cloneNode(true);
    card.dataset.category = item.category;
    $('.caption',card).textContent = item.name;
    $('img',card).replaceWith(photo(item));
    favorite(card,item);
    const trash = $('#trash').content.firstElementChild.cloneNode(true);
    $('.details',card).before(trash);
    trash.setAttribute('aria-label','Delete '+item.name);
    trash.onclick = () => {
      active = item;
      $('p',deletion).textContent = 'Remove '+item.name+' and related looks and history?';
      deletion.showModal();
    };
    $('.details',card).onclick = () => {
      active = item;
      $('img',details).replaceWith(photo(item));
      edit(false);
      details.showModal();
    };
    grid.append(card);
  }
  const filters = $('.choices');
  filters.replaceChildren();
  for (const value of new Set(['All',...categories,...items.map(i=>i.category)])) {
    const label = document.createElement('label');
    label.className = 'chip';
    const input = Object.assign(document.createElement('input'),{type:'radio',name:'category',value});
    input.onchange = () => all('.product',grid).forEach(card=>{
      card.hidden = value!=='All' && card.dataset.category!==value;
    });
    label.append(input,value);
    filters.append(label);
  }
  $('#build').onclick = () => look.showModal();
  const accessory = $('[data-slot=accessories]',look);
  const layer = accessory.cloneNode(true);
  layer.dataset.slot = 'layer';
  all('span',layer).forEach(span=>span.lastChild.textContent=span.lastChild.textContent.replace('Accessories','Outerwear'));
  $('[data-slot=bottoms]',look).before(layer);
  const accessories = new Map();
  $('span[hidden]',accessory).lastChild.textContent = ' Edit Accessories';
  for (const slot of all('.slot')) {
    const choose = $('.choose',slot), options = $('.options',slot);
    options.replaceChildren();
    function toggle(open) {
      options.hidden = !open;
      choose.setAttribute('aria-expanded',String(open));
    }
    choose.onclick = () => toggle(options.hidden);
    if (slot===accessory) {
      const available = items.filter(item=>accessoryRoles.has(clothingRole(item)));
      const hint = document.createElement('p');
      hint.textContent = available.length ? 'Choose up to two different types. Tap a selected item to remove it.' : 'No accessories available.';
      options.append(hint);
      function refresh() {
        all('img',choose).forEach(img=>img.remove());
        choose.prepend(...Array.from(accessories.values(),photo));
        all('span',choose).forEach((s,i)=>s.hidden=i===0 ? accessories.size>0 : !accessories.size);
        all('button',options).forEach((button,i)=>{
          const item = available[i], role = clothingRole(item);
          button.setAttribute('aria-pressed',String(accessories.get(role)===item));
          button.disabled = accessories.size===2 && !accessories.has(role);
        });
      }
      for (const item of available) {
        const role = clothingRole(item);
        const button = document.createElement('button');
        button.append(photo(item),item.name);
        button.onclick = ()=>{
          if (accessories.get(role)===item) accessories.delete(role);
          else accessories.set(role,item);
          refresh();
        };
        options.append(button);
        if (item.id===selected) accessories.set(role,item);
      }
      refresh();
      continue;
    }
    const clear = document.createElement('button');
    clear.textContent = 'Remove from look';
    clear.hidden = true;
    clear.onclick = ()=>{
      $('img',choose)?.remove();
      delete choose.dataset.id;
      delete choose.dataset.role;
      all('span',choose).forEach((s,i)=>s.hidden=i!==0);
      clear.hidden = true;
      toggle(false);
    };
    slot.append(clear);
    for (const item of items) {
      const role = clothingRole(item);
      if (accessoryRoles.has(role)) continue;
      const type = ({bottom:'bottoms',shoes:'shoes',layer:'layer'})[role] || 'tops';
      if (type!==slot.dataset.slot) continue;
      const button = document.createElement('button');
      button.append(photo(item),item.name);
      button.onclick = () => {
        $('img',choose)?.remove();
        choose.prepend(photo(item));
        choose.dataset.id = item.id;
        choose.dataset.role = role;
        clear.hidden = false;
        all('span',choose).forEach((s,i)=>s.hidden=i===0);
        toggle(false);
      };
      options.append(button);
      if (item.id===selected) button.click();
    }
    if (!options.childElementCount) options.textContent = 'No items available.';
  }
  action($('#look > .button'),async()=>{
    const ids = all('.choose[data-id]').map(b=>b.dataset.id);
    ids.push(...Array.from(accessories.values(),item=>item.id));
    await api('/looks','POST',{ids,favorite:true,occasion:'Casual'});
    location.assign('favorites.html');
  });
  if (location.hash==='#look') look.showModal();
}
