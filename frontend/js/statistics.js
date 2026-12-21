function render({items,periods,favorites}) {
  const template = $('.columns .card');
  function draw() {
    const period = $('[name=period]:checked').value;
    const {wears,counts} = periods[period];
    const totals = [items.length,favorites,wears];
    all('.summary strong').forEach((el,i)=>el.textContent=totals[i]);
    const ranked = items.map(item=>({...item,n:counts[item.id] || 0}))
      .sort((a,b)=>b.n-a.n);
    const most = ranked.slice(0,3).filter(item=>item.n>0);
    const least = ranked.slice(most.length).reverse().slice(0,3);
    all('.columns section').forEach((section,i)=>{
      section.replaceChildren($('h2',section));
      const list = i ? least : most;
      for (const item of list) {
        const card = template.cloneNode(true);
        $('strong',card).textContent = item.name;
        $('p',card).textContent = item.n===1 ? '1 wear' : item.n+' wears';
        $('button',card).onclick = ()=>{
          $('#item-name').textContent = item.name;
          $('#us').href = 'recommendation.html?item='+encodeURIComponent(item.id);
          $('#us').onclick = ()=>sessionStorage.setItem('styleOnce',item.id);
          $('#you').href = 'my-closet.html?item='+item.id+'#look';
          $('#stylist').showModal();
        };
        section.append(card);
      }
      if (!list.length) {
        const empty = document.createElement('p');
        empty.className = 'ranking-empty';
        empty.textContent = !items.length ? 'Your wardrobe is empty.' :
          i ? 'All your items are already in Most Worn.' : 'No wears recorded for this period.';
        section.append(empty);
      }
    });
  }
  all('[name=period]').forEach(el=>el.onchange=draw);
  draw();
}
