function render({items,looks}) {
  const occasion = $('select'), date = $('input[type=date]'), template = $('.product');
  const entries = looks.flatMap(l=>l.dates.map(day=>({...l,day}))).sort((a,b)=>b.day.localeCompare(a.day));
  function draw() {
    const matches = entries.filter(l=>(!occasion.selectedIndex || l.occasion===occasion.value)
      && (!date.value || l.day===date.value));
    fillList($('.grid'),matches,l=>{
      const card = template.cloneNode(true);
      const span = $('span',card);
      span.textContent = l.day.split('-').reverse().join('/');
      $('p',card).replaceChildren(span,l.occasion);
      outfit(card,l,items);
      return card;
    });
  }
  occasion.onchange = date.onchange = draw;
  draw();
}
