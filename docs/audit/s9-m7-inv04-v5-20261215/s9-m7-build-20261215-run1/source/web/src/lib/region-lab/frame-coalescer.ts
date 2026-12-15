/** At most one pending animation frame; flush preserves the final gesture before commit. */
export function createFrameCoalescer<T>(schedule:(fn:()=>void)=>number,cancelFrame:(id:number)=>void,apply:(value:T)=>void){
  let frame:number|null=null;
  let pending:{value:T}|null=null;
  const flush=()=>{if(frame!==null){cancelFrame(frame);frame=null;}const next=pending;pending=null;if(next)apply(next.value);};
  return {
    push(value:T){pending={value};if(frame===null)frame=schedule(()=>{frame=null;const next=pending;pending=null;if(next)apply(next.value);});},
    flush,
    cancel(){if(frame!==null)cancelFrame(frame);frame=null;pending=null;},
  };
}
