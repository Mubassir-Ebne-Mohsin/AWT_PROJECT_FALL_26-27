const fs=require('fs'),path=require('path');
const original=fs.readFileSync,target=path.resolve(__dirname,'../../../web/src/components/workspace/workspace.tsx');
const name=process.env.SF_INVESTIGATION_WORKSPACE_FAULT;
const faults={
 missingPanel:[/<InvestigationReview key=\{user!\.id \+ ":" \+ initial\.id \+ ":" \+ displayedRun\.id\} designId=\{initial\.id\} runId=\{displayedRun\.id\} revision=\{displayedRun\.designRevision\} blocked=\{session\.dirty \|\| session\.isRunStale\(displayedRun\)\} \/>/,'null'],
 lostRunKey:['key={user!.id + ":" + initial.id + ":" + displayedRun.id}','key="constant-investigation"'],
 unblockedDraft:['blocked={session.dirty || session.isRunStale(displayedRun)}','blocked={false}'],
 wrongBinding:['designId={initial.id} runId={displayedRun.id} revision={displayedRun.designRevision}','designId={initial.id} runId={initial.id} revision={displayedRun.designRevision}']
};
if(!faults[name])throw Error('UNKNOWN_TEST_FAULT');
fs.readFileSync=function(file,...args){const value=original.call(this,file,...args);if(typeof file==='string'&&path.resolve(file)===target){const source=Buffer.isBuffer(value)?value.toString('utf8'):value, [from,to]=faults[name],changed=source.replace(from,to);if(changed===source)throw Error('FAULT_NOT_APPLIED');const ts=require(path.resolve(__dirname,'../../../web/node_modules/typescript'));const r=ts.transpileModule(changed,{fileName:target,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});if(r.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('FAULT_SYNTAX_INVALID');console.log('FAULT_APPLIED:'+name);return Buffer.isBuffer(value)?Buffer.from(changed):changed;}return value;};