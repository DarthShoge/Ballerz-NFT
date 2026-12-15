// Sample the actual background under the letters, including artwork, gradients
// and kit colours. Turning off the text fill preserves every line break.
export async function textContrast(locator){
  const options={animations:'disabled',caret:'hide'};
  const normal=await locator.screenshot(options);
  const hidden=await locator.screenshot({...options,style:'*{-webkit-text-fill-color:transparent!important}'});
  return locator.evaluate(async(el,images)=>{
    async function pixels(bytes){
      const image=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
      const {width,height}=image;
      const ctx=new OffscreenCanvas(width,height).getContext('2d');
      ctx.drawImage(image,0,0);
      image.close();
      return ctx.getImageData(0,0,width,height).data;
    }
    function luminance(rgb){
      const [r,g,b]=Array.from(rgb,x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
      return .2126*r+.7152*g+.0722*b+.05;
    }
    const [ink,back]=await Promise.all(images.map(pixels));
    if(ink.length!==back.length)throw Error('Layout changed during contrast check.');
    const fg=luminance(getComputedStyle(el).color.match(/[0-9]+/g));
    let least=Infinity;
    for(let i=0;i<ink.length;i+=4){
      if([0,1,2].every(c=>Math.abs(ink[i+c]-back[i+c])<16))continue;
      const ratio=fg/luminance(back.subarray(i,i+3));
      least=Math.min(least,Math.max(ratio,1/ratio));
    }
    if(!Number.isFinite(least))throw Error('No rendered text found.');
    return least;
  },[Array.from(normal),Array.from(hidden)]);
}
