import buildLibheif from '../vendor/libheif/libheif.js';

// One worker per fallback. Termination releases the decoder and its pixel buffers.
self.onmessage = async ({data:{file,maxPixels}}) => {
  try {
    const lib = buildLibheif();
    const images = new lib.HeifDecoder().decode(await file.arrayBuffer());
    const image = images.find(i=>i.is_primary()) || images[0];
    const width = image.get_width(), height = image.get_height();
    if (width*height > maxPixels) return self.postMessage({tooLarge:true});
    const pixels = new ImageData(width,height);
    for (let i=3; i<pixels.data.length; i+=4) pixels.data[i]=255;
    image.display(pixels, result=>{
      if (!result) return self.postMessage({failed:true});
      self.postMessage({pixels},[pixels.data.buffer]);
    });
  } catch {
    self.postMessage({failed:true});
  }
};
