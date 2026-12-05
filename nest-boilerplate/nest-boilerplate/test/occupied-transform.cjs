const ts=require('typescript');
module.exports={process(source,filename){
 const fault=process.env.SF_OCCUPIED_ENGINEERING_FAULT;
 if(fault&&filename.endsWith('occupied-cpu-component-engine.ts')){
  const mutations={
   processing:['const delay = sample(\n      distribution,','const delay = sample(\n      calibration?.occupiedBindings[c.node.definition.id] ? {kind:"constant",valueMs:10} : distribution,'],
   double:['schedule(now + delay, 1, () => {\n        if (c.state === "done") return;','schedule(now + delay + (calibration?.occupiedBindings[c.node.definition.id] ? .2 : 0), 1, () => {\n        if (c.state === "done") return;'],
   children:['if (calibration?.occupiedBindings[def.id]) releaseSlot(c, true);','/* deliberate fault: hold slot until child finishes */'],
   timeout:['function expire(ctx: Context) {','function expire(ctx: Context) { for (const c of ctx.calls) releaseSlot(c, true);'],
   release:['if (!c.slotOwned) return;','/* deliberate fault: allow second slot release */'],
  };
  if(mutations[fault]){const [a,b]=mutations[fault];if(!source.includes(a))throw Error('Fault anchor missing');source=source.replace(a,b);process.stderr.write('OCCUPIED_FAULT_INJECTED:'+fault+'\n');}
 }
 return{code:ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,sourceMap:true},fileName:filename}).outputText};
}};
