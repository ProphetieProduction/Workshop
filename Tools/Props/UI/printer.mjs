import * as T from '/visionneuse/three/lib/three.module.min.js';
import {GLTFLoader} from '/visionneuse/three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from '/visionneuse/three/addons/environments/RoomEnvironment.js';

function release(root){
  const resources=new Set();
  root.traverse(o=>{
    if(!o.isMesh)return;
    resources.add(o.geometry);
    for(const m of [o.material].flat()){
      resources.add(m);
      for(const x of Object.values(m))if(x?.isTexture)resources.add(x);
    }
  });
  resources.forEach(r=>r.dispose());
}

export function printer(host){
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.05,60);
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.96;
  host.append(renderer.domElement);
  const pm=new T.PMREMGenerator(renderer), room=new RoomEnvironment();
  scene.environment=pm.fromScene(room,.04).texture;
  room.dispose();pm.dispose();
  const key=new T.DirectionalLight(0xfff3de,2.1),rim=new T.DirectionalLight(0xa3faff,3);
  key.position.set(3,5,4);rim.position.set(-4,3,-3);
  scene.add(key,rim,new T.HemisphereLight(0xe1f6ff,0x687483,1));
  const bed=new T.Group(), turn=new T.Group(), part=new T.Group();
  scene.add(bed,turn);turn.add(part);
  const metal=color=>new T.MeshStandardMaterial({color,metalness:.65,roughness:.33});
  const led=new T.MeshBasicMaterial({color:0x75ffdf,toneMapped:false});
  const base=metal(0x21313c),edge=metal(0x667982),plate=metal(0x304350);
  function layer(g,m,y){
    const mesh=new T.Mesh(g,m); mesh.position.y=y;bed.add(mesh);return mesh;
  }
  for(const [r,y,h,m] of [[1.92,-.22,.21,base],[1.87,-.115,.025,led],[1.92,-.074,.073,edge],[1.88,-.021,.042,plate]]){
    layer(new T.CylinderGeometry(r,r,h,100),m,y);
  }
  for(const r of [1.38,1.53,1.76,1.84]){
    layer(new T.RingGeometry(r,r+.012,100),r===1.76?led:base,.002).rotation.x=-Math.PI/2;
  }
  const ticks=new T.InstancedMesh(new T.BoxGeometry(.012,.006,.095),edge,100);
  for(let i=0;i<100;i++){
    const a=i*Math.PI/50;
    ticks.setMatrixAt(i,new T.Matrix4().makeRotationY(a).setPosition(1.66*Math.sin(a),.005,1.66*Math.cos(a)));
  }
  bed.add(ticks);
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d'),gradient=ctx.createRadialGradient(64,64,14,64,64,64);
  gradient.addColorStop(0,'#000e');gradient.addColorStop(1,'#0000');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}));
  shadow.rotation.x=-Math.PI/2;shadow.position.y=.012;turn.add(shadow);
  const scan=layer(new T.RingGeometry(1.55,1.57,100),led,0);
  scan.rotation.x=-Math.PI/2;scan.visible=false;
  const switches={spin:false,wire:false,move:false}, paint={value:new T.Color()}, active={value:0};
  let yaw,pitch,zoom,unit=1,ratio=1,height=1,joints=[],model,seq=0,visible=true,frame=0,then=0,time=0;
  function draw(){if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(render);}
  function render(now){
    frame=0;
    const dt=Math.min(.06,(now-then)/1000);then=now;time+=dt;
    if(switches.spin)yaw+=dt*.55;
    turn.rotation.y=yaw;
    const d=Math.max(7.25,7.65/camera.aspect)/zoom;
    const y=.56;
    camera.position.set(0,y+d*Math.sin(pitch),d*Math.cos(pitch));
    camera.lookAt(0,y,0);
    const progress=switches.move ? .5-.5*Math.cos(3.5*time) : 0;
    for(const {node,p,q,axis,angle,slide} of joints){
      node.position.copy(p).addScaledVector(axis,slide*progress);
      node.quaternion.copy(q).premultiply(new T.Quaternion().setFromAxisAngle(axis,angle*progress));
    }
    if(scan.visible)scan.position.y=.02+height*ratio*(.5-.5*Math.cos(3*time));
    renderer.render(scene,camera);
    if(switches.spin||switches.move||scan.visible)draw();
  }
  function reset(){yaw=-.68;pitch=.34;zoom=1;draw();}
  reset();
  new ResizeObserver(()=>{
    const {clientWidth:w,clientHeight:h}=host;if(!w||!h)return;
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();draw();
  }).observe(host);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;draw();}).observe(host);
  document.addEventListener('visibilitychange',draw);
  const touches=new Map();
  const distance=()=>{const [a,b]=touches.values();return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
  const magnify=factor=>{zoom=T.MathUtils.clamp(zoom*factor,.68,2.9);draw();};
  host.onpointerdown=e=>{host.setPointerCapture(e.pointerId);touches.set(e.pointerId,e);};
  host.onlostpointercapture=e=>touches.delete(e.pointerId);
  host.onpointermove=e=>{
    const old=touches.get(e.pointerId);if(!old)return;
    const before=touches.size===2?distance():0;
    touches.set(e.pointerId,e);
    if(before)return magnify(distance()/before);
    yaw+=(e.x-old.x)*.012;pitch=T.MathUtils.clamp(pitch+(e.y-old.y)*.008,.03,1.49);draw();
  };
  host.addEventListener('wheel',e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.001));},{passive:false});
  function size(scale){
    ratio=Math.pow(scale,.34);
    turn.scale.setScalar(ratio);draw();
  }
  function toggle(k,on){
    switches[k]=on;
    if(k==='wire')model?.traverse(o=>{if(o.isMesh)o.material.wireframe=on;});
    draw();
  }
  function clear(){
    seq++;joints=[];if(model){part.remove(model);release(model);model=null;}
    shadow.visible=false;draw();
  }
  async function show(url,parts,scale=1){
    clear();
    const version=seq;
    const {scene:obj}=await new GLTFLoader().loadAsync(url);
    if(version!==seq){release(obj);return 0;}
    const box=new T.Box3().setFromObject(obj),s=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
    unit=Math.min(2.72/Math.hypot(s.x,s.z),1.9/s.y);
    part.scale.setScalar(unit);part.position.set(-center.x,-box.min.y,-center.z).multiplyScalar(unit);
    shadow.visible=true;shadow.scale.set(s.x*unit*1.45,s.z*unit*1.45,1);
    height=s.y*unit;
    model=obj;part.add(obj);
    const axes={X:[1,0,0],Y:[0,0,-1],Z:[0,1,0]};
    for(const j of parts.joints||[]){
      const node=obj.getObjectByName(j.name);
      if(node&&axes[j.axis])joints.push({node,p:node.position.clone(),q:node.quaternion.clone(),
        axis:new T.Vector3(...axes[j.axis]),slide:(j.slide_cm||0)*.01*scale,angle:(j.angle||0)*Math.PI/180});
    }
    // Only the preview approximates the enamel mask of a baked sample.
    // Blender applies the real palette to the source pieces in the trial.
    if(url.includes('sample/'))obj.traverse(o=>{
      if(!o.isMesh)return;
      o.material.onBeforeCompile=shader=>{
        shader.uniforms.paint=paint;shader.uniforms.paintEnabled=active;
        shader.fragmentShader='uniform vec3 paint; uniform float paintEnabled;\n'+shader.fragmentShader.replace(
          '#include <map_fragment>','#include <map_fragment>\n'+
          'vec3 rgb=diffuseColor.rgb; float mask=smoothstep(.025,.15,rgb.r-max(rgb.b,rgb.g)*2.0);'+
          'diffuseColor.rgb=mix(rgb,paint*rgb.r/.41,mask*paintEnabled);');
      };
    });
    toggle('wire',switches.wire);draw();return joints.length;
  }
  return {reset,toggle,clear,size,show,printing:on=>{scan.visible=on;draw();},
    finish:hex=>{if(hex)paint.value.set(hex);active.value=hex?1:0;draw();}};
}
