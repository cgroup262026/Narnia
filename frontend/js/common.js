// Only known sample items can be passed from Statistics.
function getStylingItem() {
  const items = {
    jeans: ['Blue Jeans', 'jeans.png', 'bottoms'],
    shirt: ['White Shirt', 'shirt.svg', 'tops'],
    sneakers: ['Black Sneakers', 'sneakers.png', 'shoes'],
    blazer: ['Pink Blazer', 'blazer.svg', 'tops'],
    skirt: ['Green Skirt', 'skirt.svg', 'bottoms'],
    jacket: ['Denim Jacket', 'jacket.svg', 'tops']
  };
  const id = new URLSearchParams(location.search).get('item');
  if (!Object.hasOwn(items, id)) return null;
  const [name, file, slot] = items[id];
  const image = new Image();
  image.src = '../assets/images/clothing/' + file;
  image.alt = name;
  return { image, slot };
}

// Favorite and worn states are visual only. Future services will handle updates.
document.querySelectorAll('.heart, .worn').forEach(button => {
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
  });
});

document.querySelectorAll('.close').forEach(button => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
