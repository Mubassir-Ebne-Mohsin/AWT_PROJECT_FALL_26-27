// ENGINEERING SOURCE ONLY. Approved V2 library primitive; no Main, receipt loader, RPC host or execution authority.
// New launch kernel, not a revision or capability claim for the frozen V5 broker.
using System;
using System.ComponentModel;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;
namespace StressForge.PgCpu1.AcquisitionV4 {
 internal static class LaunchNative {
  internal const uint Suspended=0x4,UnicodeEnvironment=0x400,ExtendedStartup=0x80000,NoWindow=0x08000000;
  internal static readonly IntPtr JobListAttribute=new IntPtr(0x0002000D);
  [StructLayout(LayoutKind.Sequential)] internal struct FileTime {internal uint Low,High;internal ulong Value {get{return ((ulong)High<<32)|Low;}}}
  [StructLayout(LayoutKind.Sequential)] internal struct FileInfo {internal uint Attributes;internal FileTime Creation,Access,Write;internal uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;}
  [StructLayout(LayoutKind.Sequential)] internal struct IoCounters {internal ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;}
  [StructLayout(LayoutKind.Sequential)] internal struct BasicLimits {internal long ProcessTime,JobTime;internal uint Flags;internal UIntPtr MinWorkingSet,MaxWorkingSet;internal uint ActiveLimit;internal UIntPtr Affinity;internal uint Priority,Scheduling;}
  [StructLayout(LayoutKind.Sequential)] internal struct ExtendedLimits {internal BasicLimits Basic;internal IoCounters Io;internal UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;}
  [StructLayout(LayoutKind.Sequential)] internal struct Accounting {internal long UserTime,KernelTime,PeriodUser,PeriodKernel;internal uint PageFaults,TotalProcesses,ActiveProcesses,TotalTerminatedProcesses;}
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] internal struct Startup {internal int Size;internal string Reserved,Desktop,Title;internal int X,Y,XSize,YSize,XChars,YChars,Fill;internal uint Flags;internal short Show,ReservedSize;internal IntPtr ReservedBytes,Stdin,Stdout,Stderr;}
  [StructLayout(LayoutKind.Sequential)] internal struct StartupEx {internal Startup Startup;internal IntPtr Attributes;}
  [StructLayout(LayoutKind.Sequential)] internal struct ProcessInfo {internal IntPtr Process,Thread;internal uint Pid,Tid;}
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern IntPtr CreateJobObjectW(IntPtr security,string name);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool SetInformationJobObject(IntPtr job,int cls,ref ExtendedLimits limits,uint size);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool QueryInformationJobObject(IntPtr job,int cls,out Accounting accounting,uint size,out uint length);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool inside);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref UIntPtr size);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr key,IntPtr value,UIntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll",ExactSpelling=true)] internal static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] internal static extern bool CreateProcessW(string image,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,string directory,ref StartupEx startup,out ProcessInfo info);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool GetProcessTimes(IntPtr process,out FileTime birth,out FileTime exit,out FileTime kernel,out FileTime user);
  [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] internal static extern bool QueryFullProcessImageNameW(IntPtr process,uint flags,StringBuilder name,ref uint length);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool GetFileInformationByHandle(SafeFileHandle file,out FileInfo info);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool TerminateJobObject(IntPtr job,uint exitCode);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] internal static extern bool CloseHandle(IntPtr handle);
 }
 // Instantiated only by a future authenticated/pinned private host. Hashes alone are not consent.
 internal sealed class FixedLaunchProfile {
  internal readonly string Id,Image,CommandLine,EnvironmentBlock,Directory,Sha256,FileId;
  internal readonly long Bytes;
  internal FixedLaunchProfile(string id,string image,string commandLine,string commandSha256,string environmentBlock,string environmentSha256,string directory,string sha256,string fileId,long bytes) {
   Require(Array.IndexOf(new string[]{"initdb","pgctl-start","createdb","power-helper","emergency-stop","safety-control"},id)>=0,"PROFILE");
   Require(Path.IsPathRooted(image)&&Path.GetFullPath(image)==image&&image.IndexOf('"')<0&&image.IndexOf('\0')<0&&image.IndexOf('\r')<0&&image.IndexOf('\n')<0,"IMAGE_PATH");
   Require(Path.IsPathRooted(directory)&&Path.GetFullPath(directory)==directory,"DIRECTORY");
   Require(commandLine!=null&&commandLine.Length<30000&&commandLine.StartsWith("\""+image+"\"",StringComparison.Ordinal)&&commandLine.IndexOf('\0')<0&&Hash(Encoding.UTF8.GetBytes(commandLine))==commandSha256,"ARGUMENTS_PIN");
   Require(environmentBlock!=null&&environmentBlock.Length>=2&&environmentBlock.Length<=32767&&environmentBlock.EndsWith("\0\0",StringComparison.Ordinal)&&Hash(Encoding.Unicode.GetBytes(environmentBlock))==environmentSha256,"ENVIRONMENT_PIN");
   Require(sha256!=null&&System.Text.RegularExpressions.Regex.IsMatch(sha256,"^[a-f0-9]{64}$")&&fileId!=null&&fileId.Length>0&&bytes>0&&bytes<=134217728,"IMAGE_PIN");
   Id=id;Image=image;CommandLine=commandLine;EnvironmentBlock=environmentBlock;Directory=directory;Sha256=sha256;FileId=fileId;Bytes=bytes;
  }
  internal static void Require(bool ok,string code){if(!ok)throw new InvalidOperationException("PGCPU1_LAUNCH_"+code);}
  internal static string Hash(byte[] b){using(SHA256 h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(b)).Replace("-","").ToLowerInvariant();}
 }
 internal sealed class OwnedLaunchRegistry {
  private readonly List<HeldLaunch> scopes=new List<HeldLaunch>();
  internal void Track(HeldLaunch owned){lock(scopes){FixedLaunchProfile.Require(scopes.Count<1024,"REGISTRY_CAP");foreach(HeldLaunch x in scopes)FixedLaunchProfile.Require(x.Nonce!=owned.Nonce&&x.LeaseId!=owned.LeaseId&&x.ContainerId!=owned.ContainerId,"REGISTRY_DUPLICATE");scopes.Add(owned);}}
  internal HeldLaunch[] Snapshot(){lock(scopes){return scopes.ToArray();}}
 }
 internal sealed class HeldLaunch : IDisposable {
  private readonly object gate=new object();
  private readonly List<string> cleanupFaults=new List<string>();
  internal string[] CleanupFaults {get{return cleanupFaults.ToArray();}}
  internal bool HandlesClosed {get{return closed&&job==IntPtr.Zero&&process==IntPtr.Zero&&thread==IntPtr.Zero&&imageLease==null&&cleanupFaults.Count==0;}}
  private JobEvidenceEmitterV3 jobEvidence;private IntPtr job,process,thread;private FileStream imageLease;private bool resumed,failed,closed;private long resumeQpc,launchDeadlineQpc,cleanupCutoffQpc;
  internal readonly string Nonce,LeaseId,ContainerId;
  internal uint Pid {get;private set;}internal uint OsThreadId {get;private set;}internal ulong Birth {get;private set;}
  internal string ImageSha256 {get;private set;}internal string ImageFileId {get;private set;}
  internal long CreatedObservationQpc {get;private set;}
  private static void Need(bool v,string c){FixedLaunchProfile.Require(v,c);}
  private static void Win(bool v,string c){if(!v)throw new Win32Exception(Marshal.GetLastWin32Error(),"PGCPU1_LAUNCH_"+c);}
  private static long Now(){return Stopwatch.GetTimestamp();}
  private void Deadline(long cutoff){Need(cutoff>Now(),"DEADLINE");}
  private HeldLaunch(string nonce,string lease,string container){Nonce=nonce;LeaseId=lease;ContainerId=container;}
  private void VerifyImage(FixedLaunchProfile spec){
   LaunchNative.FileInfo info;Win(LaunchNative.GetFileInformationByHandle(imageLease.SafeFileHandle,out info),"FILE_ID");Need((info.Attributes&0x400)==0,"FILE_REPARSE");
   string fileId=info.Volume.ToString("x8",CultureInfo.InvariantCulture)+":"+info.IndexHigh.ToString("x8",CultureInfo.InvariantCulture)+info.IndexLow.ToString("x8",CultureInfo.InvariantCulture);
   Need(fileId==spec.FileId&&imageLease.Length==spec.Bytes,"FILE_PIN");imageLease.Position=0;string sha;using(SHA256 h=SHA256.Create())sha=BitConverter.ToString(h.ComputeHash(imageLease)).Replace("-","").ToLowerInvariant();Need(sha==spec.Sha256,"FILE_HASH");ImageSha256=sha;ImageFileId=fileId;
  }
  internal static HeldLaunch CreateSuspended(OwnedLaunchRegistry registry,FixedLaunchProfile spec,string nonce,string lease,string container,long cutoffQpc){
   Need(Environment.OSVersion.Platform==PlatformID.Win32NT&&IntPtr.Size==8,"PLATFORM");
   Need(!String.IsNullOrEmpty(nonce)&&!String.IsNullOrEmpty(lease)&&!String.IsNullOrEmpty(container),"BINDING");
   HeldLaunch owned=new HeldLaunch(nonce,lease,container);owned.launchDeadlineQpc=cutoffQpc;Need(registry!=null,"REGISTRY_REQUIRED");registry.Track(owned);IntPtr attrs=IntPtr.Zero,jobArray=IntPtr.Zero,environment=IntPtr.Zero;bool attributesInitialized=false;
   lock(owned.gate){Need(!owned.closed,"CLOSED_DURING_CREATE");
   try {
    owned.Deadline(cutoffQpc);
    owned.imageLease=new FileStream(spec.Image,FileMode.Open,FileAccess.Read,FileShare.Read);owned.VerifyImage(spec);
    owned.job=LaunchNative.CreateJobObjectW(IntPtr.Zero,null);Win(owned.job!=IntPtr.Zero,"JOB_CREATE");
    owned.jobEvidence=new JobEvidenceEmitterV3(owned.job,container,1024U);owned.jobEvidence.SetOnce();
    UIntPtr size=UIntPtr.Zero;LaunchNative.InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);Need(size.ToUInt64()>0&&size.ToUInt64()<=1048576,"ATTRIBUTE_SIZE");attrs=Marshal.AllocHGlobal(checked((int)size.ToUInt64()));
    Win(LaunchNative.InitializeProcThreadAttributeList(attrs,1,0,ref size),"ATTRIBUTE_INIT");attributesInitialized=true;jobArray=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobArray,owned.job);
    Win(LaunchNative.UpdateProcThreadAttribute(attrs,0,LaunchNative.JobListAttribute,jobArray,new UIntPtr((uint)IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"ATOMIC_JOB_LIST");
    environment=Marshal.StringToHGlobalUni(spec.EnvironmentBlock);LaunchNative.StartupEx startup=new LaunchNative.StartupEx();startup.Startup.Size=Marshal.SizeOf(typeof(LaunchNative.StartupEx));startup.Attributes=attrs;
    owned.Deadline(cutoffQpc);LaunchNative.ProcessInfo pi;
    bool created=LaunchNative.CreateProcessW(spec.Image,new StringBuilder(spec.CommandLine),IntPtr.Zero,IntPtr.Zero,false,LaunchNative.Suspended|LaunchNative.UnicodeEnvironment|LaunchNative.ExtendedStartup|LaunchNative.NoWindow,environment,spec.Directory,ref startup,out pi);
    int createError=created?0:Marshal.GetLastWin32Error();
    // Register every returned handle before branching, identity queries, callbacks or waits.
    owned.process=pi.Process;owned.thread=pi.Thread;owned.Pid=pi.Pid;owned.OsThreadId=pi.Tid;owned.CreatedObservationQpc=Now();
    if(!created)throw new Win32Exception(createError,"PGCPU1_LAUNCH_CREATE");Need(owned.process!=IntPtr.Zero&&owned.thread!=IntPtr.Zero&&owned.Pid>0&&owned.OsThreadId>0,"PARTIAL_CREATE");owned.Deadline(cutoffQpc);
    bool inJob;Win(LaunchNative.IsProcessInJob(owned.process,owned.job,out inJob),"JOB_QUERY");Need(inJob,"JOB_MEMBERSHIP");
    LaunchNative.FileTime birth,exit,kernel,user;Win(LaunchNative.GetProcessTimes(owned.process,out birth,out exit,out kernel,out user),"HELD_BIRTH");owned.Birth=birth.Value;Need(owned.Birth>0,"BIRTH");
    StringBuilder name=new StringBuilder(32768);uint length=(uint)name.Capacity;Win(LaunchNative.QueryFullProcessImageNameW(owned.process,0,name,ref length),"HELD_IMAGE");Need(String.Equals(name.ToString(),spec.Image,StringComparison.OrdinalIgnoreCase),"HELD_IMAGE_PATH");
    owned.VerifyImage(spec);owned.Deadline(cutoffQpc);return owned;
   }catch{owned.failed=true;owned.Dispose();throw;}
   finally{if(attributesInitialized)LaunchNative.DeleteProcThreadAttributeList(attrs);if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(jobArray!=IntPtr.Zero)Marshal.FreeHGlobal(jobArray);if(environment!=IntPtr.Zero)Marshal.FreeHGlobal(environment);}
   }
  }
  internal long ResumeOnce(string matchingNonce,string matchingLease,uint matchingPid,ulong matchingBirth,bool observerOwnershipReady,long originalDeadlineQpc){lock(gate){
   try{Need(originalDeadlineQpc==launchDeadlineQpc,"ORIGINAL_LAUNCH_DEADLINE");Need(!closed&&!failed&&!resumed&&observerOwnershipReady&&matchingNonce==Nonce&&matchingLease==LeaseId&&matchingPid==Pid&&matchingBirth==Birth,"RESUME_BINDING");Deadline(originalDeadlineQpc);
    Need(LaunchNative.WaitForSingleObject(process,0)==258,"PROCESS_ALIVE");resumed=true;resumeQpc=Now();uint prior=LaunchNative.ResumeThread(thread);Need(prior==1,"RESUME_COUNT");Deadline(originalDeadlineQpc);return resumeQpc;
   }catch{failed=true;Dispose();throw;}
  }}
  internal bool TryExit(out uint exitCode,out long observedQpc){lock(gate){
   Need(!closed&&process!=IntPtr.Zero,"HELD_EXIT_HANDLE");uint wait=LaunchNative.WaitForSingleObject(process,0);Need(wait==0||wait==258,"WAIT_FAILED");observedQpc=Now();exitCode=0;if(wait==258)return false;Win(LaunchNative.GetExitCodeProcess(process,out exitCode),"EXIT_CODE");return true;
  }}
  internal Dictionary<string,object> LimitEvidence(string policySha256){lock(gate){Need(!closed&&job!=IntPtr.Zero&&jobEvidence!=null,"LIMIT_EVIDENCE_HANDLE");return jobEvidence.Snapshot(policySha256);}}
  internal LaunchNative.Accounting Accounting(){lock(gate){Need(!closed&&job!=IntPtr.Zero,"JOB_HANDLE");LaunchNative.Accounting a;uint length;Win(LaunchNative.QueryInformationJobObject(job,1,out a,(uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)),out length),"ACCOUNTING");Need(length>=(uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)),"ACCOUNTING_SIZE");return a;}}
  internal bool StopUntil(long originalCutoffQpc){lock(gate){
   Need(!closed&&job!=IntPtr.Zero,"CLEANUP_HANDLE");long entered=Now();Need(originalCutoffQpc>entered&&originalCutoffQpc-entered<=checked(5*Stopwatch.Frequency),"CLEANUP_BUDGET");if(cleanupCutoffQpc==0)cleanupCutoffQpc=originalCutoffQpc;Need(cleanupCutoffQpc==originalCutoffQpc,"CLEANUP_CUTOFF_RESET");Deadline(originalCutoffQpc);Win(LaunchNative.TerminateJobObject(job,1),"JOB_TERMINATE");
   while(Now()<originalCutoffQpc){if(Accounting().ActiveProcesses==0)return true;System.Threading.Thread.Sleep(1);}failed=true;return false;
  }}
  private void CloseOwned(ref IntPtr handle,string name){if(handle==IntPtr.Zero)return;if(LaunchNative.CloseHandle(handle))handle=IntPtr.Zero;else cleanupFaults.Add(name+":"+Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));}
  public void Dispose(){lock(gate){if(closed)return;closed=true;
   // Preserve cleanup failures and handles in the owner registry; never manufacture success.
   // Startup Job survives the pg_ctl root exit until explicit cleanup/disposal.
   if(job!=IntPtr.Zero&&!LaunchNative.TerminateJobObject(job,1))cleanupFaults.Add("TERMINATE:"+Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
   CloseOwned(ref job,"JOB_CLOSE");CloseOwned(ref thread,"THREAD_CLOSE");CloseOwned(ref process,"PROCESS_CLOSE");
   if(imageLease!=null){try{imageLease.Dispose();imageLease=null;}catch(Exception e){cleanupFaults.Add("IMAGE_CLOSE:"+e.GetType().Name);}}
  }}
 }
}
