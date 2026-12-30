import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { RegionResults } from './results/region-results.service';
import { frozenSnapshot } from './region-policy';
import { buildAllFiveV2Scenario } from '../../../test/region-lab-m6.fixture';

const source = readFileSync(resolve(process.cwd(),'test/region-lab-s9-m6.e2e-spec.ts'),'utf8');
const ast = ts.createSourceFile('e2e.ts',source,ts.ScriptTarget.Latest,true);
function assertions(variable: string, text = source) {
 const tree = text === source ? ast : ts.createSourceFile('mutant.ts',text,ts.ScriptTarget.Latest,true);
 const expressions: string[] = [];
 function visit(n: ts.Node) {
  if(ts.isExpressionStatement(n) && n.getText(tree).startsWith('expect('+variable+'.body.data.')) expressions.push(n.getText(tree));
  ts.forEachChild(n,visit);
 }
 visit(tree);
 if(expressions.length < 3) throw Error('Missing comparison assertion coverage');
 const js=ts.transpileModule(expressions.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2021}}).outputText;
 return (result: unknown) => new Function('expect',variable,js)(expect,{body:{data:result}});
}
function harness(dnsRight: boolean) {
 const rows=[true,dnsRight].map(enabled=>({snapshot:frozenSnapshot(buildAllFiveV2Scenario({dnsEnabled:enabled}) as any)}));
 const store: any={query:(schema:any,value:any)=>schema.parse(value)};
 const results=new RegionResults({} as any,store);
 jest.spyOn(results,'retained').mockImplementation(async (_owner,id)=> rows[id==='left'?0:1] as any);
 jest.spyOn(results,'select').mockReturnValue({seed:6101,value:{summary:{offeredRequests:1,successfulRequests:1,failedRequests:0,unresolvedRequests:0,attempts:1,errorRateRatio:0,verdict:'pass',latency:{p50Ms:1,p95Ms:1,p99Ms:1}}},telemetry:null} as any);
 return ()=>results.compare('offline','left',{otherId:'11111111-1111-4111-8111-111111111111',right:'baseline'});
}
describe('INV-03 R4 exact E2E assertions preserve backend comparison semantics',()=>{
 it('changed DNS policy is allowed with null deltas, not directly comparable',async()=>{
  const result=await harness(false)();
  assertions('cmp')(result);
  expect(result.comparable).toBe(false);
  expect(result.reasons).toEqual(['extensions']);
  expect(result.items.every(row=>row.delta===null)).toBe(true);
 });
 it('same foundation and seed remain directly comparable with zero deltas',async()=>{
  const result=await harness(true)();
  assertions('samePolicy')(result);
  expect(result.comparable).toBe(true);
  expect(result.items.every(row=>row.delta===0)).toBe(true);
 });
 it('source fault: obsolete directly-comparable expectation is rejected',async()=>{
  const result=await harness(false)();
  const mutant=source.replace('expect(cmp.body.data.comparable).toBe(false);','expect(cmp.body.data.comparable).toBe(true);');
  expect(mutant).not.toBe(source);
  expect(()=>assertions('cmp',mutant)(result)).toThrow();
 });
 it('assertions reject fabricated policy permission or non-null cross-policy deltas',async()=>{
  const result=await harness(false)();
  expect(()=>assertions('cmp')({...result,policyExperimentDelta:{allowed:false,changedDimensions:['extensions']}})).toThrow();
  expect(()=>assertions('cmp')({...result,items:result.items.map(row=>({...row,delta:0}))})).toThrow();
 });
});
