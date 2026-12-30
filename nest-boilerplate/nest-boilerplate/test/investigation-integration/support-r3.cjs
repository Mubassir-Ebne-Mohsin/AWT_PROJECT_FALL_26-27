const legacy=require('./support.cjs'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../../..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/ai-investigation-memory-r3-20261217/runtime-manifest.json'),'utf8'));
const runtime=path.resolve(root,manifest.runtimeRoot);
if(runtime!==path.join(__dirname,'_runtime_r3_compiled'))throw Error('COMPILED_RUNTIME_OUTSIDE_OWNED_DIRECTORY');
const compilerName=name=>name==='typescript'||name.startsWith('typescript/')||name==='ts-node'||name.startsWith('ts-node/')||name==='@swc/core'||name.startsWith('@swc/core/')||/[\\/]node_modules[\\/](typescript|ts-node|@swc[\\/]core)([\\/]|$)/.test(name);
function assertCompilerFree(){const loaded=Object.keys(require.cache).filter(compilerName);if(loaded.length)throw Error('RUNTIME_COMPILER_LOADED');return {compilerFree:true,loadedCompilerModules:0};}
function install(){
  const Module=require('node:module'),load=Module._load;
  Module._load=function(name,...args){if(name==='dotenv')return {config:()=>({parsed:{}})};if(compilerName(name))throw Error('RUNTIME_COMPILER_DISABLED');return load.call(this,name,...args);};
  legacy.req('reflect-metadata');assertCompilerFree();
}
function from(name){if(!/^[A-Za-z0-9_./-]+\.ts$/.test(name)||name.includes('..'))throw Error('INVALID_COMPILED_MODULE');return require(path.join(runtime,'src',name.replace(/\.ts$/,'.js')));}
module.exports={...legacy,runtime,install,from,assertCompilerFree};
