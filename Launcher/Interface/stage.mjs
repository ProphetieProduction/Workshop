// A small inspection stage shared by tools. World units are metres, Y up.
export function stage(T,OrbitControls,canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(31,1,.02,60);
  const orbit=new OrbitControls(camera,canvas);
  orbit.enablePan=false;orbit.maxPolarAngle=Math.PI*.49;
  orbit.minDistance=1.1;orbit.maxDistance=8;
  function centre(pair=false){
    camera.position.set(2.65,1.38,3.12).multiplyScalar(pair?1.14:1);
    orbit.target.set(0,.86,0);orbit.update();
  }
  centre();
  const resize=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);resize();
  scene.add(new T.HemisphereLight(0xe4faff,0x79818d,1.6));
  function light(x,y,z,colour,power){
    const key=new T.DirectionalLight(colour,power);
    key.position.set(x,y,z);scene.add(key);return key;
  }
  const key=light(3,5,4,0xffedcf,2.25);
  key.castShadow=true;key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-2,right:2,bottom:-2,top:2,near:.1,far:15});
  key.shadow.normalBias=.009;
  light(-3,2,-3,0x9ef8ef,3.4);
  const floor=new T.Mesh(new T.PlaneGeometry(16,16),new T.ShadowMaterial({opacity:.46}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
  const grid=new T.GridHelper(12,48,0x91bdc1,0x65919a);
  grid.material.transparent=true;grid.material.opacity=.2;scene.add(grid);
  for(const radius of [1,1.035]){
    const ring=new T.Mesh(new T.RingGeometry(radius,radius+.005,128),
      new T.MeshBasicMaterial({color:0x98e4cc,transparent:true,opacity:radius===1?.6:.25}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.002;scene.add(ring);
  }
  return {scene,camera,centre,render:()=>renderer.render(scene,camera)};
}
