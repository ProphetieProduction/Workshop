'use strict';
// One hardware WebGL review per host. The OS releases the listener even if
// a test is killed. No persistent lock file or background service.
const net=require('node:net');
const {setTimeout:wait}=require('node:timers/promises');
const address=process.platform==='win32'
  ? {path:'\\\\.\\pipe\\grok-engine-webgl-review',exclusive:true}
  : {host:'127.0.0.1',port:48763,exclusive:true};
async function reserve(){
  let queued=false;
  for(;;){
    const lock=net.createServer(socket=>socket.destroy());
    try{
      await new Promise((resolve,reject)=>{
        lock.once('error',reject);
        lock.listen(address,resolve);
      });
      lock.unref();
      return ()=>lock.close();
    }catch(error){
      if(error.code!=='EADDRINUSE')throw error;
      if(!queued)console.error('[WebGL] Waiting for the current GPU review to finish.');
      queued=true;
      await wait(750);
    }
  }
}
function flags(){
  const args=['--enable-gpu','--disable-software-rasterizer'];
  if(process.platform==='win32')args.push('--use-angle=d3d11','--force-high-performance-gpu');
  return args;
}
function rendererName(){
  const gl=document.createElement('canvas').getContext('webgl2',{failIfMajorPerformanceCaveat:true});
  const debug=gl?.getExtension('WEBGL_debug_renderer_info');
  return debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):'';
}
function verify(renderer){
  if(!renderer||/swiftshader|llvmpipe|softpipe|software|basic render|warp\b/i.test(renderer))
    throw Error('Hardware WebGL2 required. Renderer: '+(renderer||'unavailable'));
  console.error('[WebGL] '+renderer);
}
async function launch(driver,options={}){
  const release=await reserve();
  let browser;
  try{
    const args=[...(options.args||[]),...flags()];
    browser=await driver.launch({...options,args});
    const probe=await browser.newPage();
    const renderer=await probe.evaluate(rendererName);
    await probe.close();
    verify(renderer);
    browser.once('disconnected',release);
    return browser;
  }catch(error){
    try{await browser?.close();}finally{release();}
    throw error;
  }
}
module.exports={launch,reserve,flags,rendererName,verify};
