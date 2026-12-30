'use strict';
const fs=require('node:fs'),path=require('node:path');
const raw=process.env.SF_W13R7_FAULT;
if(raw){
  const spec=JSON.parse(raw);
  const target=path.resolve(spec.file).toLowerCase();
  const origRead=fs.readFileSync;
  fs.readFileSync=function(file,...args){
    if(typeof file==='string'&&path.resolve(file).toLowerCase()===target){
      const content=origRead.call(this,file,...args);
      if(typeof content==='string'){
        if(!content.includes(spec.find))throw Error('FAULT_NOT_APPLIED:'+spec.name);
        return content.replace(spec.find,spec.replace);
      }
    }
    return origRead.apply(this,arguments);
  };
  const origJs=require.extensions['.cjs']||require.extensions['.js'];
  require.extensions['.cjs']=function(mod,filename){
    if(path.resolve(filename).toLowerCase()===target){
      const source=origRead.call(fs,filename,'utf8');
      if(!source.includes(spec.find))throw Error('FAULT_NOT_APPLIED:'+spec.name);
      return mod._compile(source.replace(spec.find,spec.replace),filename);
    }
    return origJs.call(this,mod,filename);
  };
}
