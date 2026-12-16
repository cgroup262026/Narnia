const view = new URLSearchParams(location.search).get('view');
const examples = document.querySelectorAll('.example');
const pager = document.querySelector('.pager');
const explanation = document.querySelector('#explanation');
const messages = [
  explanation.textContent,
  'The crisp white shirt pairs with a fluid green skirt and soft pink flats.',
  'A white shirt dresses up light denim, with a brown bag for contrast.'
];
let current = 0;

// Keep the selected piece visible across the three static example looks.
const stylingItem = getStylingItem();
if (stylingItem && !view) {
  const position = { tops: 0, bottoms: 1, shoes: 2 }[stylingItem.slot];
  examples.forEach((example, index) => {
    const pieces = example.querySelectorAll('.outfit img');
    pieces[position].replaceWith(stylingItem.image.cloneNode());
    const others = Array.from(pieces).filter((piece, i) => i !== position);
    messages[index] = 'Pair your ' + stylingItem.image.alt + ' with ' +
      others[0].alt + ' and ' + others[1].alt + '.';
  });
  explanation.textContent = messages[0];
}

function showExample(index) {
  examples[current].hidden = true;
  current = (index + examples.length) % examples.length;
  examples[current].hidden = false;
  pager.querySelector('span').textContent = 'Look ' + (current + 1) + ' of ' + examples.length;
  explanation.textContent = messages[current];
}

pager.firstElementChild.addEventListener('click', () => showExample(current - 1));
pager.lastElementChild.addEventListener('click', () => showExample(current + 1));

// URL previews only. No timer or wardrobe checks.
if (['empty', 'insufficient', 'loading'].includes(view)) {
  examples[0].hidden = true;
  pager.hidden = view !== 'loading';
  pager.querySelectorAll('button').forEach(button => button.disabled = true);
  explanation.hidden = true;
  explanation.parentElement.hidden = view === 'loading';
  document.getElementById(view).hidden = false;
}
