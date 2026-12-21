let candidate, approved, preparing = false;
const camera = document.querySelector('#camera');
const upload = document.querySelector('#upload');
const fileInput = document.querySelector('[type=file]');
const dialog = document.querySelector('dialog');
const preview = dialog.querySelector('img');
const accepted = document.querySelector('#accepted');
const autofill = document.querySelector('#autofill');
const resultText = document.querySelector('#ai-result');
const info = document.querySelector('#ai-info');
const help = document.querySelector('#ai-help');
const clearItem = document.querySelector('#clear-item');
info.onclick = () => {
  help.hidden = !help.hidden;
  info.setAttribute('aria-expanded',String(!help.hidden));
};

upload.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file || preparing) return;
  fileInput.value = '';
  preparing = upload.disabled = camera.disabled = autofill.disabled = clearItem.disabled = true;
  progress('Preparing your photo…');
  try {
    candidate = await preparePhoto(file);
    preview.src = URL.createObjectURL(candidate);
    await preview.decode();
    dialog.showModal();
  } catch (error) {
    candidate = null;
    if (preview.src && preview.src !== accepted.src) URL.revokeObjectURL(preview.src);
    message(error.name==='Error' ? error.message : 'Try a smaller photo or export it as JPEG.', 'Couldn’t open this photo');
  } finally {
    preparing = upload.disabled = camera.disabled = autofill.disabled = clearItem.disabled = false;
    progress('');
  }
});

document.querySelector('#approve').addEventListener('click', () => {
  if (accepted.src) URL.revokeObjectURL(accepted.src);
  approved = candidate;
  accepted.src = preview.src;
  accepted.hidden = false;
  document.querySelector('#ai-tools').hidden = false;
  resultText.textContent = '';
  dialog.close();
});

dialog.addEventListener('close', () => {
  if (preview.src !== accepted.src) URL.revokeObjectURL(preview.src);
});

document.querySelector('#retake').addEventListener('click', () => {
  dialog.close();
  fileInput.click();
});
async function sendPhoto(file, fields) {
  const post = await api('/uploads','POST',{type:file.type,...fields});
  const form = new FormData();
  for (const [key,value] of Object.entries(post.fields)) form.append(key,value);
  form.append('file',file);
  const result = await fetch(post.url,{method:'POST',body:form});
  if (!result.ok) throw Error('Upload failed. Check the photo and try again.');
  return post.id;
}

function render(catalog) {
  const inputs = itemFields($('.item-form'), catalog);
  action(camera,()=>{
    fileInput.setAttribute('capture','environment');
    fileInput.click();
    fileInput.removeAttribute('capture');
  });
  let pending;
  const save = $('a.button[href="my-closet.html"]');
  clearItem.onclick = ()=>{
    inputs.reset();
    pending = approved = candidate = null;
    fileInput.value = '';
    if (accepted.src) URL.revokeObjectURL(accepted.src);
    accepted.removeAttribute('src');
    preview.removeAttribute('src');
    accepted.hidden = $('#ai-tools').hidden = help.hidden = true;
    info.setAttribute('aria-expanded','false');
    resultText.textContent = '';
    progress('');
    $('.item-form [name=name]').focus();
  };
  action(autofill,async()=>{
    if (!approved || preparing || save.busy || pending) return;
    const requested = inputs.emptyFields();
    if (!requested.length) {
      resultText.textContent = 'All fields are filled. Clear a field to get another suggestion.';
      return;
    }
    clearItem.disabled = upload.disabled = camera.disabled = autofill.disabled = $('#clear-suggestions').disabled = true;
    save.setAttribute('aria-disabled','true');
    resultText.textContent = 'Finding the details in your photo…';
    try {
      const photo = await preparePhoto(approved,true);
      const jobId = await sendPhoto(photo,{purpose:'autofill',categories:catalog.categories,styles:catalog.styles});
      for (let count=0; count<32; count++) {
        await new Promise(resolve=>setTimeout(resolve,count<5 ? 1000 : 2000));
        const job = await api('/jobs/'+jobId);
        if (job.state==='ready') {
          const filled = inputs.suggest(job.suggestions || {},requested);
          resultText.textContent = filled ? 'Details added. Review your item before saving.' :
            'No new details added. Try again or fill in the rest yourself.';
          return;
        }
        if (job.state!=='waiting' && job.state!=='processing') throw Error(job.message);
      }
      throw Error('Autofill timed out.');
    } catch (error) {
      resultText.textContent = '';
      throw Error(error.message || 'Try again or fill in your details manually.');
    } finally {
      clearItem.disabled = camera.disabled = upload.disabled = autofill.disabled = $('#clear-suggestions').disabled = false;
      save.removeAttribute('aria-disabled');
    }
  });
  action(save,async()=>{
    if (preparing || autofill.busy) return;
    clearItem.disabled = true;
    try { await saveItem(); }
    finally { clearItem.disabled = false; }
  });
  async function saveItem() {
    if (!pending) {
      const fields = inputs.read();
      if (!approved || !['image/png','image/jpeg'].includes(approved.type) || approved.size>3000000)
        throw Error('Choose and approve a photo up to 10 MB.');
      pending = await sendPhoto(approved,fields);
    }
    progress('Processing photo…');
    for (let count=0; count<125; count++) {
      await new Promise(resolve=>setTimeout(resolve,5000));
      const job = await api('/jobs/'+pending);
      if (job.state==='ready') {
        if (job.imageMode==='original') sessionStorage.setItem('originalSaved', 'yes');
        else sessionStorage.setItem('itemSaved', job.message || 'Your item is now in your closet.');
        location.assign('my-closet.html');
        return;
      }
      if (job.state==='rejected') {
        pending = null;
        approved = candidate = null;
        URL.revokeObjectURL(accepted.src);
        accepted.removeAttribute('src');
        accepted.hidden = true;
        $('#ai-tools').hidden = true;
        $('#upload').focus();
        throw Error(job.message);
      }
      if (job.state==='failed') {
        pending = null;
        throw Error(job.message);
      }
    }
    message('Select Save Item to check again.', 'Still processing your photo');
  }
}
