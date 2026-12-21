let candidate, approved, preparing = false;
const camera = document.querySelector('#camera');
const upload = document.querySelector('#upload');
const fileInput = document.querySelector('[type=file]');
const dialog = document.querySelector('dialog');
const preview = dialog.querySelector('img');
const accepted = document.querySelector('#accepted');

upload.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file || preparing) return;
  fileInput.value = '';
  preparing = upload.disabled = camera.disabled = true;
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
    preparing = upload.disabled = camera.disabled = false;
    progress('');
  }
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
function render(catalog) {
  const inputs = itemFields($('.item-form'), catalog);
  action(camera,()=>{
    fileInput.setAttribute('capture','environment');
    fileInput.click();
    fileInput.removeAttribute('capture');
  });
  let pending;
  action($('a.button[href="my-closet.html"]'),async()=>{
    if (preparing) return;
    if (!pending) {
      const fields = inputs.read();
      if (!approved || !['image/png','image/jpeg'].includes(approved.type) || approved.size>3000000)
        throw Error('Choose and approve a photo up to 10 MB.');
      const post = await api('/uploads','POST',{type:approved.type,...fields});
      const form = new FormData();
      for (const [key,value] of Object.entries(post.fields)) form.append(key,value);
      form.append('file',approved);
      const result = await fetch(post.url,{method:'POST',body:form});
      if (!result.ok) throw Error('Upload failed. Check the photo and try again.');
      pending = post.id;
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
        $('#upload').focus();
        throw Error(job.message);
      }
      if (job.state==='failed') {
        pending = null;
        throw Error(job.message);
      }
    }
    message('Select Save Item to check again.', 'Still processing your photo');
  });
}
