import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {loadProtocol,approvedProtocol,executionGate,registeredCases,sha256} from "../lib/protocol.mjs";
test("all original proposal bytes remain frozen; corrected v3 bytes match owner receipt",()=>{
 for(const [file,hash] of Object.entries({"protocol.proposed.json":"26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2","protocol.v2.proposed.json":"9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221","protocol.v3.proposed.json":"8b64ccce2bd023cae1203cbfaa3137e3f3ea43608d4ec702faa57901386376c8","protocol.v3.corrected.proposed.json":"a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9"})) assert.equal(sha256(fs.readFileSync(new URL("../"+file,import.meta.url))),hash);
});
test("v3 uses only corrected approval and cannot derive nominal saturation cells",()=>{
 const {protocol,approval}=loadProtocol(3);
 assert.equal(executionGate({...approval,measurementExecution:"deferred_by_owner"},{availableMiB:99999,logicalCpus:64,acPower:true},protocol).allowed,false);
 assert.throws(()=>registeredCases(protocol),/FRESH_DERIVED/);
 assert.throws(()=>approvedProtocol(fs.readFileSync(new URL("../protocol.v3.proposed.json",import.meta.url)),approval));
});
