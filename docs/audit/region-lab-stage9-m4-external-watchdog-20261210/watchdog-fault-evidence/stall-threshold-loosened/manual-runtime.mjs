/** Bounded fake clock for OFFLINE verification. Never physical evidence. */
export function createManualRuntime({maxEvents=500000}={}){
 if(!Number.isInteger(maxEvents)||maxEvents<1||maxEvents>2000000)throw Error('INVALID_FAKE_EVENT_BUDGET');let time=0,serial=0,steps=0;const heap=[],owned=new Set(),events=[];
 const before=(a,b)=>a.at<b.at||a.at===b.at&&(a.priority<b.priority||a.priority===b.priority&&a.serial<b.serial);
 const push=row=>{heap.push(row);let i=heap.length-1;while(i){const parent=(i-1)>>1;if(!before(heap[i],heap[parent]))break;[heap[i],heap[parent]]=[heap[parent],heap[i]];i=parent;}};
 const pop=()=>{const first=heap[0],last=heap.pop();if(heap.length){heap[0]=last;let i=0;while(true){let j=i,left=i*2+1,right=left+1;if(left<heap.length&&before(heap[left],heap[j]))j=left;if(right<heap.length&&before(heap[right],heap[j]))j=right;if(j===i)break;[heap[i],heap[j]]=[heap[j],heap[i]];i=j;}}return first;};
 return Object.freeze({scope:'OFFLINE_FAKE',physicalProvenanceVerified:false,now:()=>time,
  at(at,fn,priority=3){if(!Number.isFinite(at)||at<time||typeof fn!=='function'||!Number.isInteger(priority)||priority<0||priority>3)throw Error('INVALID_FAKE_TIMER');if(owned.size>=200000||heap.length>=400000)throw Error('FAKE_PENDING_BUDGET');const row={at,fn,priority,serial:serial++,cancelled:false};owned.add(row);push(row);return()=>{row.cancelled=true;owned.delete(row);};},
  runUntil(end){if(!Number.isFinite(end)||end<time)throw Error('FAKE_CLOCK_REVERSED');while(heap.length&&heap[0].at<=end){const row=pop();if(row.cancelled)continue;if(++steps>maxEvents)throw Error('FAKE_EVENT_BUDGET');owned.delete(row);time=row.at;row.fn();}time=end;},
  emit(event){if(events.length>=maxEvents)throw Error('FAKE_JOURNAL_BUDGET');events.push(structuredClone(event));},events:()=>structuredClone(events),pending:()=>owned.size,steps:()=>steps,
 });
}
