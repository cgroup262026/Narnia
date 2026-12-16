document.querySelector('.palette').addEventListener('change', event => {
  document.querySelector('#color').value = event.target.value;
});

const fileInput = document.querySelector('[type=file]');
const dialog = document.querySelector('dialog');
const preview = dialog.querySelector('img');
const accepted = document.querySelector('#accepted');
const warning = document.querySelector('[role=alert]');

document.querySelector('#upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  fileInput.value = '';
  warning.textContent = '';
  preview.src = URL.createObjectURL(file);
});

preview.addEventListener('load', () => dialog.showModal());
preview.addEventListener('error', () => {
  URL.revokeObjectURL(preview.src);
  warning.textContent = 'Choose a readable image file.';
});

document.querySelector('#approve').addEventListener('click', () => {
  if (accepted.src) URL.revokeObjectURL(accepted.src);
  accepted.src = preview.src;
  accepted.hidden = false;
  dialog.close();
});

dialog.addEventListener('close', () => {
  if (preview.src !== accepted.src) URL.revokeObjectURL(preview.src);
});

document.querySelector('#retake').addEventListener('click', () => {
  dialog.close();
  fileInput.click();
});
