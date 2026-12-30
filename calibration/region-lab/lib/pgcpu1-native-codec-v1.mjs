import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {pgCpu1LocalNanoseconds} from './pgcpu1-physical-clock-contract-v1.mjs';

const check=(value,code)=>{if(!value)throw new Error(`PGCPU1_NATIVE_${code}`);};
const id=value=>typeof value==='string'&&/^[a-z0-9-]{1,96}$/.test(value);
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const boundInventories=new WeakSet();
const operations={worker:['open','set','settings','oracle','query','end'],sampler:['sample'],containment:['stop','verify']};

/** Hash external inventory bytes and actual file bytes through an injected reader.
 * This proves byte agreement, not owner approval, launch identity or execution. */
export function bindPgCpu1NativeInventory({inventoryBytes,expectedSha256,readBytes}){
  check(typeof readBytes==='function'&&sha(expectedSha256)&&(Buffer.isBuffer(inventoryBytes)||typeof inventoryBytes==='string')&&Buffer.byteLength(inventoryBytes)<=65536&&pgCpu1Hash(inventoryBytes)===expectedSha256,'INVENTORY_HASH');
  const inventory=JSON.parse(inventoryBytes.toString());
  const roles=['node','pg-driver','worker-source','sampler-source','broker-source','broker-binary','helper-source','helper-binary'];
  check(inventory.format==='pgcpu1-native-inventory-v1'&&Array.isArray(inventory.files)&&inventory.files.length===roles.length,'INVENTORY_SCHEMA');
  const files=[];const seen=new Set();const paths=new Set();let total=0;
  for(const file of inventory.files){
    check(file&&roles.includes(file.role)&&!seen.has(file.role)&&typeof file.path==='string'&&file.path.length<=1024&&file.path.length>0&&!/[\r\n\0]/.test(file.path)&&!/(^|[\\/])\.env(?:[.\\/]|$)/i.test(file.path)&&!paths.has(file.path)&&sha(file.sha256),'INVENTORY_FILE');
    seen.add(file.role);paths.add(file.path);const bytes=readBytes(file.path);
    check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=128*1024*1024,'FILE_BYTES');total+=bytes.length;check(total<=256*1024*1024&&pgCpu1Hash(bytes)===file.sha256,'FILE_HASH');
    files.push({...file,bytes:bytes.length});
  }
  const binding=Object.freeze({format:inventory.format,inventorySha256:expectedSha256,files:Object.freeze(files.map(Object.freeze)),physicalExecutionAuthorized:false});boundInventories.add(binding);return binding;
}

/** An import-safe RPC endpoint, with no process, SQL, timer or network defaults.
 * Parent authoritative deadlines remain opaque tokens in the remote domain. */
export class PgCpu1NativeEndpoint {
  #context;#service;#nowNs;#origin;#last=0;#request=0;#reply=0;#active=new Set();#failed=false;#cutoff=null;#bytes=0;#records=[];
  constructor({mode,context,service,nowNs,inventory}){
    check(boundInventories.has(inventory)&&mode==='source-engineering'&&context&&context.binarySha256===inventory.files.find(f=>f.role==='node').sha256&&Object.hasOwn(operations,context.role)&&['runId','generation','scopeToken','parentDomain','remoteDomain'].every(k=>id(context[k]))&&context.parentDomain!==context.remoteDomain&&sha(context.binarySha256)&&typeof service?.dispatch==='function'&&typeof nowNs==='function','ENDPOINT_CONFIG');
    this.#context=Object.freeze({...context});this.#service=service;this.#nowNs=nowNs;this.#origin=nowNs();check(typeof this.#origin==='bigint'&&this.#origin>=0n,'CLOCK_ORIGIN');
  }
  #clock(){const t=pgCpu1LocalNanoseconds(this.#origin,this.#nowNs(),this.#context.remoteDomain).localMs;check(t>=this.#last,'CLOCK_REGRESSION');this.#last=t;return t;}
  async handle(request){
    let accepted=false;try{
      const received=this.#clock();check(request&&request.protocol==='pgcpu1-bridge-v1'&&Object.keys(this.#context).every(k=>request[k]===this.#context[k])&&operations[this.#context.role].includes(request.op),'REQUEST_CONTEXT');
      check(Number.isSafeInteger(request.requestId)&&request.requestId===this.#request+1&&request.requestId<=100000&&Number.isFinite(request.parentSentMs)&&request.parentSentMs>=0&&Number.isFinite(request.deadlineParentMs)&&request.deadlineParentMs>request.parentSentMs&&request.deadlineParentMs-request.parentSentMs<=5000,'REQUEST_ORDER');
      const cleanup=['end','stop','verify'].includes(request.op);check((!this.#failed||cleanup)&&this.#active.size<64,'ENDPOINT_FENCE');
      if(cleanup){check(this.#cutoff===null||this.#cutoff===request.deadlineParentMs,'CUTOFF_RESET');this.#cutoff=request.deadlineParentMs;}else check(this.#cutoff===null,'AFTER_CLEANUP');
      const size=Buffer.byteLength(JSON.stringify(request));check(size<=65536&&this.#bytes+size<=64*1024*1024,'REQUEST_BYTES');this.#bytes+=size;
      this.#request=request.requestId;this.#active.add(request.requestId);accepted=true;
      const payload=await this.#service.dispatch(request.op,structuredClone(request.payload),{requestId:request.requestId,context:this.#context,now:()=>this.#clock(),remoteReceivedMs:received,cutoffParentMs:this.#cutoff});
      const reply={...this.#context,protocol:request.protocol,requestId:request.requestId,op:request.op,remoteSequence:++this.#reply,remoteReceivedMs:received,remoteSentMs:this.#clock(),payload:structuredClone(payload)};
      const raw=JSON.stringify(reply);check(Buffer.byteLength(raw)<=65536&&this.#bytes+Buffer.byteLength(raw)<=64*1024*1024,'REPLY_BYTES');this.#bytes+=Buffer.byteLength(raw);
      this.#records.push({requestId:request.requestId,op:request.op,sha256:pgCpu1Hash(raw)});this.#active.delete(request.requestId);return reply;
    }catch{this.#failed=true;if(accepted)this.#records.push({requestId:request.requestId,op:request.op,unconfirmed:true});throw new Error('PGCPU1_NATIVE_ENDPOINT_FAILED');}
  }
  snapshot(){return {pending:[...this.#active],failed:this.#failed,cutoffParentMs:this.#cutoff,records:structuredClone(this.#records),physicalExecutionAuthorized:false};}
}
