import type { WorldForce } from "./worldForces";

type Vec = [number,number,number];
type Triangle = [Vec,Vec,Vec];
type Mat = number[];

const MAX_BYTES=32*1024*1024;
const MAX_TRIANGLES=100000;
const MAX_GRID=16;
// Some exporters pad binary STL files with trailing sector alignment or filler bytes.
const MAX_STL_TRAILING_SLACK=512;

function finiteVec(v:unknown): Vec {
  if(!Array.isArray(v)||v.length!==3||v.some(n=>typeof n!=="number"||!Number.isFinite(n)))throw new Error("Invalid mesh vertex");
  return [v[0],v[1],v[2]];
}

function append(out:Triangle[],a:Vec,b:Vec,c:Vec):void {
  if(out.length>=MAX_TRIANGLES)throw new Error("Mesh exceeds triangle limit");
  const u=b.map((v,i)=>v-a[i]),v=c.map((n,i)=>n-a[i]);
  const normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  if(Math.hypot(...normal)>0)out.push([a,b,c]);
}

function parseObj(text:string):Triangle[]{
  const vertices:Vec[]=[],out:Triangle[]=[];
  for(const raw of text.split(/\r?\n/)){
    const fields=raw.replace(/#.*/,"").trim().split(/\s+/);
    if(fields[0]==="v"){
      if(fields.length<4)throw new Error("Invalid OBJ vertex");
      vertices.push(finiteVec(fields.slice(1,4).map(Number)));
      if(vertices.length>MAX_TRIANGLES*3)throw new Error("Mesh exceeds vertex limit");
    }else if(fields[0]==="f"){
      if(fields.length<4)throw new Error("Invalid OBJ face");
      const face=fields.slice(1).map(token=>{
        const index=Number(token.split("/")[0]);
        if(!Number.isInteger(index)||index===0)throw new Error("Invalid OBJ face index");
        const v=vertices[index<0?vertices.length+index:index-1];
        if(!v)throw new Error("OBJ face index outside vertex list");
        return v;
      });
      for(let i=1;i+1<face.length;i++)append(out,face[0],face[i],face[i+1]);
    }
  }
  return out;
}

function parseStl(buffer:ArrayBuffer):Triangle[]{
  const d=new DataView(buffer),out:Triangle[]=[];
  if(buffer.byteLength>=84){
    const count=d.getUint32(80,true);
    const slack=buffer.byteLength-84-count*50;
    if(slack>=0&&slack<=MAX_STL_TRAILING_SLACK){
      if(count>MAX_TRIANGLES)throw new Error("Mesh exceeds triangle limit");
      for(let i=0;i<count;i++){
        const p=84+i*50+12;
        const v=(j:number)=>finiteVec([d.getFloat32(p+j*12,true),d.getFloat32(p+j*12+4,true),d.getFloat32(p+j*12+8,true)]);
        append(out,v(0),v(1),v(2));
      }
      return out;
    }
  }
  const text=new TextDecoder().decode(buffer);
  const pattern=/\bvertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
  let vertices:Vec[]=[];
  for(const m of text.matchAll(pattern)){
    vertices.push(finiteVec([Number(m[1]),Number(m[2]),Number(m[3])]));
    if(vertices.length===3){append(out,vertices[0],vertices[1],vertices[2]);vertices=[];}
  }
  if(vertices.length)throw new Error("Incomplete ASCII STL triangle");
  return out;
}

const identity=():Mat=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
function multiply(a:Mat,b:Mat):Mat{
  return Array.from({length:16},(_,i)=>{const col=i>>2,row=i&3;return a[row]*b[col*4]+a[4+row]*b[col*4+1]+a[8+row]*b[col*4+2]+a[12+row]*b[col*4+3];});
}
function transform(m:Mat,v:Vec):Vec{
  return finiteVec([m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]]);
}

type GltfNode={matrix?:number[];translation?:number[];rotation?:number[];scale?:number[];mesh?:number;children?:number[];skin?:number;weights?:number[]};
type Accessor={bufferView?:number;byteOffset?:number;componentType:number;count:number;type:string;sparse?:unknown;normalized?:boolean};
type BufferView={buffer:number;byteOffset?:number;byteLength:number;byteStride?:number};
type Primitive={attributes:Record<string,number>;indices?:number;mode?:number;targets?:unknown[];extensions?:unknown};
type Gltf={asset?:{version?:string};buffers?:{byteLength:number;uri?:string}[];bufferViews?:BufferView[];accessors?:Accessor[];meshes?:{primitives:Primitive[]}[];nodes?:GltfNode[];scenes?:{nodes?:number[]}[];scene?:number};

function nodeMatrix(node:GltfNode):Mat{
  if(node.matrix){
    if(node.matrix.length!==16||node.matrix.some(n=>!Number.isFinite(n))||node.matrix[3]!==0||node.matrix[7]!==0||node.matrix[11]!==0||node.matrix[15]!==1)throw new Error("Unsupported GLB node matrix");
    return node.matrix;
  }
  const t=finiteVec(node.translation??[0,0,0]),s=finiteVec(node.scale??[1,1,1]);
  const q=node.rotation??[0,0,0,1];
  if(q.length!==4||q.some(n=>!Number.isFinite(n))||Math.abs(Math.hypot(...q)-1)>1e-3)throw new Error("Invalid GLB rotation");
  const [x,y,z,w]=q;
  return [(1-2*y*y-2*z*z)*s[0],(2*x*y+2*z*w)*s[0],(2*x*z-2*y*w)*s[0],0,
    (2*x*y-2*z*w)*s[1],(1-2*x*x-2*z*z)*s[1],(2*y*z+2*x*w)*s[1],0,
    (2*x*z+2*y*w)*s[2],(2*y*z-2*x*w)*s[2],(1-2*x*x-2*y*y)*s[2],0,...t,1];
}

function parseGlb(buffer:ArrayBuffer):Triangle[]{
  const d=new DataView(buffer);
  if(buffer.byteLength<20||d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==buffer.byteLength)throw new Error("Invalid GLB 2.0 header");
  let json:Gltf|undefined,bin:DataView|undefined;
  for(let p=12;p<buffer.byteLength;){
    if(p+8>buffer.byteLength)throw new Error("Truncated GLB chunk");
    const size=d.getUint32(p,true),kind=d.getUint32(p+4,true);p+=8;
    if(size%4||p+size>buffer.byteLength)throw new Error("Invalid GLB chunk length");
    if(kind===0x4e4f534a){
      if(json||p!==20)throw new Error("Invalid GLB JSON chunk");
      json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,p,size))) as Gltf;
    }else if(kind===0x004e4942){
      if(bin)throw new Error("Multiple GLB binary chunks");
      bin=new DataView(buffer,p,size);
    }
    p+=size;
  }
  if(!json||json.asset?.version!=="2.0"||!bin||json.buffers?.length!==1||json.buffers[0].uri!==undefined||json.buffers[0].byteLength>bin.byteLength)throw new Error("GLB must contain one embedded, uncompressed mesh buffer");
  const g=json,binary=bin;
  function accessor(id:number,position:boolean){
    const a=g.accessors?.[id],view=a?.bufferView===undefined?undefined:g.bufferViews?.[a.bufferView];
    if(!a||!view||view.buffer!==0||a.sparse||a.normalized||!Number.isInteger(a.count)||a.count<0||a.count>MAX_TRIANGLES*3)throw new Error("Unsupported GLB accessor");
    if(position?(a.componentType!==5126||a.type!=="VEC3"):(a.type!=="SCALAR"||![5121,5123,5125].includes(a.componentType)))throw new Error("Unsupported GLB accessor type");
    const element=position?12:a.componentType===5121?1:a.componentType===5123?2:4;
    const stride=view.byteStride??element,offset=(view.byteOffset??0)+(a.byteOffset??0);
    const end=offset+Math.max(0,a.count-1)*stride+(a.count?element:0);
    if(![offset,stride,view.byteLength,view.byteOffset??0,a.byteOffset??0].every(n=>Number.isSafeInteger(n)&&n>=0)||stride<element||end>(view.byteOffset??0)+view.byteLength||end>binary.byteLength)throw new Error("GLB accessor exceeds buffer");
    return {count:a.count,position:(i:number)=>{if(i<0||i>=a.count)throw new Error("GLB vertex index outside accessor");const p=offset+i*stride;return finiteVec([binary.getFloat32(p,true),binary.getFloat32(p+4,true),binary.getFloat32(p+8,true)]);},index:(i:number)=>{const p=offset+i*stride;return a.componentType===5121?binary.getUint8(p):a.componentType===5123?binary.getUint16(p,true):binary.getUint32(p,true);}};
  }
  const out:Triangle[]=[],visiting=new Set<number>();
  function visit(id:number,parent:Mat,depth:number){
    const node=g.nodes?.[id];
    if(!node||visiting.has(id)||depth>128)throw new Error("Invalid GLB node hierarchy");
    if(node.skin!==undefined||node.weights)throw new Error("Skinned and morphed meshes are unsupported");
    visiting.add(id);
    const matrix=multiply(parent,nodeMatrix(node));
    if(node.mesh!==undefined){
      const mesh=g.meshes?.[node.mesh];
      if(!mesh)throw new Error("Missing GLB mesh");
      for(const p of mesh.primitives){
        if((p.mode??4)!==4||p.targets?.length||p.extensions)throw new Error("Only static uncompressed GLB triangles are supported");
        const v=accessor(p.attributes.POSITION,true),indices=p.indices===undefined?undefined:accessor(p.indices,false),count=indices?.count??v.count;
        if(count%3)throw new Error("Incomplete GLB triangle");
        for(let i=0;i<count;i+=3){
          const at=(j:number)=>transform(matrix,v.position(indices?indices.index(j):j));
          append(out,at(i),at(i+1),at(i+2));
        }
      }
    }
    for(const child of node.children??[])visit(child,matrix,depth+1);
    visiting.delete(id);
  }
  const roots=g.scenes?.[g.scene??0]?.nodes;
  if(!roots)throw new Error("GLB has no selected scene");
  for(const id of roots)visit(id,identity(),0);
  return out;
}

export function parseMesh(name:string,buffer:ArrayBuffer):Triangle[]{
  if(!buffer.byteLength||buffer.byteLength>MAX_BYTES)throw new Error("Mesh must be 1 byte to 32 MiB");
  const ext=name.toLowerCase().split(".").pop();
  const triangles=ext==="obj"?parseObj(new TextDecoder().decode(buffer)):ext==="stl"?parseStl(buffer):ext==="glb"?parseGlb(buffer):null;
  if(!triangles)throw new Error("Choose an OBJ, STL or GLB file");
  if(!triangles.length)throw new Error("Mesh contains no nondegenerate triangles");
  return triangles;
}

function triangleBox(tri:Triangle,center:Vec,half:number):boolean{
  const v=tri.map(p=>p.map((n,i)=>n-center[i]) as Vec);
  const edge=(a:Vec,b:Vec):Vec=>[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const edges=[edge(v[0],v[1]),edge(v[1],v[2]),edge(v[2],v[0])];
  const basis:Vec[]=[[1,0,0],[0,1,0],[0,0,1]];
  const axes=[...basis,cross(edges[0],edges[1]),...edges.flatMap(e=>basis.map(b=>cross(e,b)))];
  for(const a of axes){
    const r=half*(Math.abs(a[0])+Math.abs(a[1])+Math.abs(a[2]));
    const p=v.map(x=>x[0]*a[0]+x[1]*a[1]+x[2]*a[2]);
    if(Math.min(...p)>r+1e-10||Math.max(...p)<-r-1e-10)return false;
  }
  return true;
}

type Box={start:Vec;end:Vec};
function voxelize(triangles:Triangle[],n:number,fill:boolean):Box[]{
  const cell=2/n,grid=new Uint8Array(n**3);
  const idx=(x:number,y:number,z:number)=>(z*n+y)*n+x;
  for(const tri of triangles){
    const lo=[0,1,2].map(i=>Math.max(0,Math.min(n-1,Math.floor((Math.min(...tri.map(v=>v[i]))+1)/cell))));
    const hi=[0,1,2].map(i=>Math.max(0,Math.min(n-1,Math.floor((Math.max(...tri.map(v=>v[i]))+1)/cell))));
    for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
      if(!grid[idx(x,y,z)]&&triangleBox(tri,[-1+(x+0.5)*cell,-1+(y+0.5)*cell,-1+(z+0.5)*cell],cell/2))grid[idx(x,y,z)]=1;
    }
  }
  if(fill){
    const queue:Vec[]=[];
    const visit=(x:number,y:number,z:number)=>{if(x>=0&&x<n&&y>=0&&y<n&&z>=0&&z<n&&!grid[idx(x,y,z)]){grid[idx(x,y,z)]=2;queue.push([x,y,z]);}};
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){visit(i,j,0);visit(i,j,n-1);visit(i,0,j);visit(i,n-1,j);visit(0,i,j);visit(n-1,i,j);}
    for(let i=0;i<queue.length;i++){const [x,y,z]=queue[i];visit(x-1,y,z);visit(x+1,y,z);visit(x,y-1,z);visit(x,y+1,z);visit(x,y,z-1);visit(x,y,z+1);}
    for(let i=0;i<grid.length;i++)grid[i]=grid[i]===2?0:1;
  }
  const out:Box[]=[];
  const available=(x:number,y:number,z:number)=>grid[idx(x,y,z)]===1;
  for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(!available(x,y,z))continue;
    let ex=x+1,ey=y+1,ez=z+1;
    while(ex<n&&available(ex,y,z))ex++;
    const slab=(x0:number,x1:number,y0:number,y1:number,zz:number)=>{
      for(let yy=y0;yy<y1;yy++)for(let xx=x0;xx<x1;xx++)if(!available(xx,yy,zz))return false;
      return true;
    };
    while(ey<n&&slab(x,ex,ey,ey+1,z))ey++;
    while(ez<n&&slab(x,ex,y,ey,ez))ez++;
    for(let zz=z;zz<ez;zz++)for(let yy=y;yy<ey;yy++)for(let xx=x;xx<ex;xx++)grid[idx(xx,yy,zz)]=0;
    out.push({start:[x,y,z],end:[ex,ey,ez]});
  }
  return out;
}

export function meshCollisionBoxes(triangles:Triangle[],capacity:number,fill:boolean,resolution=MAX_GRID):{objects:WorldForce[];resolution:number;triangles:number}{
  if(!Number.isInteger(capacity)||capacity<1||capacity>16||!Number.isInteger(resolution)||resolution<2||resolution>MAX_GRID||!triangles.length||triangles.length>MAX_TRIANGLES)throw new Error("Invalid mesh conversion budget");
  const min:Vec=[Infinity,Infinity,Infinity],max:Vec=[-Infinity,-Infinity,-Infinity];
  for(const tri of triangles)for(const v of tri)for(let i=0;i<3;i++){min[i]=Math.min(min[i],v[i]);max[i]=Math.max(max[i],v[i]);}
  const span=Math.max(...max.map((v,i)=>v-min[i]));
  if(!Number.isFinite(span)||span<=0)throw new Error("Invalid mesh bounds");
  const center=min.map((v,i)=>v+(max[i]-v)/2);
  const normalized=triangles.map(tri=>tri.map(v=>finiteVec(v.map((n,i)=>(n-center[i])/span*1.6))) as Triangle);
  for(let n=resolution;n>=2;n--){
    const boxes=voxelize(normalized,n,fill);
    if(!boxes.length||boxes.length>capacity)continue;
    return {resolution:n,triangles:triangles.length,objects:boxes.map(({start,end},index)=>({
      id:"mesh-"+index,kind:"solid-box",enabled:true,center:start.map((v,i)=>(v+end[i])/n-1) as Vec,halfExtents:start.map((v,i)=>(end[i]-v)/n) as Vec,radius:Math.max(...start.map((v,i)=>(end[i]-v)/n)),strength:0.5
    }))};
  }
  throw new Error("Mesh cannot fit the available object budget even at minimum resolution");
}
