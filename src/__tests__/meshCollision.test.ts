import {describe,it,expect} from "vitest";
import {parseMesh,meshCollisionBoxes} from "../meshCollision";
import {worldObjectSignedDistance} from "../worldForces";

function textBuffer(text:string):ArrayBuffer{return new TextEncoder().encode(text).buffer as ArrayBuffer;}
function glbFixture():ArrayBuffer{
  const vertices=new Float32Array([0,0,0,1,0,0,0,1,0]);
  const meta={asset:{version:"2.0"},buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],nodes:[{translation:[2,3,4],children:[1]},{mesh:0,scale:[2,2,2]}],scenes:[{nodes:[0]}],scene:0};
  const json=new TextEncoder().encode(JSON.stringify(meta)),len=Math.ceil(json.length/4)*4;
  const buffer=new ArrayBuffer(12+8+len+8+36),v=new DataView(buffer),bytes=new Uint8Array(buffer);
  v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,buffer.byteLength,true);
  v.setUint32(12,len,true);v.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+len);bytes.set(json,20);
  v.setUint32(20+len,36,true);v.setUint32(24+len,0x004e4942,true);bytes.set(new Uint8Array(vertices.buffer),28+len);
  return buffer;
}
describe("bounded collision mesh conversion",()=>{
  it("parses OBJ negative indices and polygons",()=>{
    const tris=parseMesh("plane.obj",textBuffer("v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4 -3 -2 -1\n"));
    expect(tris).toHaveLength(2);
    expect(tris[1][2]).toEqual([0,1,0]);
  });
  it("parses ASCII and binary STL",()=>{
    const ascii=parseMesh("a.stl",textBuffer("solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid"));
    const b=new ArrayBuffer(134),v=new DataView(b);v.setUint32(80,1,true);v.setFloat32(108,1,true);v.setFloat32(124,1,true);
    expect(parseMesh("b.stl",b)).toEqual(ascii);
  });
  it("applies nested GLB translation and scaling",()=>{
    expect(parseMesh("a.glb",glbFixture())).toEqual([[[2,3,4],[4,3,4],[2,5,4]]]);
  });
  it("fills a closed cube with bounded solid boxes and preserves a hollow interior in surface mode",()=>{
    const cube="v -1 -1 -1\nv 1 -1 -1\nv 1 1 -1\nv -1 1 -1\nv -1 -1 1\nv 1 -1 1\nv 1 1 1\nv -1 1 1\nf 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 2 6 7 3\nf 3 7 8 4\nf 4 8 5 1";
    const triangles=parseMesh("cube.obj",textBuffer(cube));
    const solid=meshCollisionBoxes(triangles,16,true,8),shell=meshCollisionBoxes(triangles,16,false,8);
    expect(solid.objects.length).toBeLessThanOrEqual(16);
    expect(solid.objects.some(o=>worldObjectSignedDistance([0,0,0],o)<0)).toBe(true);
    expect(shell.objects.every(o=>worldObjectSignedDistance([0,0,0],o)>0)).toBe(true);
    expect(solid.objects.every(o=>o.kind==="solid-box"&&o.enabled)).toBe(true);
    expect(meshCollisionBoxes(triangles,1,true,8).objects).toHaveLength(1);
  });
  it("rejects invalid indices, nonfinite vertices and truncated GLB",()=>{
    expect(()=>parseMesh("bad.obj",textBuffer("v 0 0 0\nf 1 2 3"))).toThrow();
    expect(()=>parseMesh("bad.obj",textBuffer("v Infinity 0 0\nf 1 1 1"))).toThrow();
    expect(()=>parseMesh("bad.glb",glbFixture().slice(0,-1))).toThrow();
  });
  it("accepts a binary STL with bounded trailing padding bytes",()=>{
    const ascii=parseMesh("a.stl",textBuffer("solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid"));
    const b=new ArrayBuffer(138),v=new DataView(b);v.setUint32(80,1,true);v.setFloat32(108,1,true);v.setFloat32(124,1,true);
    expect(parseMesh("b.stl",b)).toEqual(ascii);
  });
  it("parses GLB indexed accessors with byteStride padding",()=>{
    const bin=new ArrayBuffer(56),v=new DataView(bin);
    v.setFloat32(16,1,true);v.setFloat32(36,1,true);
    v.setUint16(48,2,true);v.setUint16(50,1,true);v.setUint16(52,0,true);
    const meta={asset:{version:"2.0"},buffers:[{byteLength:56}],bufferViews:[{buffer:0,byteOffset:0,byteLength:48,byteStride:16},{buffer:0,byteOffset:48,byteLength:6}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3"},{bufferView:1,componentType:5123,count:3,type:"SCALAR"}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],scene:0};
    const json=new TextEncoder().encode(JSON.stringify(meta)),len=Math.ceil(json.length/4)*4;
    const buffer=new ArrayBuffer(12+8+len+8+56),bv=new DataView(buffer),bytes=new Uint8Array(buffer);
    bv.setUint32(0,0x46546c67,true);bv.setUint32(4,2,true);bv.setUint32(8,buffer.byteLength,true);
    bv.setUint32(12,len,true);bv.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+len);bytes.set(json,20);
    bv.setUint32(20+len,56,true);bv.setUint32(24+len,0x004e4942,true);bytes.set(new Uint8Array(bin),28+len);
    expect(parseMesh("i.glb",buffer)).toEqual([[[0,1,0],[1,0,0],[0,0,0]]]);
  });
});