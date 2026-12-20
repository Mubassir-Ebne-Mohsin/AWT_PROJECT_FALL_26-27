const S = require('./support.cjs'), path = require('node:path');
const c = S.load(process.argv[2]); S.install(); S.fence(c);
const { Test } = S.req('@nestjs/testing'), { Global, Module } = S.req('@nestjs/common');
const { APP_GUARD, APP_FILTER, APP_PIPE, APP_INTERCEPTOR, Reflector } = S.req('@nestjs/core');
const { DataSource } = S.req('typeorm'), { JwtService } = S.req('@nestjs/jwt');
const { ThrottlerModule, ThrottlerGuard } = S.req('@nestjs/throttler');
const { ZodValidationPipe } = S.req('nestjs-zod');
const from = p => require(path.join(S.backend, 'src', p));
const { AiModule } = from('modules/ai/ai.module.ts');
const { InvestigationService, INVESTIGATION_EXECUTOR, INVESTIGATION_SETTINGS } = from('modules/ai/investigation/investigation.service.ts');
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
const { FakeRedisCacheService } = require(path.join(S.backend, 'test/fake-redis.ts'));
const { SnakeNamingStrategy } = from('config/database.config.ts');
const { configureApp } = from('app.setup.ts');
let app, db, simulation, mode = 'healthy', modeCalls = 0, crashNext = false, releaseGate, shutting = false;
const send = value => { if (process.connected) process.send(value); };
const factory = () => {
  const worker = createComputeWorker();
  if (crashNext) { crashNext = false; void worker.terminate(); }
  return worker;
};
const gateway = { run: async (owner, calculation, admission) => {
  modeCalls++; send({ event: 'dispatch', mode, sequence: admission.sequence });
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
  db = new DataSource({ ...S.options(c), namingStrategy: new SnakeNamingStrategy(), entities: [path.join(S.backend, 'src/modules/**/entities/*.entity.ts')] });
  await db.initialize(); await S.verifyCluster(db, c);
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
  const mod = await Test.createTestingModule({ imports: [IntegrationModule] })
    .overrideProvider(INVESTIGATION_SETTINGS).useValue({ enabled: true })
    .overrideProvider(INVESTIGATION_EXECUTOR).useValue(gateway)
    .overrideProvider(SimulationExecutor).useValue(new SimulationExecutor(factory)).compile();
  app = mod.createNestApplication({ logger: ['error', 'warn'] }); configureApp(app);
  simulation = app.get(SimulationService); await app.listen(c.httpPort, c.host);
  send({ event: 'ready', pid: process.pid, module: 'ACTUAL_AI_MODULE', redis: 'EXISTING_TEST_SUBSTITUTE', inference: false });
}
process.on('message', async message => {
  try {
    if (message.type === 'mode') {
      if (!['healthy', 'pause', 'crash'].includes(message.mode)) throw new Error('INVALID_FIXTURE_MODE');
      mode = message.mode; modeCalls = 0;
      if (mode === 'crash') { await simulation.executor.close(); crashNext = true; simulation.executor = new SimulationExecutor(factory); }
      send({ event: 'mode-set', mode });
    } else if (message.type === 'release') { releaseGate?.(); }
    else if (message.type === 'shutdown' && !shutting) {
      shutting = true; await app?.close(); if (db?.isInitialized) await db.destroy(); process.exit(0);
    }
  } catch (error) { send({ event: 'host-error', name: error.name, message: String(error.message).slice(0, 200) }); }
});
main().catch(async error => {
  S.write(c, 'host-error.json', { name: error.name, message: String(error.message).slice(0, 300) });
  try { await app?.close(); if (db?.isInitialized) await db.destroy(); } catch {}
  send({ event: 'host-error', name: error.name }); process.exitCode = 1;
});
