/** Qualification-only private authority. Importing this module performs no I/O.
 * Hashes are out-of-band review pins, not secrets or proof of human consent.
 * No activation writer, CLI, compiler, process or SQL launcher lives here. */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {qualificationPlans} from './pgcpu1-qualification-review-binding-v1.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_AUTH_${c}`);};
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
const parents=new WeakMap(),cells=new WeakMap();
export const PGCPU1_EXECUTION_PATHS=freeze({packet:'calibration/region-lab/pgcpu1-qualification-execution.v1.proposed.json',receipt:'calibration/region-lab/approval.pgcpu1-qualification-v1.json',registration:'calibration/region-lab/pgcpu1-qualification-registration.v1.json',state:'calibration/region-lab/pgcpu1-private-execution-v1'});
const json=(b,pin,cap=2*1024*1024)=>{check(Buffer.isBuffer(b)&&b.length<=cap&&sha(pin)&&hash(b)===pin,'BYTES');return JSON.parse(b.toString());};
function realIO(root){
 const base=fs.realpathSync(root),inside=p=>p===base||p.toLowerCase().startsWith(base.toLowerCase()+path.sep);
 const resolve=p=>{check(typeof p==='string'&&!/[\0\r\n]/.test(p)&&!/(^|[\\/])\.env(?:[.\\/]|$)/i.test(p),'PATH');return path.resolve(base,p);};
 const safeState=(name,missing=false)=>{check(/^[a-z0-9.-]+$/.test(name),'STATE_NAME');const dir=resolve(PGCPU1_EXECUTION_PATHS.state);check(fs.existsSync(dir)&&inside(fs.realpathSync(dir))&&fs.realpathSync(dir).toLowerCase()===dir.toLowerCase(),'STATE_DIRECTORY');const p=path.join(dir,name);check(missing&&!fs.existsSync(p)||fs.realpathSync(p).toLowerCase()===p.toLowerCase(),'STATE_LINK');return p;};
 return {read:p=>{const f=resolve(p);check(fs.realpathSync(f).toLowerCase()===f.toLowerCase(),'INPUT_LINK');return fs.readFileSync(f);},readState:n=>fs.readFileSync(safeState(n)),existsState:n=>fs.existsSync(path.join(resolve(PGCPU1_EXECUTION_PATHS.state),n)),
  createState:(n,b)=>{const p=safeState(n,true),fd=fs.openSync(p,'wx');try{fs.writeFileSync(fd,b);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}},root:base};
}
function inspect(io,pins,runtime){
 check(pins&&['packetSha256','receiptSha256','registrationSha256'].every(k=>sha(pins[k])),'TRUST_PINS');
 const pb=io.read(PGCPU1_EXECUTION_PATHS.packet),rb=io.read(PGCPU1_EXECUTION_PATHS.receipt),gb=io.read(PGCPU1_EXECUTION_PATHS.registration);
 const p=json(pb,pins.packetSha256),r=json(rb,pins.receiptSha256),g=json(gb,pins.registrationSha256);
 check(p.format==='pgcpu1-qualification-execution-package-v1'&&p.phase==='qualification-only'&&p.reviewStatus==='SOURCE_ACCEPTED'&&Array.isArray(p.blockers)&&p.blockers.length===0&&p.compilationAuthorized===false&&p.fittingAuthorized===false&&p.automaticRetry===false&&/^pgcpu1-qual-[a-z0-9-]{1,48}$/.test(p.runId),'PACKAGE');
 check(p.methodSha256==='7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b'&&p.protocolSha256==='7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694','METHOD');
 check(r.format==='pgcpu1-qualification-owner-receipt-v1'&&r.ownerAuthorized===true&&r.nativeExecutionAuthorized===true&&r.attemptsAuthorized===1&&r.automaticRetry===false&&r.compilationAuthorized===false&&r.fittingAuthorized===false&&r.runId===p.runId&&r.packetSha256===pins.packetSha256&&r.registrationSha256===pins.registrationSha256,'RECEIPT');
 check(g.format==='pgcpu1-qualification-registration-v1'&&g.packetSha256===pins.packetSha256&&g.runId===p.runId&&/^[a-f0-9]{32}$/.test(g.nonce)&&g.attemptsAuthorized===1&&g.automaticRetry===false,'REGISTRATION');
 check(Array.isArray(p.inputs)&&p.inputs.length>=12&&p.inputs.length<=512,'INPUTS');const seen=new Set();let total=0;
 for(const f of p.inputs){check(f&&typeof f.path==='string'&&typeof f.role==='string'&&sha(f.sha256)&&!seen.has(f.path.toLowerCase()),'INPUT_SCHEMA');seen.add(f.path.toLowerCase());const b=io.read(f.path);check(Buffer.isBuffer(b)&&b.length===f.bytes&&b.length<=128*1024*1024&&hash(b)===f.sha256,'INPUT_PIN');total+=b.length;check(total<=512*1024*1024,'INPUT_CAP');}
 const role=k=>{const found=p.inputs.filter(x=>x.role===k);check(found.length===1,'ROLE:'+k);return found[0];};
 check(role('method').sha256===p.methodSha256&&role('protocol').sha256===p.protocolSha256,'METHOD_FILES');
 const method=JSON.parse(io.read(role('method').path));check(JSON.stringify(p.validity)===JSON.stringify(method.unchangedAcceptance.validity)&&JSON.stringify(p.workload)===JSON.stringify(method.workload)&&JSON.stringify(p.qualification)===JSON.stringify(method.qualification),'GATES');
 const planBytes=io.read(role('plans').path);check(g.plansSha256===hash(planBytes)&&planBytes.toString()===JSON.stringify(qualificationPlans(),null,2)+'\n','PLANS');
 check(p.runtime&&p.runtime.version===runtime.version&&p.runtime.platform===runtime.platform&&p.runtime.arch===runtime.arch&&p.runtime.nodeSha256===runtime.nodeSha256&&role('node').sha256===runtime.nodeSha256,'RUNTIME');
 for(const k of ['authority','worker-entry','launch-binding','managed-cluster','broker-binary','helper-binary','native-inventory','source-closure'])role(k);
 check(role('authority').path==='calibration/region-lab/lib/pgcpu1-execution-authority-v1.mjs'&&role('worker-entry').path==='calibration/region-lab/lib/pgcpu1-authorized-thread-entry-v1.mjs'&&role('launch-binding').path==='calibration/region-lab/lib/pgcpu1-authorized-launch-v1.mjs'&&role('managed-cluster').path==='calibration/region-lab/lib/pgcpu1-authorized-cluster-v1.mjs','ENTRY_PATHS');
 return {p:freeze(p),r:freeze(r),g:freeze(g),plans:freeze(JSON.parse(planBytes)),role};
}
function make({io,pins,runtime,ownerPid,testOnly}){
 check(Number.isSafeInteger(ownerPid)&&ownerPid>0,'PID');const verified=inspect(io,pins,runtime);
 const state={io,pins:freeze({...pins}),runtime:freeze({...runtime}),ownerPid,testOnly,...verified,consumed:false,ledgerBytes:null,active:null,next:0,fenced:false};
 const publicView=freeze({runId:state.p.runId,testOnly,physicalExecutionAuthorized:false,attemptConsumed:false});parents.set(publicView,state);return publicView;
}
/** Read-only until consumePgCpu1Attempt is explicitly called. This cannot load
 * the blocked review draft or any historical authorization namespace. */
export function loadPgCpu1ExecutionAuthority({root,pins}){
 const io=realIO(root);return make({io,pins,runtime:{version:process.version,platform:process.platform,arch:process.arch,nodeSha256:hash(fs.readFileSync(process.execPath))},ownerPid:process.pid,testOnly:false});
}
/** Injected engineering authority never passes a native assertion. */
export function createPgCpu1TestAuthority({io,pins,runtime,ownerPid}){return make({io,pins,runtime,ownerPid,testOnly:true});}
function parent(a){const s=parents.get(a);check(s,'PRIVATE_PARENT');return s;}
function ledger(s){check(s.consumed&&s.ledgerBytes&&hash(s.io.readState('attempt-consumed.json'))===hash(s.ledgerBytes),'LEDGER');}
function controls(s){for(const [key,name]of [['packetSha256','packet'],['receiptSha256','receipt'],['registrationSha256','registration']])check(hash(s.io.read(PGCPU1_EXECUTION_PATHS[name]))===s.pins[key],'CONTROL_DRIFT');ledger(s);}
function stable(s,full=true){try{if(full)inspect(s.io,s.pins,s.runtime);controls(s);}catch(e){s.fenced=true;throw e;}}
export function consumePgCpu1Attempt(authority){
 const s=parent(authority);check(!s.consumed&&!s.fenced&&!s.io.existsState('attempt-consumed.json'),'ATTEMPT_ALREADY_CONSUMED');inspect(s.io,s.pins,s.runtime);
 const body={format:'pgcpu1-private-attempt-v1',runId:s.p.runId,...s.pins,ownerPid:s.ownerPid,nonce:s.g.nonce,attemptConsumed:true};const b=Buffer.from(JSON.stringify(body)+'\n');
 // Mark locally before exclusive creation; failure is never retryable in this context.
 s.consumed=true;s.fenced=true;s.io.createState('attempt-consumed.json',b);s.ledgerBytes=b;s.fenced=false;ledger(s);
 return freeze({...body,physicalExecutionAuthorized:!s.testOnly});
}
export function beginPgCpu1Cell(authority,index){
 const s=parent(authority);stable(s);check(!s.fenced&&s.active===null&&index===s.next&&index<s.plans.length,'CELL_ORDER');
 const plan=s.plans[index],scopeToken=hash(Buffer.from(`${s.g.nonce}:${index}`)).slice(0,32),context={runId:s.p.runId,generation:plan.cellId,scopeToken,parentDomain:`pgcpu1-parent-${s.ownerPid}`,binarySha256:s.runtime.nodeSha256};
 const cell=freeze({context,cellId:plan.cellId,index,plan,launchToken:scopeToken,ownerPid:s.ownerPid,testOnly:s.testOnly});
 cells.set(cell,{parent:s,index,context,closed:false,closePersisted:false,revocation:new Int32Array(new SharedArrayBuffer(4)),issued:new Set(),operations:new Set()});s.active=cell;return cell;
}
export function assertPgCpu1CellPermit(cell,{action,native=false,context}={}){
 const c=cells.get(cell);check(c,'PRIVATE_CELL');const s=c.parent;check(s.active===cell&&JSON.stringify(context??c.context)===JSON.stringify(c.context),'CELL_CONTEXT');check(!native||!s.testOnly,'TEST_ONLY');
 check(['prepare','launch','broker-start','helper','worker','sampler','sql','sample','cleanup','verify'].includes(action),'ACTION');
 if(!['cleanup','verify'].includes(action)){stable(s,['prepare','launch','broker-start','worker','sampler'].includes(action));check(!s.fenced&&!c.closed&&!s.io.existsState(`cell-${c.index}-closed.json`),'FENCED');}
 if(['prepare','launch','broker-start'].includes(action)){check(!c.operations.has(action),'DUPLICATE_START');c.operations.add(action);}
 return freeze({testOnly:s.testOnly,runId:s.p.runId,cellId:cell.cellId,ownerPid:s.ownerPid});
}
export function closePgCpu1Cell(cell){
 const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');Atomics.store(c.revocation,0,1);c.closed=true;if(c.closePersisted)return;
 try{c.parent.io.createState(`cell-${c.index}-closed.json`,Buffer.from(JSON.stringify({scopeToken:c.context.scopeToken,ownerPid:c.parent.ownerPid})+'\n'));c.closePersisted=true;}catch(e){c.parent.fenced=true;throw e;}
}
export function issuePgCpu1ChildTicket(cell,{role,threadId,nonce}){
 const c=cells.get(cell);assertPgCpu1CellPermit(cell,{action:role});check(['worker','sampler'].includes(role)&&Number.isSafeInteger(threadId)&&threadId>0&&nonce===`${cell.launchToken}-${role}`&&!c.issued.has(role),'CHILD_ROLE');
 const s=c.parent,ticket={format:'pgcpu1-child-ticket-v1',...s.pins,root:s.io.root,index:c.index,role,threadId,ownerPid:s.ownerPid,nonce,context:{...c.context,role},entrySha256:s.role('worker-entry').sha256,inventorySha256:s.role('native-inventory').sha256,manifestSha256:s.role('source-closure').sha256,rootIdsSha256:hash(Buffer.from(JSON.stringify(s.plans[c.index].roots.map(r=>r.id)))),ledgerSha256:hash(s.ledgerBytes)};
 const bytes=Buffer.from(JSON.stringify(ticket)+'\n');s.io.createState(`cell-${c.index}-${role}.json`,bytes);c.issued.add(role);return freeze(ticket);
}
function verifyChild({io,pins,runtime,ticket,ownerPid,threadId,role,nonce,testOnly,revocationBuffer}){
 ticket=freeze(structuredClone(ticket));pins=freeze({...pins});runtime=freeze({...runtime});check(revocationBuffer instanceof SharedArrayBuffer&&revocationBuffer.byteLength===4,'REVOCATION_BUFFER');const revoked=new Int32Array(revocationBuffer);check(Atomics.load(revoked,0)===0,'CHILD_CLOSED');
 check(ticket?.format==='pgcpu1-child-ticket-v1'&&ticket.ownerPid===ownerPid&&ticket.threadId===threadId&&['worker','sampler'].includes(role)&&ticket.role===role&&ticket.nonce===nonce&&['packetSha256','receiptSha256','registrationSha256'].every(k=>ticket[k]===pins[k]),'CHILD_IDENTITY');
 const v=inspect(io,pins,runtime),lb=io.readState('attempt-consumed.json'),l=JSON.parse(lb);check(hash(lb)===ticket.ledgerSha256&&l.ownerPid===ownerPid&&l.nonce===v.g.nonce&&l.runId===v.p.runId&&l.attemptConsumed===true&&['packetSha256','receiptSha256','registrationSha256'].every(k=>l[k]===pins[k]),'CHILD_LEDGER');
 const index=ticket.index;check(Number.isInteger(index)&&index>=0&&index<v.plans.length&&ticket.context.runId===v.p.runId&&ticket.context.generation===v.plans[index].cellId&&ticket.context.scopeToken===hash(Buffer.from(`${v.g.nonce}:${index}`)).slice(0,32)&&ticket.context.parentDomain===`pgcpu1-parent-${ownerPid}`&&ticket.context.binarySha256===runtime.nodeSha256&&ticket.context.role===role&&ticket.entrySha256===v.role('worker-entry').sha256&&ticket.inventorySha256===v.role('native-inventory').sha256&&ticket.manifestSha256===v.role('source-closure').sha256&&ticket.rootIdsSha256===hash(Buffer.from(JSON.stringify(v.plans[index].roots.map(r=>r.id)))),'CHILD_CONTEXT');
 check(!io.existsState(`cell-${index}-closed.json`)&&io.readState(`cell-${index}-${role}.json`).toString()===JSON.stringify(ticket)+'\n','CHILD_SLOT');
 io.createState(`cell-${index}-${role}-claimed.json`,Buffer.from(JSON.stringify({ownerPid,threadId,nonce})+'\n'));
 return freeze({context:ticket.context,testOnly,assertQuery:()=>{check(Atomics.load(revoked,0)===0,'CHILD_CLOSED');check(!io.existsState(`cell-${index}-closed.json`),'CHILD_CLOSED');for(const [key,name]of [['packetSha256','packet'],['receiptSha256','receipt'],['registrationSha256','registration']])check(hash(io.read(PGCPU1_EXECUTION_PATHS[name]))===pins[key],'CHILD_CONTROL_DRIFT');check(hash(io.readState('attempt-consumed.json'))===ticket.ledgerSha256,'CHILD_LEDGER_DRIFT');}});
}
export function verifyPgCpu1ChildTicket({ticket,ownerPid,threadId,role,nonce,revocationBuffer}){
 check(ownerPid===process.pid,'CHILD_PROCESS');const io=realIO(ticket.root);return verifyChild({io,pins:ticket,runtime:{version:process.version,platform:process.platform,arch:process.arch,nodeSha256:hash(fs.readFileSync(process.execPath))},ticket,ownerPid,threadId,role,nonce,revocationBuffer,testOnly:false});
}
export function verifyPgCpu1TestChildTicket(options){return verifyChild({...options,testOnly:true});}
export function finishPgCpu1Cell(cell,result){
 const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');closePgCpu1Cell(cell);const s=c.parent;
 const good=result?.context?.scopeToken===c.context.scopeToken&&result.state==='DONE'&&result.cleanup?.cleanupComplete===true&&result.qualificationWindow?.complete===true&&result.drainCheckpoint?.complete===true&&result.cooldown?.complete===true&&Array.isArray(result.issues)&&result.issues.length===0;
 if(!good)s.fenced=true;s.active=null;s.next++;return freeze({mayContinue:good&&!s.fenced&&s.next<s.plans.length,cellsFinished:s.next,fenced:s.fenced,qualificationAccepted:false});
}
export function abortPgCpu1Authority(authority){const s=parent(authority);s.fenced=true;if(s.active)closePgCpu1Cell(s.active);}
export function inspectPgCpu1Authority(authority){const s=parent(authority);return freeze({runId:s.p.runId,attemptConsumed:s.consumed,testOnly:s.testOnly,fenced:s.fenced,cellsFinished:s.next,activeCell:s.active?.cellId??null});}

export function pgCpu1CellInput(cell,role){const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');const f=c.parent.role(role);return freeze({...f,absolutePath:path.resolve(c.parent.io.root,f.path)});}

export function verifyPgCpu1CellSource(cell){const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');stable(c.parent);return freeze({stable:true});}
export function pgCpu1CellWorkspace(cell){const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');return freeze({workspace:c.parent.io.root,runtimeRoot:path.resolve(c.parent.io.root,'calibration/region-lab/.runtime/pgcpu1-private-v1',`cell-${c.index}`)});}

export function pgCpu1ChildRevocationBuffer(cell){const c=cells.get(cell);check(c&&c.parent.active===cell,'PRIVATE_CELL');return c.revocation.buffer;}
