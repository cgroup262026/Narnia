function render({users,logins,categories,styles}) {
  const totals = [users.length,users.filter(u=>u.blocked).length,logins];
  all('.summary strong').forEach((el,i)=>el.textContent=totals[i]);
  async function save(body) {
    await api('/admin','POST',body);
    location.reload();
  }
  all('.columns section').forEach((section,i)=>{
    const field = i?'styles':'categories', values = i?styles:categories;
    const template = $('.row',section), add = $('.add',section);
    all('.row',section).forEach(el=>el.remove());
    async function change(index,remove=false) {
      const next = [...values];
      const kind = i ? 'style' : 'category';
      if (remove) {
        if (!await popup({title:'Delete '+kind+'?',text:'Remove '+values[index]+' from future choices?',
          accept:'Delete',cancel:true,danger:true})) return;
        next.splice(index,1);
      } else {
        const value = await popup({title:(index===values.length?'Add ':'Edit ')+kind,
          input:values[index] || '',accept:'Save',cancel:true});
        if (!value) return;
        next[index] = value;
      }
      return save({categories,styles,[field]:next});
    }
    action(add,()=>change(values.length));
    values.forEach((value,index)=>{
      const row = template.cloneNode(true);
      $('span',row).textContent = value;
      const [edit,del] = all('button',row);
      action(edit,()=>change(index));
      action(del,()=>change(index,true));
      add.before(row);
    });
  });
  const template = $('tbody tr');
  fillList($('tbody'),users,user=>{
    const row = template.cloneNode(true);
    const [name,status] = all('th,td',row);
    name.textContent = user.name;
    status.textContent = user.blocked?'Blocked':'Active';
    const [block,del] = all('button',row);
    block.textContent = user.blocked?'Unblock':'Block';
    action(block,()=>save({id:user.id,action:block.textContent.toLowerCase()}));
    action(del,async()=>{
      if (await popup({title:'Delete account?',text:'Permanently delete '+user.name+' and their wardrobe? This cannot be undone.',
        accept:'Delete',cancel:true,danger:true})) return save({id:user.id,action:'delete'});
    });
    return row;
  });
}
