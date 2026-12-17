function render({items,looks}) {
  const [generate,again,replace] = all('button[disabled]');
  const card = $('.example'), pager = $('.pager');
  const explanation = $('#explanation');
  let choices = [], current = 0;
  $('#empty').hidden = items.length!==0;
  $('#insufficient').hidden = items.length!==1;
  card.hidden = pager.hidden = true;
  explanation.textContent = items.length<2?'':'Choose an occasion and weather to begin.';
  if (items.length<2) return;
  function show(index) {
    current = (index+choices.length)%choices.length;
    const look = choices[current];
    outfit(card,look,items);
    explanation.textContent = look.explanation;
    $('span',pager).textContent = 'Look '+(current+1)+' of '+choices.length;
    card.hidden = pager.hidden = again.disabled = replace.disabled = false;
  }
  pager.firstElementChild.onclick = ()=>show(current-1);
  pager.lastElementChild.onclick = ()=>show(current+1);
  async function request() {
    const occasion = $('[name=occasion]:checked')?.value;
    const weather = $('[name=weather]:checked')?.value;
    const style = $('[name=style]:checked').parentElement.textContent.trim();
    if (!occasion || !weather) throw Error('Choose occasion and weather.');
    generate.disabled = again.disabled = replace.disabled = true;
    $('#loading').hidden = false;
    pager.hidden = card.hidden = true;
    explanation.textContent = '';
    try {
      const data = await api('/recommendations','POST',{occasion,weather,style,item:selected});
      choices = data.looks.map(l=>{
        const saved = looks.find(r=>r.occasion===occasion && r.ids.length===l.ids.length && r.ids.every(id=>l.ids.includes(id)));
        return {...saved,...l,occasion};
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
  action(replace,()=>{
    const look = choices[current];
    function pick(list,title) {
      const answer = prompt(title+'\n'+list.map((i,n)=>(n+1)+'. '+i.name).join('\n'));
      if (!list[Number(answer)-1]) throw Error('Choose a listed number.');
      return list[Number(answer)-1].id;
    }
    const available = items.filter(i=>!look.ids.includes(i.id));
    if (!available.length) throw Error('No other items available.');
    const from = pick(items.filter(i=>look.ids.includes(i.id)),'Replace which item?');
    const to = pick(available,'Choose replacement');
    choices[current] = {ids:look.ids.map(id=>id===from?to:id),occasion:look.occasion,explanation:'Your customized look.'};
    show(current);
  });
  again.disabled = replace.disabled = true;
}
