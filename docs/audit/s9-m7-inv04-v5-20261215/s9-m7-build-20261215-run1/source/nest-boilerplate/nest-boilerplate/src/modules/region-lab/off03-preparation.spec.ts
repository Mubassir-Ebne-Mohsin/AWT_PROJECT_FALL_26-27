import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerStorageService } from '@nestjs/throttler';
import { ZodValidationPipe } from 'nestjs-zod';
import { AllExceptionsFilter } from '@/common/filters/all-exceptions.filter';
import { ValidateRegionDto } from './region.dto';
import { RegionController } from './region.controller';
import { RegionStore } from './region-store.service';
import { REGION_POLICY } from './region-policy';
import { buildM6AdversarialScenarios } from '../../../test/region-lab-m6.fixture';
import { frozenSnapshot } from "./region-policy";
import { buildAllFiveV2Scenario } from "../../../test/region-lab-m6.fixture";
import { RegionJobs } from "./region-jobs.service";
import { RegionExecutionError } from "./worker/region-executor";
describe("OFF-03 workflow preparation invariants", () => {
  it("all-five fixture passes the real V2 admission policy before live E2E", () => {
    const snapshot = frozenSnapshot(buildAllFiveV2Scenario() as any);
    expect(snapshot).toBeDefined();
    expect((snapshot.scenario as any).schemaVersion).toBe(2);
    expect(snapshot.inputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(frozenSnapshot(buildAllFiveV2Scenario() as any).inputHash).toBe(
      snapshot.inputHash,
    );
  });
  it("quarantined execution never publishes or frees the durable slot for another claim", async () => {
    let quarantined = false;
    const store: any = {
        claim: jest.fn(async () => ({
          id: "id",
          lease_token: "t",
          snapshot: {},
        })),
        finish: jest.fn(),
        canContinue: jest.fn(async () => true),
      },
      executor: any = {
        isQuarantined: () => quarantined,
        run: async () => {
          quarantined = true;
          throw new RegionExecutionError("WORKER_INTERRUPTED");
        },
      };
    const jobs = new RegionJobs(store, executor);
    await jobs.tick();
    await new Promise((r) => setImmediate(r));
    await jobs.tick();
    expect(store.finish).not.toHaveBeenCalled();
    expect(store.claim).toHaveBeenCalledTimes(1);
    await jobs.onModuleDestroy();
  });
});

const expressJson = createRequire(require.resolve('@nestjs/platform-express/package.json'))('express').json;
const e2eFile = resolve(process.cwd(), 'test/region-lab-s9-m6.e2e-spec.ts');
const e2eSource = readFileSync(e2eFile,'utf8');
function assertValidateBodies(source: string) {
  const ast=ts.createSourceFile('e2e.ts',source,ts.ScriptTarget.Latest,true);
  let count=0;
  function visit(n:ts.Node) {
    if(ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text==='send') {
      let isValidate=false;
      function chain(x:ts.Node) {
        if(ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && x.expression.name.text==='post' && x.arguments[0] && ts.isStringLiteral(x.arguments[0]) && x.arguments[0].text==='/v1/region-lab/validate') isValidate=true;
        ts.forEachChild(x,chain);
      }
      chain(n.expression.expression);
      if(isValidate) {
        count++;
        expect(n.arguments).toHaveLength(1);
        expect(ts.isObjectLiteralExpression(n.arguments[0])).toBe(false);
      }
    }
    ts.forEachChild(n,visit);
  }
  visit(ast);
  expect(count).toBe(6);
}
function assertThrottleIsolation(source:string) {
  const ast=ts.createSourceFile('e2e.ts',source,ts.ScriptTarget.Latest,true);
  const before:ts.CallExpression[]=[];
  function visit(n:ts.Node) {if(ts.isCallExpression(n) && n.expression.getText(ast)==='beforeEach') before.push(n);ts.forEachChild(n,visit);}
  visit(ast);
  expect(before).toHaveLength(1);
  const callback=before[0].arguments[0] as ts.ArrowFunction;
  const body=callback.body as ts.Block;
  expect(body.statements[0].getText(ast)).toBe('throttleStorage.onApplicationShutdown();');
  expect(source).toContain('storage: throttleStorage,');
  expect(source.indexOf('provide: APP_GUARD, useClass: ThrottlerGuard')).toBeLessThan(source.indexOf('provide: APP_GUARD, useClass: AuthGuard'));
}
async function validateOffline(raw:unknown) {
  const store=new RegionStore({} as any);
  jest.spyOn(store,'active').mockResolvedValue(undefined);
  const controller=new RegionController(store,{} as any);
  const body=new ZodValidationPipe().transform(raw,{type:'body',metatype:ValidateRegionDto});
  return controller.validate({id:'offline-owner'} as any,body as any);
}
function mapError(error:unknown) {
  let status=0,body:any;
  const response:any={status:(value:number)=>{status=value;return response;},json:(value:unknown)=>{body=value;return response;}};
  new AllExceptionsFilter().catch(error,{switchToHttp:()=>({getResponse:()=>response})} as any);
  return {status,body};
}
async function rejection(raw:unknown) {
  try {await validateOffline(raw);}catch(error) {return mapError(error);}
  throw Error('Adversarial body unexpectedly accepted');
}
describe('V8 validation DTO and intended adversarial rejection contracts (offline)',()=>{
  it('accepts the raw all-five V2 body through actual DTO/controller/store validation',async()=>{
    expect(ValidateRegionDto.schema.safeParse(buildAllFiveV2Scenario()).success).toBe(true);
    await expect(validateOffline(buildAllFiveV2Scenario())).resolves.toMatchObject({valid:true,calibration:'uncalibrated'});
  });
  it('reproduces the old outer-wrapper rejection rather than treating it as valid policy coverage',async()=>{
    const wrapped={scenario:buildAllFiveV2Scenario()};
    expect(ValidateRegionDto.schema.safeParse(wrapped).success).toBe(false);
    const response=await rejection(wrapped);
    expect(response.status).toBe(422);
    expect(response.body.error.message).toBe('Validation failed');
    expect(response.body.error.details?.reason).toBeUndefined();
  });
  it('all six current HTTP validation calls send raw bodies',()=>{assertValidateBodies(e2eSource);});
  it('source fault: restoring the old body wrapper is detected',()=>{
    const mutant=e2eSource.replace('.send(v2)','.send({scenario:v2})');
    expect(mutant).not.toBe(e2eSource);
    expect(()=>assertValidateBodies(mutant)).toThrow();
  });
  it.each(['huge','tampered','storm','badPool'] as const)('%s adversary passes DTO shape admission first',name=>{
    const body=buildM6AdversarialScenarios()[name];
    expect(ValidateRegionDto.schema.safeParse(body).success).toBe(true);
  });
  it('oversize exercises the 90 KiB policy rather than provenance/schema or HTTP parser limits',async()=>{
    const {huge}=buildM6AdversarialScenarios();
    expect(Buffer.byteLength(JSON.stringify(huge))).toBe(REGION_POLICY.maxInputBytes+1024);
    expect(Buffer.byteLength(JSON.stringify(huge))).toBeLessThan(100*1024);
    const result=await rejection(huge);
    expect(result.status).toBe(422);
    expect(result.body.error).toMatchObject({code:'VALIDATION_FAILED',message:'Region Lab input exceeds the bounded JSON allowance'});
  });
  it('actual JSON middleware accepts the oversized-policy body before the policy rejects it',async()=>{
    const huge=buildM6AdversarialScenarios().huge;
    const bytes=Buffer.from(JSON.stringify(huge));
    const req:any=Readable.from([bytes]);
    req.headers={'content-type':'application/json','content-length':String(bytes.length)};
    req.method='POST';req.url='/v1/region-lab/validate';
    await new Promise<void>((yes,no)=>expressJson()(req,{} as any,(error?:unknown)=>error?no(error):yes()));
    expect(req.body).toEqual(huge);
    expect((await rejection(req.body)).body.error.message).toBe('Region Lab input exceeds the bounded JSON allowance');
  });
  it.each([
    ['tampered','REGION_PROFILE_UNTRUSTED'],
    ['storm','REGION_ADMISSION_LIMIT'],
    ['badPool','REGION_SCENARIO_INVALID'],
  ] as const)('%s reaches its intended semantic guard',async(name,reason)=>{
    const result=await rejection(buildM6AdversarialScenarios()[name]);
    expect(result.status).toBe(422);
    expect(result.body.error.code).toBe('VALIDATION_FAILED');
    expect(result.body.error.details.reason).toBe(reason);
  });
  it('executes exact E2E negative assertions against real DTO/policy/filter responses',async()=>{
    const cases=buildM6AdversarialScenarios();
    const names=['hugeResponse','tamperedResponse','stormResponse','badPoolResponse'];
    const values=await Promise.all(Object.values(cases).map(rejection));
    const ast=ts.createSourceFile('e2e.ts',e2eSource,ts.ScriptTarget.Latest,true),expressions:string[]=[];
    function visit(n:ts.Node){if(ts.isExpressionStatement(n)&&names.some(name=>n.getText(ast).startsWith('expect('+name+'.body.error.')))expressions.push(n.getText(ast));ts.forEachChild(n,visit);}
    visit(ast);
    expect(expressions).toHaveLength(8);
    const js=ts.transpileModule(expressions.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2021}}).outputText;
    const check=new Function(...names,'expect',js);
    check(...values,expect);
    // A generic 422 from a wrong wrapper must fail every intended semantic-guard expectation.
    const generic=await rejection({scenario:buildAllFiveV2Scenario()});
    for(let i=0;i<names.length;i++) {
      const wrong=[...values];wrong[i]=generic;
      expect(()=>check(...wrong,expect)).toThrow();
    }
  });
});

describe('V8 test-local throttle isolation preserves the production guard',()=>{
  let storage:ThrottlerStorageService;
  afterEach(()=>storage?.onApplicationShutdown());
  it('reset runs only at the case boundary and guard/auth ordering stays unchanged',()=>{assertThrottleIsolation(e2eSource);});
  it('source fault: omitting case-boundary reset is detected',()=>{
    const mutant=e2eSource.replace('    throttleStorage.onApplicationShutdown();','    // omitted reset');
    expect(()=>assertThrottleIsolation(mutant)).toThrow();
  });
  it('actual IP-keyed guard allows six requests, blocks seventh, then repeats after an isolated reset',async()=>{
    storage=new ThrottlerStorageService();
    const guard=new ThrottlerGuard({storage,throttlers:[{name:'default',ttl:60000,limit:120}]},storage,new Reflector());
    await guard.onModuleInit();
    const ctx:any={getHandler:()=>RegionController.prototype.submit,getClass:()=>RegionController,switchToHttp:()=>({getRequest:()=>({ip:'127.0.0.1',headers:{}}),getResponse:()=>({header:()=>undefined})})};
    for(let i=0;i<6;i++) await expect(guard.canActivate(ctx)).resolves.toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({status:429});
    // Demonstrate why a new case fails without reset.
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({status:429});
    storage.onApplicationShutdown();
    for(let i=0;i<6;i++) await expect(guard.canActivate(ctx)).resolves.toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({status:429});
  });
});
