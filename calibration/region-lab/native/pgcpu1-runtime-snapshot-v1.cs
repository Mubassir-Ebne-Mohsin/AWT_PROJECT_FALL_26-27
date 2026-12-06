// Source only. Invoked by the scoped observer host; never a standalone program.
using System;using System.Collections.Generic;using System.Diagnostics;using System.Globalization;using System.Runtime.InteropServices;
namespace StressForge.PgCpu1.RuntimeV1 {
 internal static class RuntimeSnapshotV1 {
  [StructLayout(LayoutKind.Sequential)]struct Ft{public uint Low,High;public ulong Value{get{return ((ulong)High<<32)|Low;}}}
  static void Need(bool v,string code){if(!v)throw new InvalidOperationException("PGCPU1_RUNTIME_"+code);}
  static string U(ulong n){return n.ToString(CultureInfo.InvariantCulture);}
  static Dictionary<string,object> O(params object[] pairs){var d=new Dictionary<string,object>();for(int i=0;i<pairs.Length;i+=2)d.Add((string)pairs[i],pairs[i+1]);return d;}
  internal static object CheckThread(uint pid,string birth,uint tid,string threadBirth,string challenge,long deadline){
   Need(pid>0&&tid>0&&System.Text.RegularExpressions.Regex.IsMatch(challenge??"","^[a-f0-9]{64}$"),"THREAD_INPUT");
   long before=Stopwatch.GetTimestamp();IntPtr process=OpenProcess(0x00101000,false,pid),thread=IntPtr.Zero;
   try{Ft pc,pe,pk,pu,tc,te,tk,tu;Need(process!=IntPtr.Zero&&WaitForSingleObject(process,0)==258&&GetProcessTimes(process,out pc,out pe,out pk,out pu)&&U(pc.Value)==birth,"PROCESS_EPOCH");
    thread=OpenThread(0x00100800,false,tid);Need(thread!=IntPtr.Zero&&GetThreadId(thread)==tid&&GetProcessIdOfThread(thread)==pid&&WaitForSingleObject(thread,0)==258,"THREAD_OWNER");
    Need(GetThreadTimes(thread,out tc,out te,out tk,out tu)&&U(tc.Value)==threadBirth&&te.Value==0,"THREAD_EPOCH");
    long through=Stopwatch.GetTimestamp();Need(through<deadline&&WaitForSingleObject(thread,0)==258&&WaitForSingleObject(process,0)==258,"THREAD_DEADLINE_EXIT");
    return O("pid",pid,"creationToken",birth,"osThreadId",tid,"threadCreationToken",threadBirth,"challenge",challenge,"beforeQpc",before.ToString(CultureInfo.InvariantCulture),"throughQpc",through.ToString(CultureInfo.InvariantCulture),"heldAlive",true);
   }finally{if(thread!=IntPtr.Zero)CloseHandle(thread);if(process!=IntPtr.Zero)CloseHandle(process);}
  }
  [DllImport("kernel32.dll",SetLastError=true)]static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
  [DllImport("kernel32.dll",SetLastError=true)]static extern IntPtr OpenThread(uint access,bool inherit,uint tid);
  [DllImport("kernel32.dll")]static extern uint GetThreadId(IntPtr thread);
  [DllImport("kernel32.dll")]static extern uint GetProcessIdOfThread(IntPtr thread);
  [DllImport("kernel32.dll")]static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetProcessTimes(IntPtr process,out Ft creation,out Ft exit,out Ft kernel,out Ft user);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetThreadTimes(IntPtr thread,out Ft creation,out Ft exit,out Ft kernel,out Ft user);
  [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
 }
}
