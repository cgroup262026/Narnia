function render({items,looks}) {
  const [generate,again,edit,accessories] = all('button[disabled]');
  const card = $('.example'), pager = $('.pager');
  const explanation = $('#explanation');
  let choices = [], current = 0;
  card.hidden = pager.hidden = true;
  for (const clear of all('.clear-choice')) {
    const group = clear.closest('fieldset');
    group.onchange = ()=>{clear.hidden=false;};
    clear.onclick = ()=>{
      const checked = $(':checked',group);
      checked.checked = false;
      checked.focus();
      clear.hidden = true;
    };
  }
  function show(index) {
    current = (index+choices.length)%choices.length;
    const look = choices[current];
    outfit(card,look,items);
    explanation.scrollTop = 0;
    explanation.textContent = look.explanation || 'You styled this look yourself. The original note applied to the previous combination.';
    $('span',pager).textContent = 'Look '+(current+1)+' of '+choices.length;
    card.hidden = pager.hidden = again.disabled = edit.disabled = accessories.disabled = false;
  }
  pager.firstElementChild.onclick = ()=>show(current-1);
  pager.lastElementChild.onclick = ()=>show(current+1);
  async function request() {
    const occasion = $('[name=occasion]:checked')?.value;
    const weather = $('[name=weather]:checked')?.value;
    const styleChoice = $('[name=style]:checked');
    const style = styleChoice.value==='surprise' ? undefined : styleChoice.parentElement.textContent.trim();
    generate.disabled = again.disabled = edit.disabled = accessories.disabled = true;
    $('#loading').hidden = false;
    pager.hidden = card.hidden = true;
    explanation.textContent = 'Your stylist is putting the finishing touches on your look…';
    try {
      const data = await api('/recommendations','POST',{occasion,weather,style,item:selected});
      const label = occasion || 'Any occasion';
      choices = data.looks.map(l=>{
        const saved = looks.find(r=>r.occasion===label && r.ids.length===l.ids.length && r.ids.every(id=>l.ids.includes(id)));
        return {...saved,...l,occasion:label};
      });
      show(0);
    } catch(e) {
      explanation.textContent = 'No new look was created. Please try later.';
      throw e;
    } finally {
      generate.disabled = false;
      $('#loading').hidden = true;
    }
  }
  action(generate,request);
  action(again,request);
  function openEditor(addingAccessories) {
    const look = choices[current];
    const worn = look.ids.map(id=>items.find(item=>item.id===id));
    const roles = new Set(worn.map(clothingRole));
    const extras = worn.filter(item=>accessoryRoles.has(clothingRole(item)));
    const unused = items.filter(i=>!look.ids.includes(i.id) && clothingRole(i));
    const alternatives = item=>unused.filter(i=>clothingRole(i)===clothingRole(item));
    const editable = worn.filter(i=>i.id!==selected);
    const add = unused.filter(item=>clothingRole(item)==='layer' && !roles.has('layer'));
    const change = editable.filter(item=>alternatives(item).length);
    const remove = editable.filter(item=>clothingRole(item)==='layer' || extras.includes(item));

    const editor = $('#look-editor');
    const title = $('#edit-title'), hint = $('#edit-hint');
    const menu = $('.edit-menu',editor), options = $('.edit-options',editor), back = $('#edit-back');
    const confirm = $('#apply-accessories');
    confirm.hidden = true;
    function apply(ids) {
      const saved = looks.find(r=>r.occasion===look.occasion && r.ids.length===ids.length && r.ids.every(id=>ids.includes(id)));
      choices[current] = {...saved,ids,occasion:look.occasion};
      editor.close();
      show(current);
    }
    function choose(question, list, pick, previous=actions) {
      title.textContent = question;
      menu.hidden = true;
      hint.hidden = back.hidden = false;
      hint.textContent = 'Choose an item to continue.';
      back.onclick = previous;
      options.replaceChildren();
      for (const item of list) {
        const button = document.createElement('button');
        button.className = 'edit-option';
        const name = document.createElement('span'), detail = document.createElement('small');
        name.textContent = item.name;
        detail.textContent = [item.category,item.color].filter(Boolean).join(' · ');
        name.append(detail);
        const image = photo(item);
        image.alt = '';
        button.append(image,name);
        button.onclick = ()=>pick(item);
        options.append(button);
      }
      title.focus();
    }
    function changeItem() {
      choose('Change an Item',change,from=>{
        choose('Choose a replacement',alternatives(from),to=>{
          apply(look.ids.map(id=>id===from.id?to.id:id));
        },changeItem);
      });
    }
    function actions() {
      title.textContent = 'Edit Look';
      options.replaceChildren();
      back.hidden = true;
      menu.hidden = hint.hidden = false;
      hint.textContent = 'Add a jacket or coat, change an item, or remove an extra.' +
        (selected ? ' Your selected item stays in the look.' : '');
      for (const [key,list,handler] of [
        ['add',add,()=>choose('Add Outerwear',add,item=>apply([...look.ids,item.id]))],
        ['change',change,changeItem],
        ['remove',remove,()=>{
          choose('Remove an Item',remove,item=>apply(look.ids.filter(id=>id!==item.id)));
          hint.textContent = 'Removed items stay in your closet.';
        }]
      ]) {
        const button = menu.querySelector('[data-action='+key+']');
        button.disabled = !list.length;
        button.onclick = handler;
      }
      if (!add.length && !change.length && !remove.length)
        hint.textContent = 'No matching changes are available in your closet.';
      if (editor.open) title.focus();
    }
    if (addingAccessories) {
      const available = unused.filter(i=>accessoryRoles.has(clothingRole(i)) && !roles.has(clothingRole(i)));
      const limit = 2-extras.length;
      const picks = new Map();
      choose('Add Accessories',limit>0 ? available : [],item=>{
        const role = clothingRole(item);
        if (picks.get(role)===item.id) picks.delete(role);
        else picks.set(role,item.id);
        update();
      });
      back.hidden = true;
      function update() {
        const count = extras.length+picks.size;
        hint.textContent = count+' of 2 accessories selected. Choose one per type.';
        for (const [i,button] of [...options.children].entries()) {
          const item = available[i], role = clothingRole(item);
          button.setAttribute('aria-pressed',String(picks.get(role)===item.id));
          button.disabled = count>=2 && !picks.has(role);
        }
        confirm.disabled = !picks.size;
      }
      if (limit<=0) hint.textContent = 'This look already has two accessories. Use Edit Look to replace or remove one.';
      else if (!available.length) hint.textContent = extras.length ?
        'No other accessory types are available in your wardrobe.' : 'Add accessories to your wardrobe to see them here.';
      else {
        confirm.hidden = false;
        confirm.onclick = ()=>apply([...look.ids,...picks.values()]);
        update();
      }
    } else actions();
    editor.showModal();
    editor.scrollTop = 0;
  }
  action(edit,()=>openEditor(false));
  action(accessories,()=>openEditor(true));
  again.disabled = edit.disabled = accessories.disabled = true;
  // Only a deliberate Statistics → Us click should spend a recommendation.
  const styleOnce = sessionStorage.getItem('styleOnce');
  sessionStorage.removeItem('styleOnce');
  if (selected && selected===styleOnce && items.some(item=>item.id===selected)) {
    generate.click();
    if (matchMedia('(max-width: 640px)').matches)
      requestAnimationFrame(()=>$('.preview').scrollIntoView({block:'center'}));
  }
}
