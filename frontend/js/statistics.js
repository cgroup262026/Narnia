const stylist = document.querySelector('#stylist');

document.querySelectorAll('[data-item]').forEach(button => {
  button.addEventListener('click', () => {
    const item = button.dataset.item;
    document.querySelector('#item-name').textContent = button.closest('.card').querySelector('strong').textContent;
    document.querySelector('#us').href = 'recommendation.html?item=' + item;
    document.querySelector('#you').href = 'my-closet.html?item=' + item + '#look';
    stylist.showModal();
  });
});
