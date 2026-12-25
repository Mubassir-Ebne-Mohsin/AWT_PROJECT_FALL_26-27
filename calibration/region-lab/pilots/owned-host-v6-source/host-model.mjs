import { POLICY, check, checkLimits, validateRequest } from './contract.mjs';

// Test oracle for the interface contract, NOT an implementation or proof of C# / Win32.
// Refuses real transports and cannot assert native qualification.
export class FakeHostController {
  constructor(native) {
    check(native?.kind==='FAKE_NATIVE_V6', 'FAKE_TRANSPORT_ONLY');
    this.native=native;this.state='new';this.root=null;this.job=null;this.last=-Infinity;this.verified=false;
  }
  time(){const t=this.native.now();check(Number.isFinite(t)&&t>=this.last,'CLOCK_REGRESSION');this.last=t;return t;}
  emergency(){
    try{if(this.job)this.native.terminate(this.job);}catch{}
    try{if(this.job)this.native.close(this.job);}catch{}
    this.state='failed';this.verified=false;
  }
  create(request){
    check(this.state==='new','CREATE_ONCE');this.request=validateRequest(request);this.cutoff=this.time()+this.request.workMs;
    try{
      this.job=this.native.createJob();check(this.job,'CREATE_JOB_FAILED');
      check(this.native.setLimits(this.job,POLICY)===true,'SET_LIMITS_FAILED');
      checkLimits(this.native.readLimits(this.job));
      check(this.time()<this.cutoff,'EXPIRED_BEFORE_CREATE');
      this.root=this.native.createSuspendedInJob(this.job,this.request);check(this.root,'CREATE_ROOT_FAILED');
      check(this.native.isMember(this.root,this.job)===true,'ROOT_NOT_IN_JOB');
      this.state='suspended';return this;
    }catch(e){this.emergency();throw e;}
  }
  resume(){
    try{
      check(this.state==='suspended'&&this.time()<this.cutoff,'RESUME_REFUSED');
      checkLimits(this.native.readLimits(this.job));
      check(this.native.isMember(this.root,this.job)===true&&!this.native.snapshot(this.job,this.root).rootExited,'ROOT_NOT_RESUMABLE');
      check(this.native.resume(this.root)===true,'RESUME_FAILED');this.state='running';
    }catch(e){this.emergency();throw e;}
  }
  empty(){
    const s=this.native.snapshot(this.job,this.root);
    check(typeof s.rootExited==='boolean'&&Number.isInteger(s.active)&&s.active>=0&&s.active<=POLICY.maxActiveProcesses&&Array.isArray(s.pids)&&s.pids.length<=POLICY.maxActiveProcesses,'JOB_ACCOUNTING_INVALID');
    return s.rootExited&&s.active===0&&s.pids.length===0;
  }
  closeVerified(){
    check(['suspended','running','terminated'].includes(this.state),'CLOSE_STATE');
    check(this.empty(),'UNVERIFIED_TREE');
    check(this.native.close(this.job)===true,'HANDLE_CLOSE_FAILED');
    this.state='closed';this.verified=true;
    return {modelCleanupVerified:true,nativeQualified:false,physicalExecuted:false};
  }
  cleanup(timeoutMs){
    check(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=this.request.cleanupMs,'CLEANUP_BOUNDS');
    try{
      if(!this.empty())check(this.native.terminate(this.job)===true,'TERMINATE_FAILED');
      this.state='terminated';
      check(this.native.waitForExit(this.job,timeoutMs)===true,'CLEANUP_TIMEOUT');
      return this.closeVerified();
    }catch(e){this.emergency();throw e;}
  }
  expire(){check(this.time()>=this.cutoff,'EARLY_WATCHDOG');return this.cleanup(this.request.cleanupMs);}
}
