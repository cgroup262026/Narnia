document.querySelector('.palette').addEventListener('change', event => {
  document.querySelector('#color').value = event.target.value;
});

let candidate, approved;
const fileInput = document.querySelector('[type=file]');
const dialog = document.querySelector('dialog');
const preview = dialog.querySelector('img');
const accepted = document.querySelector('#accepted');
const warning = document.querySelector('[role=alert]');

document.querySelector('#upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  candidate = file;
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
  approved = candidate;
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
function render({categories,styles}) {
  const [category,style] = all('select');
  for (const [select,values] of [[category,categories],[style,styles]]) {
    select.replaceChildren(select.options[0],...values.map(v=>new Option(v,v)));
  }
  fileInput.accept = 'image/png,image/jpeg';
  action($('button[disabled]'),()=>{
    fileInput.setAttribute('capture','environment');
    fileInput.click();
    fileInput.removeAttribute('capture');
  });
  let pending;
  action($('a.button[href="my-closet.html"]'),async()=>{
    if (!pending) {
      const fields = {
        name:$('input[type=text]').value.trim(), category:category.value,
        color:$('[name=color]:checked')?.value, style:style.value,
        season:all('[name=season]:checked').map(s=>s.value).join(', ')
      };
      if (Object.values(fields).some(value=>!value))
        throw Error('Enter a name and select a category, color, style and at least one season.');
      if (!approved || !['image/png','image/jpeg'].includes(approved.type) || approved.size>3000000)
        throw Error('Approve a PNG or JPEG up to 3 MB.');
      const post = await api('/uploads','POST',{type:approved.type,...fields});
      const form = new FormData();
      for (const [key,value] of Object.entries(post.fields)) form.append(key,value);
      form.append('file',approved);
      const result = await fetch(post.url,{method:'POST',body:form});
      if (!result.ok) throw Error('Upload failed. Check the photo and try again.');
      pending = post.id;
    }
    message('Processing photo…');
    for (let count=0; count<125; count++) {
      await new Promise(resolve=>setTimeout(resolve,5000));
      const job = await api('/jobs/'+pending);
      if (job.state==='ready') {
        if (job.imageMode==='original') sessionStorage.setItem('originalSaved', 'yes');
        message(job.message || 'Item saved');
        location.assign('my-closet.html');
        return;
      }
      if (job.state==='rejected') {
        pending = null;
        approved = candidate = null;
        URL.revokeObjectURL(accepted.src);
        accepted.removeAttribute('src');
        accepted.hidden = true;
        $('#upload').focus();
        throw Error(job.message);
      }
      if (job.state==='failed') {
        pending = null;
        throw Error(job.message);
      }
    }
    message('Still processing. Select Save Item to check again.');
  });
}
