// Engineering source only. C# 5; no compilation or execution authorization.
// Associate with an EMPTY child Job before CreateProcess. Notifications are hints;
// final TotalProcesses and independent TDH lifetimes must both join every held epoch.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace StressForge.PgCpu1.AcquisitionV8 {
 internal sealed class HeldDescendantCaptureV2 {
  [StructLayout(LayoutKind.Sequential)] struct Association { internal IntPtr Key, Port; }
  [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern IntPtr CreateIoCompletionPort(IntPtr file, IntPtr existing, UIntPtr key, uint concurrency);
  [DllImport("kernel32.dll", EntryPoint="SetInformationJobObject", ExactSpelling=true, SetLastError=true)] static extern bool Associate(IntPtr job, int cls, ref Association value, uint size);
  [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern bool GetQueuedCompletionStatus(IntPtr port, out uint message, out UIntPtr key, out IntPtr pid, uint timeout);
  [DllImport("kernel32.dll", ExactSpelling=true)] static extern uint GetProcessId(IntPtr process);
  sealed class Row {
   internal IntPtr Handle; internal FileStream Image; internal uint Pid, ParentPid;
   internal ulong Birth; internal long OpenedQpc; internal bool OpenedAlive;
   internal string Nonce, Lease, Path, Sha, FileId; internal long Bytes;
  }
  readonly object gate=new object(); readonly IntPtr job; readonly string container;
  readonly List<Row> rows=new List<Row>(); readonly List<string> faults=new List<string>();
  long cleanupCutoff;
  const uint WakeMessage = 0x53504647;
  [DllImport("kernel32.dll", ExactSpelling=true, SetLastError=true)] static extern bool PostQueuedCompletionStatus(IntPtr port, uint message, UIntPtr key, IntPtr value); IntPtr port; Thread pump; volatile bool stop; bool sealedCapture, disposed;
  static void Need(bool value,string code){FixedLaunchProfile.Require(value,"DESCENDANT_"+code);}
  static string T(long value){return value.ToString(CultureInfo.InvariantCulture);}
  static Dictionary<string,object> O(params object[] values){var d=new Dictionary<string,object>();for(int i=0;i<values.Length;i+=2)d.Add((string)values[i],values[i+1]);return d;}
  void Fault(string code){lock(gate){if(faults.Count<128)faults.Add(code);}}
  internal HeldDescendantCaptureV2(IntPtr heldJob,string containerId,long launchCutoffQpc){
   job=heldJob;container=containerId;Need(launchCutoffQpc>Stopwatch.GetTimestamp(),"ARM_DEADLINE");
   LaunchNative.Accounting a;uint n;
   Need(LaunchNative.QueryInformationJobObject(job,1,out a,(uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)),out n)&&a.TotalProcesses==0,"ARM_EMPTY_JOB");
   port=CreateIoCompletionPort(new IntPtr(-1),IntPtr.Zero,UIntPtr.Zero,1);Need(port!=IntPtr.Zero,"PORT_CREATE");
   try{
    var association=new Association{Key=new IntPtr(1),Port=port};
    Need(Associate(job,7,ref association,(uint)Marshal.SizeOf(typeof(Association))),"ASSOCIATE_BEFORE_CREATE");
    pump=new Thread(Pump);pump.IsBackground=true;pump.Start();
   }catch{LaunchNative.CloseHandle(port);port=IntPtr.Zero;throw;}
  }
  void Capture(uint pid){
   Row r=new Row();bool keep=false;
   try{
    r.Handle=LaunchNative.OpenProcess(LaunchNative.ProcessQueryLimitedSync,false,pid);Need(r.Handle!=IntPtr.Zero,"OPEN_RACE");
    bool inside;Need(GetProcessId(r.Handle)==pid&&LaunchNative.IsProcessInJob(r.Handle,job,out inside)&&inside,"MEMBERSHIP");
    LaunchNative.FileTime birth,exit,kernel,user;
    Need(LaunchNative.GetProcessTimes(r.Handle,out birth,out exit,out kernel,out user)&&birth.Value>0,"BIRTH");
    r.Pid=pid;r.Birth=birth.Value;r.OpenedAlive=LaunchNative.WaitForSingleObject(r.Handle,0)==258;r.OpenedQpc=Stopwatch.GetTimestamp();
    Need(r.OpenedAlive,"EXITED_BEFORE_HOLD");
    LaunchNative.BasicInfo basic;int length;Need(LaunchNative.NtQueryInformationProcess(r.Handle,0,out basic,Marshal.SizeOf(typeof(LaunchNative.BasicInfo)),out length)==0&&basic.Parent.ToInt64()>0&&basic.Parent.ToInt64()<=UInt32.MaxValue,"PARENT");
    r.ParentPid=(uint)basic.Parent.ToInt64();var name=new StringBuilder(32768);uint chars=(uint)name.Capacity;
    Need(LaunchNative.QueryFullProcessImageNameW(r.Handle,0,name,ref chars),"PATH");r.Path=name.ToString();
    Need(r.Path.Length>0&&r.Path.Length<=2048,"PATH_BUDGET");
    r.Image=new FileStream(r.Path,FileMode.Open,FileAccess.Read,FileShare.Read);
    LaunchNative.FileInfo fi;Need(LaunchNative.GetFileInformationByHandle(r.Image.SafeFileHandle,out fi)&&(fi.Attributes&0x400)==0,"FILE_REPARSE_OR_ID");
    r.FileId=fi.Volume.ToString("x8",CultureInfo.InvariantCulture)+":"+fi.IndexHigh.ToString("x8",CultureInfo.InvariantCulture)+fi.IndexLow.ToString("x8",CultureInfo.InvariantCulture);
    r.Bytes=r.Image.Length;Need(r.Bytes>0&&r.Bytes<=134217728,"IMAGE_BUDGET");
    using(SHA256 sha=SHA256.Create())r.Sha=BitConverter.ToString(sha.ComputeHash(r.Image)).Replace("-","").ToLowerInvariant();
    r.Nonce=Guid.NewGuid().ToString("N");r.Lease="desc-"+Guid.NewGuid().ToString("N");
    lock(gate){Need(!disposed&&!sealedCapture&&rows.Count<1024,"ROW_CAP_OR_CLOSED");foreach(Row prior in rows)Need(prior.Pid!=pid||prior.Birth!=r.Birth,"DUPLICATE_EPOCH");rows.Add(r);keep=true;}
   }catch(Exception e){Fault(e.Message);}finally{if(!keep){if(r.Image!=null)r.Image.Dispose();if(r.Handle!=IntPtr.Zero)LaunchNative.CloseHandle(r.Handle);}}
  }
  void Pump(){
   try{while(!stop){uint message;UIntPtr key;IntPtr value;bool ok=GetQueuedCompletionStatus(port,out message,out key,out value,10);
    if(!ok){int code=Marshal.GetLastWin32Error();if(code!=258)Fault("PORT_WAIT:"+code.ToString(CultureInfo.InvariantCulture));continue;}
    Need(key.ToUInt64()==1,"PORT_KEY");
    if(message==WakeMessage&&stop)break;
    if(message==6){long pid=value.ToInt64();Need(pid>0&&pid<=UInt32.MaxValue,"NOTIFICATION_PID");Capture((uint)pid);}
    else if(message==3)Fault("ACTIVE_PROCESS_LIMIT");
    // Exit notifications are NOT proofs; WaitForSingleObject on retained handles is.
   }}catch(Exception e){Fault(e.Message);}
  }
  internal void BindCleanupCutoff(long originalCutoffQpc){
   lock(gate){Need(originalCutoffQpc>0,"CLEANUP_CUTOFF");if(cleanupCutoff==0)cleanupCutoff=originalCutoffQpc;Need(cleanupCutoff==originalCutoffQpc,"CLEANUP_CUTOFF_RESET");}
  }
  bool StopAndJoin(long originalCutoffQpc,int maximumWaitMs){
   BindCleanupCutoff(originalCutoffQpc);stop=true;
   if(port!=IntPtr.Zero&&!PostQueuedCompletionStatus(port,WakeMessage,new UIntPtr(1),IntPtr.Zero))Fault("WAKE_FAILED:"+Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
   int left=(int)Math.Max(0,Math.Min(maximumWaitMs,(originalCutoffQpc-Stopwatch.GetTimestamp())*1000/Stopwatch.Frequency));
   return pump==null||!pump.IsAlive||pump.Join(left);
  }
  internal object[] Seal(uint rootPid,ulong rootBirth,uint expectedTotal,long originalCutoffQpc){
   Need(!disposed&&!sealedCapture,"SEAL_ONCE");
   // Missing notices are invalid immediately after a bounded wake/join; never wait for
   // impossible counts until the shared cleanup deadline and starve later leases.
   Need(StopAndJoin(originalCutoffQpc,50),"PUMP_JOIN_TIMEOUT");
   lock(gate){
    sealedCapture=true;Need(faults.Count==0&&rows.Count==expectedTotal&&expectedTotal>=1,"MISSING_OR_INVALID_CAPTURE");
    int rootCount=0;var result=new List<object>();
    foreach(Row r in rows){
     Need(Stopwatch.GetTimestamp()<originalCutoffQpc,"ORIGINAL_CUTOFF");
     Need(LaunchNative.WaitForSingleObject(r.Handle,0)==0,"HELD_PROCESS_STILL_ACTIVE");uint code;Need(LaunchNative.GetExitCodeProcess(r.Handle,out code),"HELD_EXIT_CODE");
     if(r.Pid==rootPid&&r.Birth==rootBirth){rootCount++;continue;}
     result.Add(O("identity",O("pid",r.Pid,"creationFileTime",r.Birth.ToString(CultureInfo.InvariantCulture),"nonce",r.Nonce,"imageSha256",r.Sha,"imageFileId",r.FileId,"containerId",container,"handleLeaseId",r.Lease),"parentPid",r.ParentPid,"imagePath",r.Path,"imageBytes",r.Bytes,"openedQpc",T(r.OpenedQpc),"checkedQpc",T(Stopwatch.GetTimestamp()),"openedAlive",r.OpenedAlive,"heldProcess",true,"heldImage",true,"jobMember",true,"exited",true,"exitCode",code));
    }
    Need(rootCount==1,"ROOT_EPOCH");return result.ToArray();
   }
  }
  internal bool HandlesClosed {get{lock(gate){if(!disposed||port!=IntPtr.Zero||pump!=null&&pump.IsAlive)return false;foreach(Row r in rows)if(r.Handle!=IntPtr.Zero||r.Image!=null)return false;return true;}}}
  internal void DisposeUntil(long originalCutoffQpc){
   if(!StopAndJoin(originalCutoffQpc,5000)){Fault("DISPOSE_PUMP_PENDING");return;}
   lock(gate){disposed=true;foreach(Row r in rows){if(r.Image!=null){r.Image.Dispose();r.Image=null;}if(r.Handle!=IntPtr.Zero&&LaunchNative.CloseHandle(r.Handle))r.Handle=IntPtr.Zero;}if(port!=IntPtr.Zero&&LaunchNative.CloseHandle(port))port=IntPtr.Zero;}
  }

 }
}
