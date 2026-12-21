const menu = document.querySelector('#menu');
const smallScreen = matchMedia('(max-width: 900px)');
const sidebar = document.querySelector('#sidebar');
const navigation = sidebar.querySelector('nav');
const signOut = sidebar.querySelector('.logout');
const profile = document.querySelector('header .profile');
const profileName = document.createElement('span');
profileName.append(profile.firstChild);
profile.prepend(profileName);

navigation.setAttribute('aria-label','Main navigation');
for (const link of sidebar.querySelectorAll('a')) {
  const label = document.createElement('span');
  label.textContent = link.textContent.trim();
  link.title = label.textContent;
  link.setAttribute('aria-label',label.textContent);
  link.replaceChildren(link.querySelector('svg'), label);
}

function setNavigation(visible) {
  const mobile = smallScreen.matches;
  // Move the same links so the active page and sign-out handler stay intact.
  if (visible) {
    sidebar.append(navigation, signOut);
  } else {
    navigation.append(signOut);
    profile.before(navigation);
  }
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

menu.addEventListener('click', () => {
  const visible = menu.getAttribute('aria-expanded') !== 'true';
  if (!smallScreen.matches) sessionStorage.sidebarCollapsed = String(!visible);
  setNavigation(visible);
});
document.querySelector('.shade').addEventListener('click', closeNavigation);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('open')) closeNavigation();
});
function restoreNavigation() {
  setNavigation(!smallScreen.matches && sessionStorage.sidebarCollapsed !== 'true');
}
smallScreen.addEventListener('change', restoreNavigation);
restoreNavigation();
