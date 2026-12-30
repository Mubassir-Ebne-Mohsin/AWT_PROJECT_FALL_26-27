const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const kind=process.argv[2],backend=path.resolve(__dirname,'../..');
const samples=[];const sample=phase=>samples.push({phase,rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,availableBytes:require('node:os').freemem()});
sample('before_loader');
const S=require(kind==='legacy'?'./support.cjs':'./support-r3.cjs');S.install();
require('node:net').Socket.prototype.connect=function(){throw Error('OFFLINE_PROBE_NETWORK_REFUSED');};
const from=kind==='legacy'?p=>require(path.join(backend,'src',p)):S.from;
const {DataSource}=S.req('typeorm'),{Test}=S.req('@nestjs/testing'),{Module,Global}=S.req('@nestjs/common');
const {AiModule}=from('modules/ai/ai.module.ts');
const {SnakeNamingStrategy}=from('config/database.config.ts');
const {RedisCacheService}=from('providers/cache/redis/redis-cache.service.ts');
const {InvestigationController}=from('modules/ai/investigation/investigation.controller.ts');
const {InvestigationService}=from('modules/ai/investigation/investigation.service.ts');
const {SavedInvestigation}=from('modules/ai/entities/investigation.entity.ts');
const FakeRedis=kind==='legacy'?require(path.join(backend,'test/fake-redis.ts')):require(path.join(S.runtime,'test/fake-redis.js'));
sample('modules_loaded');
async function main(){
  const source=kind==='legacy'?backend:S.runtime,ext=kind==='legacy'?'ts':'js';
  const db=new DataSource({type:'postgres',host:'127.0.0.1',port:55439,username:'fixture',password:'fixture',database:'fixture',logging:false,synchronize:false,namingStrategy:new SnakeNamingStrategy(),entities:[path.join(source,'src/modules/**/entities/*.entity.'+ext)],migrations:[path.join(source,'src/database/migrations/*.'+ext)]});
  await db.buildMetadatas();sample('orm_metadata_built');
  const meta=db.getMetadata(SavedInvestigation);assert.equal(meta.tableName,'ai_investigations');assert.equal(meta.findColumnWithPropertyName('ownerId').databaseName,'owner_id');assert.equal(meta.findColumnWithPropertyName('payload').type,'jsonb');
  assert.equal(Reflect.getMetadata('design:paramtypes',InvestigationController)[0],InvestigationService);
  class Globals{}Global()(Globals);Module({providers:[{provide:DataSource,useValue:db},{provide:RedisCacheService,useValue:new FakeRedis.FakeRedisCacheService()}],exports:[DataSource,RedisCacheService]})(Globals);
  const module=await Test.createTestingModule({imports:[Globals,AiModule]}).compile();sample('actual_ai_module_compiled');assert.ok(module.get(InvestigationService));assert.equal(db.isInitialized,false);await module.close();
  const fingerprint=from('common/contracts/phase2/fingerprint.ts').inputFingerprint;
  const {TRAFFIC_DEFAULTS}=from('common/contracts/phase2/graph.schema.ts');
  const snapshot={schemaVersion:1,graph:{nodes:[{id:'users',label:'Users',type:'client',x:0,y:0,props:{region:'us-east'}},{id:'app',label:'Application',type:'app',x:1,y:0,props:{capacity:600,replicas:2,region:'eu-west'}},{id:'db',label:'Database',type:'db',x:2,y:0,props:{capacity:2000,region:'us-east'}}],edges:[{id:'e1',from:'users',to:'app'},{id:'e2',from:'app',to:'db'}]},traffic:{...TRAFFIC_DEFAULTS,rps:300}};
  const result=from('modules/simulation/engine/compute.ts').calculate({kind:'preview',snapshot});assert.ok(result.preview);assert.equal(result.fingerprint,fingerprint(snapshot));
  if(kind!=='legacy'){S.assertCompilerFree();for(const name of ['typescript','ts-node','@swc/core'])assert.throws(()=>S.req(name),/RUNTIME_COMPILER_DISABLED/);assert.ok(fs.existsSync(path.join(S.runtime,'src/modules/simulation/worker/compute.worker.js')));}
  let workersStarted=0;
  if(kind==='compiled-worker'){
    const {SimulationExecutor}=from('modules/simulation/worker/simulation-executor.ts');
    const executor=new SimulationExecutor();
    try{const actual=await executor.submit('offline-r3-fixture',{kind:'preview',snapshot},{editorSessionId:require('node:crypto').randomUUID(),sequence:0});assert.deepEqual(actual.preview,result.preview);assert.equal(actual.fingerprint,result.fingerprint);workersStarted=1;}
    finally{await executor.close();}
  }
  sample('verified');console.log(JSON.stringify({kind,samples,metadataEntities:db.entityMetadatas.length,migrations:db.migrations.length,diCompiled:true,connected:false,workersStarted,compiledWorker:kind!=='legacy',result:result.preview,fingerprint:result.fingerprint,compilerModules:Object.keys(require.cache).filter(p=>/[\\/]node_modules[\\/](typescript|ts-node)([\\/]|$)/.test(p)).length}));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
