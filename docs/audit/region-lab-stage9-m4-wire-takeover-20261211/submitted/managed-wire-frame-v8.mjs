/** V8 managed-wire frame codec: bounded NDJSON, strict UTF-8, strict JSON (duplicate keys rejected). SOURCE ONLY. */
import {createHash} from 'node:crypto';
export const wireV8=Object.freeze({version:8,frameBytes:16384,chunkBytes:65536,maxDepth:6,maxKeys:64,maxItems:64,payloadBytes:3072,channels:Object.freeze(['shim','control','event','stderr'])});
const number=/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
export function parseStrictJson(text,{maxDepth=wireV8.maxDepth}={}){
  let i=0;const fail=code=>{throw Error('WIRE_JSON_'+code);};
  const space=()=>{while(text[i]===' '||text[i]==='\t')i++;};
  function string(){if(text[i]!=='"')fail('STRING');let j=i+1;while(j<text.length&&text[j]!=='"'){if(text[j]==='\\')j++;j++;}if(j>=text.length)fail('STRING');const raw=text.slice(i,j+1);i=j+1;let value;try{value=JSON.parse(raw);}catch{fail('STRING');}if(!value.isWellFormed())fail('SURROGATE');return value;}
  function value(depth){
    if(depth>maxDepth)fail('DEPTH');space();const c=text[i];
    if(c==='{'){i++;const out={},seen=new Set();space();if(text[i]==='}'){i++;return out;}for(;;){space();const key=string();if(key==='__proto__')fail('KEY');if(seen.has(key))fail('DUPLICATE_KEY');if(seen.size>=wireV8.maxKeys)fail('KEYS');seen.add(key);space();if(text[i++]!==':')fail('COLON');out[key]=value(depth+1);space();if(text[i]===','){i++;continue;}if(text[i++]==='}')return out;fail('OBJECT');}}
    if(c==='['){i++;const out=[];space();if(text[i]===']'){i++;return out;}for(;;){if(out.length>=wireV8.maxItems)fail('ITEMS');out.push(value(depth+1));space();if(text[i]===','){i++;continue;}if(text[i++]===']')return out;fail('ARRAY');}}
    if(c==='"')return string();
    for(const [word,v]of [['true',true],['false',false],['null',null]])if(text.startsWith(word,i)){i+=word.length;return v;}
    number.lastIndex=i;const m=number.exec(text);if(!m)fail('TOKEN');i+=m[0].length;const n=Number(m[0]);if(!Number.isFinite(n)||/^-?\d+$/.test(m[0])&&!Number.isSafeInteger(n))fail('NUMBER');return n;
  }
  const result=value(0);space();if(i!==text.length)fail('TRAILING');return result;
}
export function encodeFrame(frame){const text=JSON.stringify(frame);if(typeof text!=='string')throw Error('WIRE_ENCODE');const bytes=Buffer.from(text,'utf8');if(bytes.length>wireV8.frameBytes)throw Error('WIRE_FRAME_TOO_LARGE');return Buffer.concat([bytes,Buffer.from('\n')]);}
/** Incremental decoder. After the first fault it is poisoned and delivers nothing further. */
export function createFrameDecoder({onFrame,onFault}){
  if(typeof onFrame!=='function'||typeof onFault!=='function')throw Error('WIRE_DECODER_BINDING');
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});let buffer=Buffer.alloc(0),poisoned=null,frames=0,bytes=0;
  const poison=code=>{if(!poisoned){poisoned=code;buffer=Buffer.alloc(0);onFault(code);}};
  return Object.freeze({
    push(chunk){
      if(poisoned)return false;if(!Buffer.isBuffer(chunk)||chunk.length>wireV8.chunkBytes){poison('WIRE_CHUNK');return false;}
      bytes+=chunk.length;buffer=Buffer.concat([buffer,chunk]);let end;
      while((end=buffer.indexOf(10))>=0){
        const line=buffer.subarray(0,end);buffer=buffer.subarray(end+1);
        if(line.length>wireV8.frameBytes){poison('WIRE_FRAME_TOO_LARGE');return false;}
        if(!line.length){poison('WIRE_EMPTY_FRAME');return false;}
        if(line[0]===0xEF&&line[1]===0xBB&&line[2]===0xBF){poison('WIRE_BOM');return false;}
        let text,frame;try{text=decoder.decode(line);}catch{poison('WIRE_UTF8');return false;}
        if(text.includes('\r')){poison('WIRE_CR');return false;}
        try{frame=parseStrictJson(text);}catch(e){poison(String(e.message));return false;}
        if(!frame||typeof frame!=='object'||Array.isArray(frame)){poison('WIRE_NOT_OBJECT');return false;}
        frames++;try{onFrame(frame,createHash('sha256').update(line).digest('hex'));}catch(e){poison('WIRE_CONSUMER:'+String(e?.message??e));return false;}
        if(poisoned)return false;
      }
      if(buffer.length>wireV8.frameBytes){poison('WIRE_PARTIAL_FRAME_TOO_LARGE');return false;}
      return true;
    },
    pendingBytes:()=>buffer.length,poisoned:()=>poisoned,stats:()=>({frames,bytes,pendingBytes:buffer.length,poisoned}),
  });
}
