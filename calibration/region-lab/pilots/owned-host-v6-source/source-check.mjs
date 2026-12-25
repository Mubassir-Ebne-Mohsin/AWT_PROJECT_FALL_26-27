import { POLICY, VERSION, check } from './contract.mjs';

// Structural source checks only. This does not parse, compile or execute C#.
function constant(source,name){
  const match=source.match(new RegExp('public const (?:ulong|uint|int) '+name+' = ([^;]+);'));
  check(match,'SOURCE_CONSTANT:'+name);
  return match[1].split('|').map(x=>x.trim().replace(/[uUlL]+$/,'')).reduce((a,x)=>{check(/^(0x[0-9a-f]+|[0-9]+)$/i.test(x),'SOURCE_NUMERIC_EXPRESSION');return a|BigInt(x);},0n);
}
function codeOnly(s){
  return s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,m=>' '.repeat(m.length));
}
export function methodBody(source,needle){
  const code=codeOnly(source),start=code.indexOf(needle);check(start>=0,'SOURCE_METHOD:'+needle);
  const open=code.indexOf('{',start);check(open>=0,'SOURCE_BODY');let depth=1,i=open+1;
  for(;i<code.length&&depth;i++){if(code[i]==='{')depth++;if(code[i]==='}')depth--;}
  check(depth===0,'SOURCE_UNBALANCED_BODY');return source.slice(open+1,i-1);
}
function ordered(source,needles){let position=-1;for(const n of needles){const i=source.indexOf(n,position+1);check(i>position,'SOURCE_ORDER:'+n);position=i;}}
export function checkNativeSource(source){
  check(typeof source==='string'&&source.length<100000,'SOURCE_SIZE');
  check(source.includes('namespace StressForge.RegionPilot.HostV6')&&source.includes('private OwnedTree()')&&source.includes('"'+VERSION+'"'),'SOURCE_IDENTITY');
  for(const [name,value] of Object.entries({JobCommitLimitBytes:POLICY.jobCommitBytes,ProcessCommitLimitBytes:POLICY.processCommitBytes,ActiveProcessLimit:POLICY.maxActiveProcesses,RequiredLimitFlags:POLICY.requiredFlags,MaximumWorkMs:POLICY.maxWorkMs,MaximumCleanupMs:POLICY.maxCleanupMs}))check(constant(source,name)===BigInt(value),'SOURCE_POLICY:'+name);
  const create=methodBody(source,'public static OwnedTree CreateSuspended');
  for(const text of ['lim.BasicLimitInformation.ActiveProcessLimit = ActiveProcessLimit','lim.JobMemoryLimit = new UIntPtr(JobCommitLimitBytes)','lim.ProcessMemoryLimit = new UIntPtr(ProcessCommitLimitBytes)','lim.BasicLimitInformation.LimitFlags = RequiredLimitFlags'])check(create.includes(text),'SOURCE_LIMIT_FIELD:'+text);
  ordered(create,['SetInformationJobObject(tree.job, 9','tree.VerifyInstalledLimits();','Attribute(attrs, 0x2000D','NativeMethods.CreateProcessW(','tree.VerifyMembership();']);
  check(create.includes('NativeMethods.CREATE_SUSPENDED | NativeMethods.EXTENDED_STARTUPINFO_PRESENT | NativeMethods.CREATE_NO_WINDOW | NativeMethods.CREATE_UNICODE_ENVIRONMENT'),'SOURCE_CREATE_FLAGS');
  check(create.includes('environment, cwd, ref si')&&create.includes('EnvironmentBlock(environmentEntries, ownedDirectory)')&&!create.includes('IntPtr.Zero, cwd, ref si'),'SOURCE_EXPLICIT_ENVIRONMENT');
  check(create.includes('FileShare.Read)')&&create.includes('actualHash, expectedImageSha256')&&create.includes('NoReparseAncestors(image)'),'SOURCE_IMAGE_PIN');
  check(create.includes('NativeMethods.CreateFileW("NUL"')&&create.includes('CreateFileW(output, 0x40000000, 1, ref sa, 1')&&create.includes('CreateFileW(error, 0x40000000, 1, ref sa, 1'),'SOURCE_EXCLUSIVE_STDIO');
  check(!codeOnly(create).includes('AssignProcessToJobObject')&&!codeOnly(create).includes('0x01000000'),'SOURCE_NO_POST_CREATE_ASSIGN_OR_BREAKAWAY');
  ordered(create,['if (now < tree.cutoff)','tree.timer.Change(delay, Timeout.Infinite)','tree.timedOut = true;']);
  check(create.includes('Math.Ceiling((tree.cutoff - now)'), 'SOURCE_EARLY_TIMER_REARM');
  const verify=methodBody(source,'private void VerifyInstalledLimits');
  for(const token of ['actual.Flags != RequiredLimitFlags','actual.ActiveProcessLimit != ActiveProcessLimit','actual.JobCommitBytes != JobCommitLimitBytes','actual.ProcessCommitBytes != ProcessCommitLimitBytes'])check(verify.includes(token),'SOURCE_READBACK:'+token);
  const resume=methodBody(source,'public void Resume()');
  ordered(resume,['disposed || resumed || timedOut','VerifyInstalledLimits(); VerifyMembership();','RootExited','NativeMethods.ResumeThread(thread)']);
  check(resume.includes('catch { EmergencyClose(); throw; }'),'SOURCE_RESUME_FAILURE_CLEANUP');
  check(methodBody(source,'public bool HasExited').includes('RootExited && ActiveProcesses == 0 && ProcessIds.Length == 0'),'SOURCE_TREE_EMPTY_PROOF');
  const close=methodBody(source,'public void CloseVerified');ordered(close,['!HasExited','TryClose(ref job)']);
  const cleanup=methodBody(source,'public void TerminateAndVerify');ordered(cleanup,['timeoutMs > cleanupBudgetMs','Kill()','WaitForExit(timeoutMs)','CloseVerified()']);
  check(cleanup.includes('catch { EmergencyClose(); throw; }'),'SOURCE_CLEANUP_FAILURE_PROPAGATION');
  check(source.includes('returned < (uint)(8 + count * IntPtr.Size)')&&source.includes('if (!member)'),'SOURCE_TRUNCATED_PID_OR_MEMBERSHIP');
  const env=methodBody(source,'private static string EnvironmentBlock');
  for(const name of ['SystemRoot','WINDIR','TEMP','TMP'])check(env.includes('"'+name+'"'),'SOURCE_ENV_ALLOWLIST');
  check(env.includes('entries.Length != 4')&&env.includes('values.ContainsKey(name)')&&env.includes('Temporary directory outside ownership'),'SOURCE_ENV_BOUNDS');
  const abi=methodBody(source,'private static void RequireX64Layout');
  for(const value of ['IntPtr.Size != 8','!= 64','!= 144','!= 104','!= 112','!= 24'])check(abi.includes(value),'SOURCE_X64_ABI');
  check(!codeOnly(source).includes('DateTime.'),'SOURCE_MONOTONIC_DEADLINE');
  return {sourceStructureChecked:true,compiled:false,nativeLoaded:false,nativeQualified:false,physicalExecuted:false,policy:POLICY};
}
