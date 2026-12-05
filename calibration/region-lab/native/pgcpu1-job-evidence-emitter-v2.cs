// Source only. Borrowed private Job handle; no process launch or notification-silence claim.
using System;using System.Collections.Generic;using System.Diagnostics;using System.Globalization;using System.Runtime.InteropServices;
namespace StressForge.PgCpu1.AcquisitionV3 {
 internal sealed class JobEvidenceEmitterV2 {
  readonly IntPtr job;readonly string container;readonly uint cap;bool set;long setQpc,beforeQpc;uint beforeFlags;
  static void Need(bool v,string c){FixedLaunchProfile.Require(v,"JOB_EVIDENCE_"+c);}
  static string T(long n){return n.ToString(CultureInfo.InvariantCulture);}
  static Dictionary<string,object> O(params object[] p){var d=new Dictionary<string,object>();for(int i=0;i<p.Length;i+=2)d.Add((string)p[i],p[i+1]);return d;}
  [DllImport("kernel32.dll",EntryPoint="QueryInformationJobObject",ExactSpelling=true,SetLastError=true)]static extern bool QueryLimits(IntPtr job,int cls,out LaunchNative.ExtendedLimits value,uint size,out uint length);
  internal JobEvidenceEmitterV2(IntPtr heldJob,string containerId,uint activeCap){Need(heldJob!=IntPtr.Zero&&!String.IsNullOrEmpty(containerId)&&(activeCap==1024||activeCap==1025),"INPUT");job=heldJob;container=containerId;cap=activeCap;}
  LaunchNative.ExtendedLimits Limits(){LaunchNative.ExtendedLimits v;uint size=(uint)Marshal.SizeOf(typeof(LaunchNative.ExtendedLimits)),length;Need(QueryLimits(job,9,out v,size,out length)&&length>=size,"QUERY_LIMITS");Need(v.Basic.Flags==8200&&v.Basic.ActiveLimit==cap,"LIMIT_CHANGED");return v;}
  internal void SetOnce(){Need(!set,"SET_ONCE");set=true;var v=new LaunchNative.ExtendedLimits();v.Basic.Flags=8200;v.Basic.ActiveLimit=cap;Need(LaunchNative.SetInformationJobObject(job,9,ref v,(uint)Marshal.SizeOf(typeof(LaunchNative.ExtendedLimits))),"SET");setQpc=Stopwatch.GetTimestamp();var observed=Limits();beforeFlags=observed.Basic.Flags;beforeQpc=Stopwatch.GetTimestamp();}
  internal Dictionary<string,object> Snapshot(string policySha256){Need(set&&System.Text.RegularExpressions.Regex.IsMatch(policySha256??"","^[a-f0-9]{64}$"),"POLICY");LaunchNative.Accounting a;uint length,size=(uint)Marshal.SizeOf(typeof(LaunchNative.Accounting));Need(LaunchNative.QueryInformationJobObject(job,1,out a,size,out length)&&length>=size,"ACCOUNTING");var after=Limits();long at=Stopwatch.GetTimestamp();
   var history=O("format","pgcpu1-job-limit-history-v2","policySha256",policySha256,"containerId",container,"setCalls",new object[]{O("qpc",T(setQpc),"flags",beforeFlags,"activeProcessLimit",cap)},"before",O("qpc",T(beforeQpc),"flags",beforeFlags,"activeProcessLimit",cap),"after",O("qpc",T(at),"flags",after.Basic.Flags,"activeProcessLimit",after.Basic.ActiveLimit));
   return O("format","pgcpu1-job-evidence-native-v2","policySha256",policySha256,"containerId",container,"history",history,"accounting",O("containerId",container,"totalProcesses",a.TotalProcesses,"activeProcesses",a.ActiveProcesses,"totalTerminatedProcesses",a.TotalTerminatedProcesses),"beforeCreationQpc",T(beforeQpc),"accountingQpc",T(at),"limitEvidencePending",true,"complete",false,"nativePending",true);
  }
 }
}
