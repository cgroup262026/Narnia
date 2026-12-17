function render({items,name}) {
  $('h1 span').textContent = 'Hi '+name+'!';
  $('#empty').hidden = !!items.length;
  $('#dashboard').hidden = !items.length;
}
