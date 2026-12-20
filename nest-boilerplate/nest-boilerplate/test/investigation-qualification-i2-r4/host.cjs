const S = require('./support.cjs'), path = require('node:path');
const c = S.load(process.argv[2]);
const {createMemoryRecorder}=require('../investigation-integration/memory-r3.cjs');
const memory=createMemoryRecorder({directory:c.output,role:'host',enforce:false,onFailure:()=>{process.send?.({event:'host-error',name:'MEMORY_OBSERVER_FAILED'});process.exit(2);}});
const phase=name=>{const row=memory.phase(name);if(process.connected&&row)process.send({event:'memory-phase',phase:name,sequence:row.sequence,rssMiB:row.rssBytes/1048576,availableMiB:row.availableMiB});};
phase('host.before_dependencies');S.install();S.fence(c);
const { Test } = S.req('@nestjs/testing'), { Global, Module } = S.req('@nestjs/common');
const { APP_GUARD, APP_FILTER, APP_PIPE, APP_INTERCEPTOR, Reflector } = S.req('@nestjs/core');
const { DataSource } = S.req('typeorm'), { JwtService } = S.req('@nestjs/jwt');
const { ThrottlerModule, ThrottlerGuard } = S.req('@nestjs/throttler');
const { ZodValidationPipe } = S.req('nestjs-zod');
const from = S.from;
const { AiModule } = from('modules/ai/ai.module.ts');
const { InvestigationService, INVESTIGATION_EXECUTOR, INVESTIGATION_SETTINGS } = from('modules/ai/investigation/investigation.service.ts');
const { INVESTIGATION_MODEL_SETTINGS, INVESTIGATION_MODEL_TRANSPORT } = from('modules/ai/investigation/investigation-model.service.ts');
const modelSettings={enabled:true,liveEnabled:false};let fixtureModelMode='off',fixtureModelCalls=0;
const fixtureTransport={generate:async()=>{fixtureModelCalls++;if(fixtureModelMode==='off')throw Error('FIXTURE_MODEL_OFF');if(fixtureModelMode==='stall')return new Promise(()=>{});return {value:{status:'proposed',reason:'NONE',hypotheses:[{id:'h',statement:'Additional replicas may affect modeled queueing.',evidenceIds:['f0'],candidateId:fixtureModelMode==='invalid'?'unknown':'c0',expectedSignal:'uncertain'}]},provenance:{provider:'gemini',configuredModel:'injected-offline-fixture',returnedModel:'injected-offline-fixture',promptTokens:20,outputTokens:10,totalTokens:30}};}};
const { SimulationService } = from('modules/simulation/simulation.service.ts');
const { SimulationExecutor } = from('modules/simulation/worker/simulation-executor.ts');
const { createComputeWorker } = from('modules/simulation/worker/worker-factory.ts');
const { ExecutionError } = from('modules/simulation/worker/executor-error.ts');
const { AuthGuard } = from('common/guard/auth.guard.ts');
const { RolesGuard } = from('common/guard/roles.guard.ts');
const { PermissionGuard } = from('modules/roles/permission.guard.ts');
const { TokenStore } = from('modules/auth/token-store.service.ts');
const { AllExceptionsFilter } = from('common/filters/all-exceptions.filter.ts');
const { ResponseEnvelopeInterceptor } = from('common/interceptors/response-envelope.interceptor.ts');
const { RedisCacheService } = from('providers/cache/redis/redis-cache.service.ts');
const { FakeRedisCacheService } = require(path.join(S.runtime, 'test/fake-redis.js'));
const { SnakeNamingStrategy } = from('config/database.config.ts');
const { configureApp } = from('app.setup.ts');
phase('host.dependencies_loaded');
let app, db, simulation, mode = 'healthy', modeCalls = 0, crashNext = false, releaseGate, shutting = false;
const send = value => { if (process.connected) process.send(value); };
const factory = () => {
  const worker = createComputeWorker();
  if (crashNext) { crashNext = false; void worker.terminate(); }
  return worker;
};
const gateway = { run: async (owner, calculation, admission) => {
  phase('host.worker_dispatch'); modeCalls++; send({ event: 'dispatch', mode, sequence: admission.sequence });
  if (mode === 'pause' && modeCalls === 1) {
    send({ event: 'paused' });
    await new Promise((resolve, reject) => {
      const abort = () => reject(new ExecutionError('CANCELLED'));
      releaseGate = () => { admission.signal.removeEventListener('abort', abort); resolve(); };
      if (admission.signal.aborted) abort(); else admission.signal.addEventListener('abort', abort, { once: true });
    });
  }
  return simulation.run(owner, calculation, admission);
} };
async function main() {
  db = new DataSource({ ...S.options(c), namingStrategy: new SnakeNamingStrategy(), entities: [path.join(S.runtime, 'src/modules/**/entities/*.entity.js')] });
  phase('host.database_initialize'); await db.initialize(); await S.verifyCluster(db, c); phase('host.database_verified');
  const redis = new FakeRedisCacheService(), tokens = new TokenStore(redis), jwt = new JwtService({ secret: S.secret }), reflector = new Reflector();
  class FixtureGlobals {} Global()(FixtureGlobals);
  Module({ providers: [{ provide: DataSource, useValue: db }, { provide: RedisCacheService, useValue: redis }], exports: [DataSource, RedisCacheService] })(FixtureGlobals);
  class IntegrationModule {}
  Module({ imports: [FixtureGlobals, AiModule, ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60000, limit: 120 }] })], providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe }, { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor }, { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useValue: new AuthGuard(reflector, jwt, tokens) }, { provide: APP_GUARD, useValue: new RolesGuard(reflector) },
    { provide: APP_GUARD, useValue: new PermissionGuard(reflector, { rolesOf: async () => { throw new Error('UNEXPECTED_PERMISSION_LOOKUP'); } }) },
  ] })(IntegrationModule);
  phase('host.module_compile');
  const mod = await Test.createTestingModule({ imports: [IntegrationModule] })
    .overrideProvider(INVESTIGATION_SETTINGS).useValue({ enabled: true })
    .overrideProvider(INVESTIGATION_MODEL_SETTINGS).useValue(modelSettings)
    .overrideProvider(INVESTIGATION_MODEL_TRANSPORT).useValue(fixtureTransport)
    .overrideProvider(INVESTIGATION_EXECUTOR).useValue(gateway)
    .overrideProvider(SimulationExecutor).useValue(new SimulationExecutor(factory)).compile();
  phase('host.module_compiled');
  app = mod.createNestApplication({ logger: ['error', 'warn'] }); configureApp(app);
  simulation = app.get(SimulationService); phase('host.api_listen'); await app.listen(c.httpPort, c.host);
  S.assertCompilerFree(); phase('host.ready');
  send({ event: 'ready', runtime:S.assertCompilerFree(), pid: process.pid, module: 'ACTUAL_AI_MODULE', redis: 'EXISTING_TEST_SUBSTITUTE', inference: false });
}
process.on('message', async message => {
  try {
    if(message.type==='fixture-model'){if(!['off','healthy','invalid','stall'].includes(message.mode))throw Error('INVALID_FIXTURE_MODEL_MODE');fixtureModelMode=message.mode;modelSettings.liveEnabled=message.mode!=='off';send({event:'fixture-model-set',mode:fixtureModelMode,fixtureModelCalls});
    } else if(message.type==='counts'){send({event:'counts',id:message.id,fixtureModelCalls,workerDispatches:modeCalls,liveModelRequests:0});
    } else if (message.type === 'mode') {
      if (!['healthy', 'pause', 'crash'].includes(message.mode)) throw new Error('INVALID_FIXTURE_MODE');
      mode = message.mode; modeCalls = 0;
      if (mode === 'crash') { await simulation.executor.close(); crashNext = true; simulation.executor = new SimulationExecutor(factory); }
      send({ event: 'mode-set', mode });
    } else if (message.type === 'release') { releaseGate?.(); }
    else if (message.type === 'shutdown' && !shutting) {
      shutting = true; phase('host.shutdown'); await app?.close(); if (db?.isInitialized) await db.destroy(); phase('host.stopped'); memory.close();send({event:'cleanup-complete',fixtureModelCalls,liveModelRequests:0}); process.exit(0);
    }
  } catch (error) { send({ event: 'host-error', name: error.name, message: String(error.message).slice(0, 200) }); }
});
main().catch(async error => {
  phase('host.failed'); memory.close();
  S.write(c, 'host-error.json', { name: error.name, message: String(error.message).slice(0, 300) });
  try { await app?.close(); if (db?.isInitialized) await db.destroy(); } catch {}
  send({ event: 'host-error', name: error.name }); process.exitCode = 1;
});
