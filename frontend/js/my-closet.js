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
  const second = accessory.cloneNode(true);
  accessory.after(second);
  for (const slot of all('.slot')) {
    const choose = $('.choose',slot), options = $('.options',slot);
    options.replaceChildren();
    function toggle(open) {
      options.hidden = !open;
      choose.setAttribute('aria-expanded',String(open));
    }
    choose.onclick = () => toggle(options.hidden);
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
      const type = accessoryRoles.has(role) ? 'accessories' :
        ({bottom:'bottoms',shoes:'shoes',layer:'layer'})[role] || 'tops';
      if (type!==slot.dataset.slot) continue;
      const button = document.createElement('button');
      button.append(photo(item),item.name);
      button.onclick = () => {
        if (type==='accessories' && all('.choose',look).some(b=>b!==choose && b.dataset.role===role)) {
          message('Choose two different types of accessories.', 'Already in this look');
          return;
        }
        $('img',choose)?.remove();
        choose.prepend(photo(item));
        choose.dataset.id = item.id;
        choose.dataset.role = role;
        clear.hidden = false;
        all('span',choose).forEach((s,i)=>s.hidden=i===0);
        toggle(false);
      };
      options.append(button);
      if (item.id===selected && slot!==second) button.click();
    }
    if (!options.childElementCount) options.textContent = 'No items available.';
  }
  action($('#look button[disabled]'),async()=>{
    const ids = all('.choose[data-id]').map(b=>b.dataset.id);
    await api('/looks','POST',{ids,favorite:true,occasion:'Casual'});
    location.assign('favorites.html');
  });
  if (location.hash==='#look') look.showModal();
}
