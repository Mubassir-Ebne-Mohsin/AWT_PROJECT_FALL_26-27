'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const active=new WeakSet();
async function withOwnedTemp({directory,runDirectory,assertOwned,env=process.env,fsImpl=fs},launch){
 assert.equal(typeof assertOwned,'function');assert.equal(typeof launch,'function');assertOwned();
 assert.equal(path.resolve(directory),path.join(path.resolve(runDirectory),'browser-temp'),'EXACT_BROWSER_TEMP_REQUIRED');
 assert.equal(fsImpl.realpathSync(directory).toLowerCase(),path.resolve(directory).toLowerCase(),'BROWSER_TEMP_REPARSE');
 assert.ok(!active.has(env),'CONCURRENT_BROWSER_TEMP_SCOPE');
 const previous=['TEMP','TMP'].map(key=>({key,present:Object.hasOwn(env,key),value:env[key]}));active.add(env);
 try{env.TEMP=directory;env.TMP=directory;assert.equal(env.TEMP,directory);assert.equal(env.TMP,directory);assertOwned();return await launch();}
 finally{let failed=false;for(const entry of previous){try{if(entry.present)env[entry.key]=entry.value;else delete env[entry.key];assert.equal(Object.hasOwn(env,entry.key),entry.present);if(entry.present)assert.equal(env[entry.key],entry.value);}catch{failed=true;}}active.delete(env);if(failed)throw Error('BROWSER_TEMP_RESTORE_FAILED');}
}
module.exports={withOwnedTemp};
