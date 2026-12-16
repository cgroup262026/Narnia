const details = document.querySelector('#details');
const look = document.querySelector('#look');

document.querySelectorAll('.details').forEach(button => {
  button.addEventListener('click', () => {
    const image = button.querySelector('img');
    details.querySelector('img').replaceWith(image.cloneNode());
    details.querySelector('#name').textContent = image.alt;
    for (const key of ['category', 'color', 'style']) {
      details.querySelector('#' + key).textContent = button.dataset[key];
    }
    details.showModal();
  });
});

document.querySelector('#build').addEventListener('click', () => look.showModal());
const stylingItem = location.hash === '#look' ? getStylingItem() : null;

document.querySelectorAll('.slot').forEach(slot => {
  const choose = slot.querySelector('.choose');
  const options = slot.querySelector('.options');
  const [add, replace] = choose.querySelectorAll('span');

  choose.addEventListener('click', () => {
    options.hidden = !options.hidden;
    choose.setAttribute('aria-expanded', String(!options.hidden));
  });

  function selectImage(image) {
    choose.querySelector('img')?.remove();
    choose.prepend(image.cloneNode());
    add.hidden = true;
    replace.hidden = false;
    options.hidden = true;
    choose.setAttribute('aria-expanded', 'false');
  }

  if (stylingItem?.slot === slot.dataset.slot) selectImage(stylingItem.image);

  options.querySelectorAll('button').forEach(option => {
    option.addEventListener('click', () => {
      selectImage(option.querySelector('img'));
      choose.focus();
    });
  });
});

if (location.hash === '#look') look.showModal();
