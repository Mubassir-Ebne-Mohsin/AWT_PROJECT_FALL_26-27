// SOURCE ONLY. C# 5 / x64 Windows 10+. No Main, compilation, native loading or physical authorization.
// Managed control-host kernel for a separately reviewed executable/transport binding.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace StressForge.Stage9.V7 {
 public sealed class WindowsJobKernel {
  const uint KillOnClose=0x2000, JobMemory=0x200, ActiveProcess=0x8;
  const uint Suspended=0x4, UnicodeEnvironment=0x400, ExtendedStartup=0x80000, NoWindow=0x08000000;
  const uint HandleInherit=1, StartUseHandles=0x100, WaitTimeout=258;
  readonly object gate=new object(); readonly Stopwatch elapsed; double bootstrapStart;
  IntPtr job=IntPtr.Zero, process=IntPtr.Zero, thread=IntPtr.Zero;
  IntPtr inputWrite=IntPtr.Zero, outputRead=IntPtr.Zero, errorRead=IntPtr.Zero;
  FileStream nodeLock,entryLock; Timer deadlineTimer;
  bool configured,armed,sealedLaunch,acquired,released,creationPending,resumed,channelsClosed,releasing;
  int pendingWrites,pendingReaders;bool readersStarted,identityVerified;Exception readerFailure,nativeFault;
  double setupMs,runMs,absoluteMs; uint rootPid; long rootCreation;
  // Kernel clock coordinates are local elapsed milliseconds. A future wire host MUST qualify its mapping.
  public double Now { get { return elapsed.Elapsed.TotalMilliseconds; } }
  static void Check(bool result,string action) { if(!result) throw new Win32Exception(Marshal.GetLastWin32Error(),action); }
  static void Drop(ref IntPtr h) { if(h!=IntPtr.Zero) { Check(CloseHandle(h),"CloseHandle"); h=IntPtr.Zero; } }
  static bool IsZero(IntPtr h) { return h==IntPtr.Zero; }
  void RequireOpen() { if(released||releasing||IsZero(job)) throw new InvalidOperationException("JOB_NOT_OPEN"); }
  public WindowsJobKernel(Stopwatch sharedClock) {
   if(sharedClock==null||!sharedClock.IsRunning)throw new InvalidOperationException("SHARED_NATIVE_CLOCK_REQUIRED");elapsed=sharedClock;bootstrapStart=Now;
   if(IntPtr.Size!=8) throw new PlatformNotSupportedException("X64_REQUIRED");
   job=CreateJobObject(IntPtr.Zero,null);if(IsZero(job))throw new Win32Exception(Marshal.GetLastWin32Error(),"CreateJobObject");
   try { Check(SetHandleInformation(job,HandleInherit,0),"JobNonInheritable");
    // Install kill-on-close immediately, before exposing the resource or allowing acquisition.
    var limits=new ExtendedLimits();limits.Basic.LimitFlags=KillOnClose;
    Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))),"InitialKillOnClose");
    setupMs=bootstrapStart+5000;runMs=bootstrapStart+60000;absoluteMs=bootstrapStart+60000;
    deadlineTimer=new Timer(delegate(object unused) { try { Tick(); } catch(Exception error) { lock(gate){nativeFault=error;} EmergencyClose(); } },null,0,10);
   } catch { CloseHandle(job);job=IntPtr.Zero;throw; }
  }
  public void Configure(long memoryBytes,int processLimit) { lock(gate) {
   RequireOpen();if(configured||armed||memoryBytes!=268435456||processLimit!=32)throw new InvalidOperationException("POLICY_FIXED");
   var limits=new ExtendedLimits();limits.Basic.LimitFlags=KillOnClose|JobMemory|ActiveProcess;
   limits.Basic.ActiveProcessLimit=(uint)processLimit;limits.JobMemoryLimit=new UIntPtr((ulong)memoryBytes);
   Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))),"SetJobLimits");
   ExtendedLimits observed;uint returned;
   Check(QueryExtended(job,9,out observed,(uint)Marshal.SizeOf(typeof(ExtendedLimits)),out returned),"ReadJobLimits");
   if(observed.Basic.LimitFlags!=limits.Basic.LimitFlags||observed.Basic.ActiveProcessLimit!=32||observed.JobMemoryLimit.ToUInt64()!=268435456)throw new InvalidOperationException("JOB_POLICY_UNVERIFIED");configured=true;
  }}
  public void Arm(double setupCutoff,double runCutoff,double absoluteCutoff) { lock(gate) {
   RequireOpen();double now=Now;
   if(!configured||armed||sealedLaunch||!Finite(setupCutoff)||!Finite(runCutoff)||!Finite(absoluteCutoff)||setupCutoff<=now||setupCutoff>bootstrapStart+5000||runCutoff<setupCutoff||absoluteCutoff<runCutoff||absoluteCutoff-runCutoff>5000||absoluteCutoff>bootstrapStart+60000)throw new InvalidOperationException("IMMUTABLE_CUTOFFS_REQUIRED");
   setupMs=setupCutoff;runMs=runCutoff;absoluteMs=absoluteCutoff;armed=true;
  }}
  static bool Finite(double n) { return !Double.IsNaN(n)&&!Double.IsInfinity(n)&&n>=0; }
  void Tick() { lock(gate) { if(released)return;double now=Now;if((!acquired&&now>=setupMs)||now>=runMs||now>=absoluteMs) {sealedLaunch=true;if(!IsZero(job))Check(TerminateJobObject(job,0xE7),"DeadlineTerminateJob");} } }
  void EmergencyClose() { lock(gate) { sealedLaunch=true;if(!IsZero(job)&&!TerminateJobObject(job,0xE8))nativeFault=new Win32Exception(Marshal.GetLastWin32Error(),"EmergencyTerminateJob"); } }
  static FileStream Pin(string filename,string expectedHash) {
   string full=Path.GetFullPath(filename);if(!Path.IsPathRooted(full)||full.StartsWith(@"\\",StringComparison.Ordinal)||full.IndexOf(':',2)>=0)throw new InvalidOperationException("LOCAL_PROFILE_FILE_REQUIRED");
   for(string p=full;!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new InvalidOperationException("REPARSE_PROFILE_FILE");
   var stream=new FileStream(full,FileMode.Open,FileAccess.Read,FileShare.Read);
   try { using(var hash=SHA256.Create()) { string actual=BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant();if(actual!=expectedHash)throw new InvalidOperationException("PROFILE_HASH_CHANGED"); } stream.Position=0;return stream; } catch { stream.Dispose();throw; }
  }
  static string Quote(string value) {
   if(value==null||value.IndexOf('\0')>=0)throw new InvalidOperationException("INVALID_ARGUMENT");
   var b=new StringBuilder("\"");int slashes=0;foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='"'){b.Append('\\',slashes*2+1);b.Append('"');slashes=0;continue;}b.Append('\\',slashes);slashes=0;b.Append(c);}b.Append('\\',slashes*2);b.Append('"');return b.ToString();
  }
  static IntPtr EnvironmentBlock(IDictionary<string,string> environment) {
   if(environment==null||environment.Count>32)throw new InvalidOperationException("EXACT_ENVIRONMENT_REQUIRED");var names=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
   foreach(var pair in environment){if(String.IsNullOrEmpty(pair.Key)||pair.Key.IndexOfAny(new char[]{'=','\0'})>=0||pair.Value==null||pair.Value.IndexOf('\0')>=0||pair.Key.StartsWith("NODE_",StringComparison.OrdinalIgnoreCase)||names.ContainsKey(pair.Key))throw new InvalidOperationException("UNSAFE_ENVIRONMENT");names.Add(pair.Key,pair.Value);}
   var b=new StringBuilder();foreach(var pair in names)b.Append(pair.Key).Append('=').Append(pair.Value).Append('\0');b.Append('\0');if(names.Count==0)b.Append('\0');if(b.Length>32767)throw new InvalidOperationException("ENVIRONMENT_LIMIT");return Marshal.StringToHGlobalUni(b.ToString());
  }
  public IDictionary<string,object> CreateSuspended(string nodePath,string nodeSha,string entryPath,string entrySha,IList<string> arguments,IDictionary<string,string> environment) {
   lock(gate) { RequireOpen();if(!armed||!configured||sealedLaunch||creationPending||!IsZero(process)||Now>=setupMs)throw new InvalidOperationException("LAUNCH_NOT_ALLOWED");creationPending=true; }
   IntPtr attr=IntPtr.Zero,handles=IntPtr.Zero,jobs=IntPtr.Zero,env=IntPtr.Zero,childInput=IntPtr.Zero,childOutput=IntPtr.Zero,childError=IntPtr.Zero;bool attrInitialized=false;ProcessInfo pi=new ProcessInfo();
   try {
    nodeLock=Pin(nodePath,nodeSha);entryLock=Pin(entryPath,entrySha);
    if(arguments==null||arguments.Count>16)throw new InvalidOperationException("ARGUMENT_LIMIT");
    var cmd=new StringBuilder(Quote(Path.GetFullPath(nodePath))+" "+Quote(Path.GetFullPath(entryPath)));foreach(string argument in arguments)cmd.Append(' ').Append(Quote(argument));if(cmd.Length>8192)throw new InvalidOperationException("COMMAND_LIMIT");
    env=EnvironmentBlock(environment);var sa=new SecurityAttributes();sa.Length=Marshal.SizeOf(typeof(SecurityAttributes));sa.Inherit=1;
    Check(CreatePipe(out childInput,out inputWrite,ref sa,0),"ChildInputPipe");Check(SetHandleInformation(inputWrite,HandleInherit,0),"ParentInputNonInheritable");
    Check(CreatePipe(out outputRead,out childOutput,ref sa,0),"ChildOutputPipe");Check(SetHandleInformation(outputRead,HandleInherit,0),"ParentOutputNonInheritable");
    Check(CreatePipe(out errorRead,out childError,ref sa,0),"ChildErrorPipe");Check(SetHandleInformation(errorRead,HandleInherit,0),"ParentErrorNonInheritable");
    IntPtr bytes=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref bytes);if(bytes==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error(),"AttributeSize");attr=Marshal.AllocHGlobal(bytes);Check(InitializeProcThreadAttributeList(attr,2,0,ref bytes),"AttributesInit");attrInitialized=true;
    handles=Marshal.AllocHGlobal(IntPtr.Size*3);Marshal.WriteIntPtr(handles,0,childInput);Marshal.WriteIntPtr(handles,IntPtr.Size,childOutput);Marshal.WriteIntPtr(handles,2*IntPtr.Size,childError);
    Check(UpdateProcThreadAttribute(attr,0,new IntPtr(0x20002),handles,new IntPtr(IntPtr.Size*3),IntPtr.Zero,IntPtr.Zero),"ExplicitHandleList");
    jobs=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobs,job);
    // Mandatory JOB_LIST: atomic membership at birth, including a late CreateProcess return after fencing.
    Check(UpdateProcThreadAttribute(attr,0,new IntPtr(0x2000D),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"AtomicJobList");
    var si=new StartupInfoEx();si.Startup.Size=Marshal.SizeOf(typeof(StartupInfoEx));si.Startup.Flags=StartUseHandles;si.Startup.Input=childInput;si.Startup.Output=childOutput;si.Startup.Error=childError;si.Attributes=attr;
    Check(CreateProcess(Path.GetFullPath(nodePath),cmd,IntPtr.Zero,IntPtr.Zero,true,Suspended|UnicodeEnvironment|ExtendedStartup|NoWindow,env,Path.GetDirectoryName(Path.GetFullPath(entryPath)),ref si,out pi),"CreateSuspendedContainedProcess");
    lock(gate) {
     process=pi.Process;thread=pi.Thread;rootPid=pi.Pid;pi.Process=IntPtr.Zero;pi.Thread=IntPtr.Zero;
     long exit,kernel,user;Check(GetProcessTimes(process,out rootCreation,out exit,out kernel,out user),"RootCreationIdentity");if(rootCreation<=0)throw new InvalidOperationException("ROOT_IDENTITY_UNAVAILABLE");identityVerified=true;VerifyHeldImage(process,nodeLock,nodeSha);bool member;Check(IsProcessInJob(process,job,out member),"KernelMembership");if(!member)throw new InvalidOperationException("ROOT_OUTSIDE_JOB");
     if(sealedLaunch||Now>=setupMs){sealedLaunch=true;Check(TerminateJobObject(job,0xE9),"LateLaunchFence");throw new InvalidOperationException("LATE_CREATION_FENCED");}
     return Root();
    }
   } catch { lock(gate){sealedLaunch=true;if(!IsZero(job))TerminateJobObject(job,0xEA);}throw; }
   finally { if(!IsZero(pi.Process)){TerminateProcess(pi.Process,0xEB);CloseHandle(pi.Process);}if(!IsZero(pi.Thread))CloseHandle(pi.Thread);Drop(ref childInput);Drop(ref childOutput);Drop(ref childError);if(attrInitialized)DeleteProcThreadAttributeList(attr);if(!IsZero(attr))Marshal.FreeHGlobal(attr);if(!IsZero(handles))Marshal.FreeHGlobal(handles);if(!IsZero(jobs))Marshal.FreeHGlobal(jobs);if(!IsZero(env))Marshal.FreeHGlobal(env);lock(gate){creationPending=false;} }
  }
  public IDictionary<string,object> Root() { if(IsZero(process)||!identityVerified)return null;return new Dictionary<string,object>{{"pid",(long)rootPid},{"creationFileTime",rootCreation.ToString(System.Globalization.CultureInfo.InvariantCulture)}}; }
  public void AssignMembership() {lock(gate){RequireOpen();if(IsZero(process)||sealedLaunch)throw new InvalidOperationException("ASSIGN_STATE");bool member;Check(IsProcessInJob(process,job,out member),"HeldRootMembership");if(!member)throw new InvalidOperationException("HELD_ROOT_NOT_MEMBER");}}
  public void Resume() {lock(gate){RequireOpen();if(IsZero(thread)||sealedLaunch||resumed||Now>=setupMs)throw new InvalidOperationException("RESUME_STATE");AssignMembership();if(ResumeThread(thread)!=1)throw new Win32Exception(Marshal.GetLastWin32Error(),"ResumeExactlyOnce");resumed=true;}}
  public void MarkAcquired() {lock(gate){RequireOpen();if(!resumed||sealedLaunch||acquired||Now>=setupMs)throw new InvalidOperationException("ACQUIRED_STATE");acquired=true;}}
  public void Fence() {lock(gate){RequireOpen();sealedLaunch=true;}}
  public void Terminate() {lock(gate){RequireOpen();sealedLaunch=true;Check(TerminateJobObject(job,0xEC),"HeldJobTerminate");}}
  public void ParentLost() {EmergencyClose();}
  public void WriteInput(byte[] bytes) {IntPtr pipe;lock(gate){RequireOpen();if(IsZero(inputWrite)||bytes==null||bytes.Length>4096)throw new InvalidOperationException("INPUT_FRAME");pipe=inputWrite;pendingWrites++;}try{uint sent;Check(WriteFile(pipe,bytes,(uint)bytes.Length,out sent,IntPtr.Zero),"ChildInputWrite");if(sent!=bytes.Length)throw new IOException("PARTIAL_CHILD_INPUT");}finally{lock(gate){pendingWrites--;}}}
  public void StartReaders(Action<byte[],bool> onBytes) {lock(gate){RequireOpen();if(readersStarted||onBytes==null||IsZero(outputRead)||IsZero(errorRead))throw new InvalidOperationException("READER_STATE");readersStarted=true;pendingReaders=2;StartReader(outputRead,false,onBytes);StartReader(errorRead,true,onBytes);}}
  void StartReader(IntPtr pipe,bool error,Action<byte[],bool> onBytes) {var worker=new Thread(delegate(){try{using(var stream=new FileStream(new SafeFileHandle(pipe,false),FileAccess.Read,4096,false)){byte[] buffer=new byte[4096];int count;while((count=stream.Read(buffer,0,buffer.Length))>0){var chunk=new byte[count];Buffer.BlockCopy(buffer,0,chunk,0,count);onBytes(chunk,error);}}}catch(Exception e){lock(gate){readerFailure=e;}EmergencyClose();}finally{lock(gate){pendingReaders--;}}});worker.IsBackground=true;try{worker.Start();}catch{pendingReaders--;throw;}}
  public IDictionary<string,object> Snapshot() {lock(gate){RequireOpen();
   IntPtr buffer=Marshal.AllocHGlobal(8+IntPtr.Size*33);try {uint returned;Check(QueryInformationJobObject(job,3,buffer,(uint)(8+IntPtr.Size*33),out returned),"KernelJobProcessList");uint assigned=(uint)Marshal.ReadInt32(buffer,0),listed=(uint)Marshal.ReadInt32(buffer,4);if(assigned!=listed||listed>32)throw new InvalidOperationException("TRUNCATED_JOB_MEMBERSHIP");
    bool rootExited=IsZero(process)||WaitForSingleObject(process,0)==0;
    return new Dictionary<string,object>{{"verified",(IsZero(process)||identityVerified)&&nativeFault==null},{"kernelMembership",true},{"activeProcesses",(long)listed},{"rootExited",rootExited},{"pendingLaunches",creationPending?1:0},{"pendingCommands",0},{"root",Root()}};
   } finally {Marshal.FreeHGlobal(buffer);}
  }}
  public void CloseChannels() {lock(gate){var p=Snapshot();if((!IsZero(process)&&!readersStarted)||pendingReaders!=0||pendingWrites!=0||readerFailure!=null||!((bool)p["rootExited"])||(long)p["activeProcesses"]!=0||creationPending)throw new InvalidOperationException("CHANNELS_NOT_JOINED");Drop(ref inputWrite);Drop(ref outputRead);Drop(ref errorRead);channelsClosed=true;}}
  public void Release(double cleanupCutoffMs) {
   Timer timer;lock(gate){var p=Snapshot();if(!((bool)p["verified"])||!Finite(cleanupCutoffMs)||cleanupCutoffMs>absoluteMs||Now>=cleanupCutoffMs||!sealedLaunch||!channelsClosed||creationPending||pendingReaders!=0||pendingWrites!=0||(long)p["activeProcesses"]!=0||!((bool)p["rootExited"]))throw new InvalidOperationException("RELEASE_NOT_EMPTY");releasing=true;timer=deadlineTimer;}
   // Never wait for a callback while holding the lock acquired by Tick().
   if(timer!=null){using(var joined=new ManualResetEvent(false)){int remaining=(int)Math.Max(0,Math.Min(1000,Math.Floor(cleanupCutoffMs-Now)));if(!timer.Dispose(joined)||!joined.WaitOne(remaining))throw new InvalidOperationException("TIMER_JOIN_FAILED");}}
   lock(gate){if(Now>=cleanupCutoffMs)throw new InvalidOperationException("RELEASE_CUTOFF");deadlineTimer=null;Drop(ref thread);Drop(ref process);Drop(ref job);if(nodeLock!=null){nodeLock.Dispose();nodeLock=null;}if(entryLock!=null){entryLock.Dispose();entryLock=null;}released=true;}
  }
  public void Abort() { ParentLost(); /* Abort does not report disposal: join acquisition/readers and use Release. */ }
  static void VerifyHeldImage(IntPtr child,FileStream pinned,string expectedSha) {
   var image=new StringBuilder(32768);uint length=32768;Check(QueryFullProcessImageName(child,0,image,ref length),"HeldImagePath");
   using(var actual=Pin(image.ToString(),expectedSha)){FileIdentity a,b;Check(GetFileInformationByHandle(pinned.SafeFileHandle.DangerousGetHandle(),out a),"PinnedFileIdentity");Check(GetFileInformationByHandle(actual.SafeFileHandle.DangerousGetHandle(),out b),"ActualImageIdentity");if(a.Volume!=b.Volume||a.IndexHigh!=b.IndexHigh||a.IndexLow!=b.IndexLow)throw new InvalidOperationException("ACTUAL_IMAGE_PROFILE_MISMATCH");}
  }
  [StructLayout(LayoutKind.Sequential)] struct FileIdentity {public uint Attributes,CreationLow,CreationHigh,AccessLow,AccessHigh,WriteLow,WriteHigh,Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;}
  [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]static extern bool QueryFullProcessImageName(IntPtr process,uint flags,StringBuilder image,ref uint size);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetFileInformationByHandle(IntPtr file,out FileIdentity info);
  [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes {public int Length;public IntPtr Descriptor;public int Inherit;}
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {public long ProcessTime,JobTime;public uint LimitFlags;public UIntPtr MinWorking,MaxWorking;public uint ActiveProcessLimit;public UIntPtr Affinity;public uint PriorityClass,SchedulingClass;}
  [StructLayout(LayoutKind.Sequential)] struct IoCounters {public ulong ReadOperations,WriteOperations,OtherOperations,ReadBytes,WriteBytes,OtherBytes;}
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {public BasicLimits Basic;public IoCounters Io;public UIntPtr ProcessMemoryLimit,JobMemoryLimit,PeakProcessMemory,PeakJobMemory;}
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct StartupInfo {public int Size;public string Reserved,Desktop,Title;public uint X,Y,XSize,YSize,XCount,YCount,Fill,Flags;public short Show,Reserved2;public IntPtr ReservedBytes,Input,Output,Error;}
  [StructLayout(LayoutKind.Sequential)] struct StartupInfoEx {public StartupInfo Startup;public IntPtr Attributes;}
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr Process,Thread;public uint Pid,Tid;}
  [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]static extern IntPtr CreateJobObject(IntPtr attributes,string name);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool SetInformationJobObject(IntPtr job,int cls,ref ExtendedLimits info,uint size);
  [DllImport("kernel32.dll",EntryPoint="QueryInformationJobObject",SetLastError=true)]static extern bool QueryExtended(IntPtr job,int cls,out ExtendedLimits info,uint size,out uint returned);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool QueryInformationJobObject(IntPtr job,int cls,IntPtr buffer,uint size,out uint returned);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool TerminateJobObject(IntPtr job,uint code);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SecurityAttributes attributes,uint size);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,uint flags,ref IntPtr bytes);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll")]static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",EntryPoint="CreateProcessW",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateProcess(string application,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr environment,string directory,ref StartupInfoEx startup,out ProcessInfo process);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetProcessTimes(IntPtr process,out long creation,out long exit,out long kernel,out long user);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool member);
  [DllImport("kernel32.dll",SetLastError=true)]static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll",SetLastError=true)]static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool TerminateProcess(IntPtr handle,uint code);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool WriteFile(IntPtr handle,byte[] bytes,uint count,out uint written,IntPtr overlapped);
 }
}
