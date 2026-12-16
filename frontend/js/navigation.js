const menu = document.querySelector('#menu');
const smallScreen = matchMedia('(max-width: 900px)');
const sidebar = document.querySelector('#sidebar');

function setNavigation(visible) {
  const mobile = smallScreen.matches;
  document.body.classList.toggle('open', mobile && visible);
  document.body.classList.toggle('collapsed', !mobile && !visible);
  menu.setAttribute('aria-expanded', String(visible));
  document.querySelector('main').inert = mobile && visible;
  if (mobile && visible) sidebar.querySelector('a').focus();
}

function closeNavigation() {
  setNavigation(false);
  menu.focus();
}

menu.addEventListener('click', () => setNavigation(menu.getAttribute('aria-expanded') !== 'true'));
document.querySelector('.shade').addEventListener('click', closeNavigation);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('open')) closeNavigation();
});
smallScreen.addEventListener('change', () => setNavigation(!smallScreen.matches));
setNavigation(!smallScreen.matches);
