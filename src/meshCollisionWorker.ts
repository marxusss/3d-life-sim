import { parseMesh, meshCollisionBoxes } from "./meshCollision";
self.onmessage=(event:MessageEvent<{name:string;buffer:ArrayBuffer;capacity:number;fill:boolean}>)=>{
  try{
    const {name,buffer,capacity,fill}=event.data;
    self.postMessage(meshCollisionBoxes(parseMesh(name,buffer),capacity,fill));
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};