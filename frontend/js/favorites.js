function render({items,looks}) {
  const lookCard = $('#looks .product'), itemCard = $('.favorites .stack .product');
  let tipIndex = 0;
  fillList($('#looks .columns'),looks.filter(l=>l.favorite),look=>{
    const card = lookCard.cloneNode(true);
    const tip = $('.wear-tip',card);
    tip.id = 'wear-tip-'+(++tipIndex);
    $('.worn',card).setAttribute('aria-describedby',tip.id);
    outfit(card,look,items);
    return card;
  });
  fillList($('.favorites .stack'),items.filter(i=>i.favorite),item=>{
    const card = itemCard.cloneNode(true);
    $('img',card).replaceWith(photo(item));
    $('.caption',card).textContent = item.name;
    favorite(card,item);
    return card;
  });
}
