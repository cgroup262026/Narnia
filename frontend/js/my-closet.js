const details = document.querySelector('#details');
const look = document.querySelector('#look');
const editor = document.querySelector('#item-editor');
const edit = document.querySelector('#edit-item');
const deletion = document.querySelector('#delete-item');
const fields = ['name', 'category', 'color', 'style', 'season'];
let active;

function setEditing(enabled) {
  editor.hidden = !enabled;
  details.querySelector('dl').hidden = edit.hidden = enabled;
  details.querySelector('img').hidden = enabled;
  editor.querySelector('[role=alert]').textContent = '';
  details.scrollTop = 0;
}

function showDetails() {
  details.querySelector('img').replaceWith(active.image.cloneNode());
  for (const field of fields) {
    details.querySelector('#' + field).textContent = active.values[field];
  }
  setEditing(false);
}

// The sample wardrobe has one unique image per item.
function renderItem(item) {
  const { button, image, trash, values } = item;
  const removed = values === null;
  button.closest('.product').hidden = removed;
  if (!removed) {
    button.querySelector('.caption').textContent = image.alt = values.name;
    trash.setAttribute('aria-label', 'Delete ' + values.name);
  }
  for (const piece of look.querySelectorAll('img')) {
    if (piece.src !== image.src) continue;
    if (piece.closest('.options')) {
      piece.parentElement.hidden = removed;
      if (!removed) piece.parentElement.replaceChildren(piece, values.name);
      const options = piece.closest('.options');
      if (!options.querySelector('button:not([hidden]), p')) {
        const message = document.createElement('p');
        message.textContent = 'No items available.';
        options.append(message);
      }
    } else if (removed) {
      const choose = piece.closest('.choose');
      piece.remove();
      const [add, replace] = choose.querySelectorAll('span');
      add.hidden = false;
      replace.hidden = true;
    }
    if (!removed) piece.alt = values.name;
  }
  document.querySelector('#empty-closet').hidden = !!document.querySelector('.product:not([hidden])');
}

function saveItem(values, panel) {
  try {
    localStorage.setItem(active.key, JSON.stringify(values));
  } catch {
    panel.querySelector('[role=alert]').textContent = 'Unable to save. Allow browser storage and try again.';
    return false;
  }
  active.values = values;
  renderItem(active);
  return true;
}

edit.addEventListener('click', () => {
  for (const field of fields) editor.elements.namedItem(field).value = active.values[field];
  setEditing(true);
  editor.elements.namedItem('name').focus();
});
document.querySelector('#cancel-edit').addEventListener('click', () => {
  setEditing(false);
  edit.focus();
});
editor.addEventListener('submit', event => {
  event.preventDefault();
  const values = Object.fromEntries([...new FormData(editor)].map(([key, value]) => [key, value.trim()]));
  if (saveItem(values, editor)) {
    showDetails();
    edit.focus();
  }
});
document.querySelector('#confirm-delete').addEventListener('click', () => {
  if (!saveItem(null, deletion)) return;
  deletion.close();
  (document.querySelector('.product:not([hidden]) .details') || document.querySelector('.closet-head a')).focus();
});

function initializeWardrobe() {
  document.querySelectorAll('.details').forEach(button => {
    const image = button.querySelector('img');
    const trash = document.querySelector('#trash').content.firstElementChild.cloneNode(true);
    button.before(trash);
    const key = 'narnia.closet.v1.' + image.getAttribute('src');
    let values = { name: image.alt, ...button.dataset, season: details.querySelector('#season').textContent };
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) {
        const data = JSON.parse(saved);
        if (data === null || fields.every(field => typeof data[field] === 'string')) values = data;
      }
    } catch { /* Keep sample data available when storage is unavailable. */ }
    const item = { button, image, trash, key, values };
    renderItem(item);
    button.addEventListener('click', () => {
      active = item;
      showDetails();
      details.showModal();
    });
    trash.addEventListener('click', () => {
      active = item;
      deletion.querySelector('p').textContent = 'Remove ' + item.values.name + ' from your wardrobe?';
      deletion.querySelector('[role=alert]').textContent = '';
      deletion.showModal();
    });
  });
}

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

initializeWardrobe();
if (location.hash === '#look') look.showModal();
