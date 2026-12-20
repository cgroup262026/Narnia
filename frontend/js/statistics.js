function render({items,periods,favorites}) {
  const template = $('.columns .card');
  function draw() {
    const period = $('[name=period]:checked').value;
    const {wears,counts} = periods[period];
    const totals = [items.length,favorites,wears];
    all('.summary strong').forEach((el,i)=>el.textContent=totals[i]);
    const ranked = items.map(item=>({...item,n:counts[item.id] || 0}))
      .sort((a,b)=>b.n-a.n);
    all('.columns section').forEach((section,i)=>{
      section.replaceChildren($('h2',section));
      for (const item of (i?[...ranked].reverse():ranked).slice(0,3)) {
        const card = template.cloneNode(true);
        $('strong',card).textContent = item.name;
        $('p',card).textContent = item.n+' wears';
        $('button',card).onclick = ()=>{
          $('#item-name').textContent = item.name;
          $('#us').href = 'recommendation.html?item='+item.id;
          $('#you').href = 'my-closet.html?item='+item.id+'#look';
          $('#stylist').showModal();
        };
        section.append(card);
      }
      if (!ranked.length) section.append('No items yet.');
    });
  }
  all('[name=period]').forEach(el=>el.onchange=draw);
  draw();
}
