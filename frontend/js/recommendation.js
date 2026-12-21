function render({items,looks}) {
  const [generate,again,edit] = all('button[disabled]');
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
    explanation.textContent = look.explanation || 'You styled this look yourself. The original note applied to the previous combination.';
    $('span',pager).textContent = 'Look '+(current+1)+' of '+choices.length;
    card.hidden = pager.hidden = again.disabled = edit.disabled = false;
  }
  pager.firstElementChild.onclick = ()=>show(current-1);
  pager.lastElementChild.onclick = ()=>show(current+1);
  async function request() {
    const occasion = $('[name=occasion]:checked')?.value;
    const weather = $('[name=weather]:checked')?.value;
    const styleChoice = $('[name=style]:checked');
    const style = styleChoice.value==='surprise' ? undefined : styleChoice.parentElement.textContent.trim();
    generate.disabled = again.disabled = edit.disabled = true;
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
  action(edit,()=>{
    const look = choices[current];
    const worn = look.ids.map(id=>items.find(item=>item.id===id));
    const roles = new Set(worn.map(clothingRole));
    const extras = worn.filter(item=>accessoryRoles.has(clothingRole(item)));
    const unused = items.filter(i=>!look.ids.includes(i.id) && clothingRole(i));
    const alternatives = item=>unused.filter(i=>clothingRole(i)===clothingRole(item));
    const editable = worn.filter(i=>i.id!==selected);
    const add = unused.filter(item=>{
      const role = clothingRole(item);
      return worn.length<6 && !roles.has(role) &&
        (role==='layer' || (accessoryRoles.has(role) && extras.length<2));
    });
    const change = editable.filter(item=>alternatives(item).length);
    const remove = editable.filter(item=>clothingRole(item)==='layer' || extras.includes(item));

    const editor = $('#look-editor');
    const title = $('#edit-title'), hint = $('#edit-hint');
    const menu = $('.edit-menu',editor), options = $('.edit-options',editor), back = $('#edit-back');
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
      hint.textContent = 'One jacket or coat and up to two different accessories.' +
        (selected ? ' Your selected item stays in the look.' : '');
      for (const [key,list,handler] of [
        ['add',add,()=>choose('Add an Item',add,item=>apply([...look.ids,item.id]))],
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
    actions();
    editor.showModal();
  });
  again.disabled = edit.disabled = true;
}
