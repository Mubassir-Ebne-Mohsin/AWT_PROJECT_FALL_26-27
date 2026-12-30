export interface LocalRevisionIdentity {
  owner:string;
  experimentId:string|undefined;
  editVersion:number;
  name:string;
  description:string;
  pendingDnsEdits:string;
}
/** A late response may update revision metadata, but must never replace a different/newer draft. */
export function classifyRevisionRecovery(submitted:LocalRevisionIdentity,current:LocalRevisionIdentity,keepLocal:boolean):"ignore"|"preserve"|"replace" {
  if(current.owner!==submitted.owner||current.experimentId!==submitted.experimentId)return "ignore";
  return keepLocal||current.editVersion!==submitted.editVersion||current.name!==submitted.name||current.description!==submitted.description||current.pendingDnsEdits!==submitted.pendingDnsEdits?"preserve":"replace";
}
