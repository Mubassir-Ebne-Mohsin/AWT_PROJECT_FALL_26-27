/** Authorized native transport adapter; all observation/proof behavior stays inherited from frozen LP1. */
import {LowPerturbationBrokerClientR2} from './timing-r2-low-perturbation-observer.mjs';
import {getLP1Context,claimLP1BrokerStart} from './timing-r2-lp1-native-binding.mjs';
export class LP1NativeObserver extends LowPerturbationBrokerClientR2 {
 constructor(binding){
  const c=getLP1Context(binding);
  // The private factory validates/consumes the binding before it can create one native child.
  // syntheticTransport here is the frozen constructor's injection mechanism, not a public
  // authorization flag or a claim that a production observation is synthetic.
  super({receipt:c.adapterReceipt,mode:'power-status-v2',expectedHelperBinarySha256:c.packet.binaries.powerStatusHelperExe.sha256,syntheticTransport:true,now:c.now,timeOrigin:c.timeOrigin,setTimer:c.setTimer,clearTimer:c.clearTimer,env:{},transportFactory:()=>{const start=claimLP1BrokerStart(binding);this.lp1StartAttempted=true;return start.transport();}});
  this.lp1DroppedBytes=0;this.lp1UncountableChunks=0;
  this.lp1TransportProvenance=Object.freeze({kind:c.testOnly?'injected-test-only':'authorized-frozen-win32',packetSha256:c.packetHash});
 }
 start(){
  const attach=()=>{if(this.child&&!this.lp1ChildErrorAttached){this.lp1ChildErrorAttached=true;this.child.on('error',()=>{this.fault('LP1_CHILD_START_ERROR');this.triggerProtocolFault('LP1_CHILD_START_ERROR');});}};
  try{const result=super.start();attach();return result;}
  catch(error){attach();this.fault('LP1_CHILD_START_ERROR');this.triggerProtocolFault('LP1_CHILD_START_ERROR');throw error;}
 }
 capture(direction,chunk,encoding='utf8'){
  const before=this.lpBytes;super.capture(direction,chunk,encoding);
  let length;try{length=Buffer.isBuffer(chunk)||ArrayBuffer.isView(chunk)?chunk.byteLength:typeof chunk==='string'?Buffer.byteLength(chunk,encoding):NaN;}catch{length=NaN;}
  if(Number.isSafeInteger(length))this.lp1DroppedBytes+=Math.max(0,length-(this.lpBytes-before));else this.lp1UncountableChunks++;
 }
}
