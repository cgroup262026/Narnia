// Keep the existing S3 upload contract even when the device provides a larger file.
const preparePhoto = (() => {
  const maxPixels = 49_000_000; // 48 MP cameras can produce 8064 × 6048.
  const resolutionError = 'Choose a photo up to 48 MP.';
  const decodeError = 'Couldn’t read this photo. Try another one or export it as JPEG.';

  async function format(file) {
    if (file.size > 10_000_000) throw Error('Choose a photo up to 10 MB.');
    // Camera uploads sometimes have an empty or incorrect MIME type.
    const bytes = new Uint8Array(await file.slice(0,64).arrayBuffer());
    const header = String.fromCharCode(...bytes);
    if (header.startsWith('\xff\xd8\xff')) return 'jpeg';
    if (header.startsWith('\x89PNG\r\n\x1a\n')) {
      // An animation control chunk must precede the first image data chunk.
      const bytes = new DataView(await file.arrayBuffer());
      for (let offset=8; offset+12<=bytes.byteLength; offset+=12+bytes.getUint32(offset)) {
        const chunk = bytes.getUint32(offset+4);
        if (chunk===0x49444154) break; // IDAT
        if (chunk===0x6163544c) throw Error('Choose a still image.'); // acTL
      }
      return 'png';
    }
    if (header.startsWith('RIFF') && header.slice(8,12)==='WEBP') {
      if (header.slice(12,16)==='VP8X' && (bytes[20]&2)) throw Error('Choose a still image.');
      return 'webp';
    }
    if (header.slice(4,8)==='ftyp') {
      const brand = header.slice(8,12);
      if (brand==='avis') throw Error('Choose a still image.');
      if (brand==='avif') return 'avif';
      if (['heic','heix','mif1','hevc','hevx','msf1'].includes(brand)) return 'heif';
    }
    throw Error('Choose a JPG, PNG, WebP, AVIF, HEIC or HEIF photo.');
  }

  async function decodeHeif(file) {
    const worker = new Worker('../js/heif-worker.js',{type:'module'});
    let timer;
    try {
      const data = await new Promise((resolve,reject)=>{
        timer = setTimeout(()=>reject(Error(decodeError)),45000);
        worker.onmessage = event=>resolve(event.data);
        worker.onerror = ()=>reject(Error(decodeError));
        worker.postMessage({file,maxPixels});
      });
      if (data.tooLarge) throw Error(resolutionError);
      if (!data.pixels) throw Error(decodeError);
      return await createImageBitmap(data.pixels);
    } finally {
      clearTimeout(timer);
      worker.terminate();
    }
  }

  async function compress(source,width,height,forAnalysis) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    try {
      const sizes = forAnalysis ? [[768,.9]] : [[1600,.92],[1600,.82],[1200,.8],[960,.75]];
      for (const [edge,quality] of sizes) {
        const scale = Math.min(1,edge/Math.max(width,height));
        canvas.width = Math.max(1,Math.round(width*scale));
        canvas.height = Math.max(1,Math.round(height*scale));
        ctx.fillStyle = 'white';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(source,0,0,canvas.width,canvas.height);
        const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if (blob?.type==='image/jpeg' && blob.size>0 && blob.size<=3_000_000)
          return new File([blob],'item.jpg',{type:blob.type});
      }
      throw Error('Couldn’t resize this photo. Try a smaller image.');
    } finally {
      canvas.width = canvas.height = 1;
    }
  }

  return async (file,forAnalysis=false)=>{
    const type = await format(file);
    const url = URL.createObjectURL(file);
    let source = new Image();
    try {
      source.src = url;
      try {
        await source.decode();
      } catch {
        if (type!=='heif' && type!=='avif') throw Error(decodeError);
        source = await decodeHeif(file);
      }
      const width = source.naturalWidth || source.width, height = source.naturalHeight || source.height;
      if (!width || !height) throw Error(decodeError);
      if (width*height>maxPixels) throw Error(resolutionError);
      if (!forAnalysis && ['jpeg','png'].includes(type) && file.type==='image/'+type &&
          file.size<=3_000_000 && width*height<=20_000_000) return file;
      return await compress(source,width,height,forAnalysis);
    } finally {
      source.close?.();
      URL.revokeObjectURL(url);
    }
  };
})();
