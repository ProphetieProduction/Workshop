'use strict';
const T=require('../../Launcher/3D/three/lib/three.module.min.js');

function triangles(mesh,visit){
  const {index,attributes}=mesh.geometry;
  if(index){
    for(let i=0;i<index.count;i+=3)visit(index.getX(i),index.getX(i+1),index.getX(i+2));
  }else for(let i=0;i<attributes.position.count;i+=3)visit(i,i+1,i+2);
}

// A coarse grid only narrows candidates. Ray/triangle intersections must be
// strictly inside the segment. A skin edge counts once even through a seam.
function probe(skin,edges,height){
  const vertices=[],grid=new Map(),large=[],bounds=new T.Box3();
  const size=height/48,cell=x=>Math.floor(x/size);
  const v=i=>vertices[i]??=skin.getVertexPosition(i,new T.Vector3()).applyMatrix4(skin.matrixWorld);
  function cells(a,b,c,visit){
    const l=cell(Math.min(a.x,b.x,c.x)),r=cell(Math.max(a.x,b.x,c.x));
    const d=cell(Math.min(a.y,b.y,c.y)),u=cell(Math.max(a.y,b.y,c.y));
    const f=cell(Math.min(a.z,b.z,c.z)),k=cell(Math.max(a.z,b.z,c.z));
    if((r-l+1)*(u-d+1)*(k-f+1)>512)return false;
    for(let x=l;x<=r;x++)for(let y=d;y<=u;y++)for(let z=f;z<=k;z++)visit((x*2048+y)*2048+z);
    return true;
  }
  const segments=edges.map((edge)=>{
    const [i,j,shoulder]=edge;
    const a=v(i),b=v(j);
    bounds.expandByPoint(a).expandByPoint(b);
    const direction=b.clone().sub(a);
    const segment={edge,shoulder,ray:new T.Ray(a,direction.normalize()),length:a.distanceTo(b),hit:0};
    if(!cells(a,b,b,key=>{
      if(!grid.has(key))grid.set(key,[]);
      grid.get(key).push(segment);
    }))large.push(segment);
    return segment;
  });
  const hit=new T.Vector3(),box=new T.Box3(),epsilon=height*1e-7;
  let pass=0;
  return function count(meshes,onHit){
    pass++;count.shoulders=0;
    let total=0;
    for(const mesh of meshes){
      const points=[];
      const p=i=>points[i]??=mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld);
      let a,b,c;
      function test(list){
        if(!list)return;
        for(const s of list){
          if(s.hit===pass||!s.ray.intersectTriangle(a,b,c,false,hit))continue;
          const t=hit.distanceTo(s.ray.origin);
          if(t>epsilon&&t<s.length-epsilon){s.hit=pass;total++;onHit?.(s.edge,hit);if(s.shoulder)count.shoulders++;}
        }
      }
      function bucket(key){test(grid.get(key));}
      triangles(mesh,(i,j,k)=>{
        a=p(i);b=p(j);c=p(k);
        box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
        if(!box.intersectsBox(bounds))return;
        if(cells(a,b,c,bucket))test(large);else test(segments);
      });
    }
    return total;
  };
}

module.exports={triangles,probe};
