export const CONTACT_WORDS=4;
export const CONTACT_GRID_SIDE=64;
export type ContactBond={partnerSlotId:number;partnerLifetime:number};
export function readContactBond(values:Uint32Array|undefined,id:number,serial:number):ContactBond|null{
  if(!values||id<0||id*CONTACT_WORDS+CONTACT_WORDS>values.length||!serial)return null;
  const i=id*CONTACT_WORDS;
  return values[i]===serial&&values[i+1]&&values[i+2]?{partnerSlotId:values[i+1]-1,partnerLifetime:values[i+2]}:null;
}
export const contactBondShader=`
@group(0) @binding(14) var<storage,read_write> contacts:array<vec4u>;
@group(0) @binding(15) var<storage,read_write> contact_grid:array<atomic<u32>>;

fn contact_cell(position:vec3f)->u32{
  let side=u32(clamp(ceil(2.0/max(0.00001,params.contact.x)),1.0,${CONTACT_GRID_SIDE}.0));
  let shift=f32(params.tick%2u)*0.5;
  let cell=vec3u(clamp(floor((position+vec3f(1.0))*0.5*f32(side)+vec3f(shift)),vec3f(0.0),vec3f(f32(side-1u))));
  return (cell.z*side+cell.y)*side+cell.x;
}
fn contact_alive(local_id:u32)->bool{
  return bond_positions[local_id].w>=0.0&&lineage_by_id[local_id].x!=0u&&lineage_by_id[local_id].x!=0xffffffffu;
}

@compute @workgroup_size(256)
fn validate_contacts(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count){return;}
  let serial=lineage_by_id[i].x;
  let record=contacts[i];
  if(!contact_alive(i)||record.x!=serial||record.y==0u){
    contacts[i]=vec4u(serial,0u,0u,0u);
    return;
  }
  let partner_id=record.y-1u;
  if(partner_id<params.identity_offset||partner_id-params.identity_offset>=params.count){
    contacts[i]=vec4u(serial,0u,0u,0u);
    return;
  }
  let j=partner_id-params.identity_offset;
  if(j==i||!contact_alive(j)||lineage_by_id[j].x!=record.z||distance(bond_positions[i].xyz,bond_positions[j].xyz)>params.contact.z){
    contacts[i]=vec4u(serial,0u,0u,0u);
  }
}

@compute @workgroup_size(256)
fn claim_contact_first(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count||!contact_alive(i)||contacts[i].y!=0u){return;}
  atomicMax(&contact_grid[contact_cell(bond_positions[i].xyz)*2u],i+1u);
}
@compute @workgroup_size(256)
fn claim_contact_second(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count||!contact_alive(i)||contacts[i].y!=0u){return;}
  let cell=contact_cell(bond_positions[i].xyz)*2u;
  if(atomicLoad(&contact_grid[cell])!=i+1u){atomicMax(&contact_grid[cell+1u],i+1u);}
}
@compute @workgroup_size(256)
fn form_contacts(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count||!contact_alive(i)){return;}
  let cell=contact_cell(bond_positions[i].xyz)*2u;
  if(atomicLoad(&contact_grid[cell])!=i+1u){return;}
  let second=atomicLoad(&contact_grid[cell+1u]);
  if(second==0u){return;}
  let j=second-1u;
  if(distance(bond_positions[i].xyz,bond_positions[j].xyz)>params.contact.x){return;}
  contacts[i]=vec4u(lineage_by_id[i].x,params.identity_offset+j+1u,lineage_by_id[j].x,0u);
  contacts[j]=vec4u(lineage_by_id[j].x,params.identity_offset+i+1u,lineage_by_id[i].x,0u);
}
@compute @workgroup_size(256)
fn contact_impulses(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=params.count||!contact_alive(i)){return;}
  let record=contacts[i];
  if(record.y==0u){return;}
  let j=record.y-1u-params.identity_offset;
  if(j<=i||j>=params.count){return;}
  let delta=bond_positions[j].xyz-bond_positions[i].xyz;
  let len=length(delta);
  var direction=vec3f(0.0);
  if(len>0.000001){direction=delta/len;}else{
    direction[activity_hash(i+params.identity_offset)%3u]=1.0;
  }
  var rate=1.0;
  let threshold=u32(round(params.dormancy.x*f32(CAPACITY)));
  if(threshold>0u&&(energy_by_id[i+params.identity_offset]<=threshold||energy_by_id[j+params.identity_offset]<=threshold)){rate=params.dormancy.y;}
  let amount=clamp((len-params.contact.y)*params.contact.w*params.elapsed*rate,-0.02,0.02);
  let impulse=vec3i(round(direction*amount*BOND_SCALE));
  for(var c=0u;c<3u;c++){
    atomicAdd(&bond_impulses[i*3u+c],impulse[c]);
    atomicAdd(&bond_impulses[j*3u+c],-impulse[c]);
  }
}
`;
