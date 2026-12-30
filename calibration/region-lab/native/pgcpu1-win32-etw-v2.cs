using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Source-only ETW acquisition library. No Main, static initialization, privilege
// changes, file trace or auto-start. A separately pinned/authorized host is needed.
namespace StressForge.PgCpu1 {
 public sealed class NativeRecord {
  public long Sequence, Qpc; public uint Pid, OsThreadId; public string Kind, CreationToken, ImagePath, IntentKey;
 }
 public sealed class NativeBaseline {public string SessionId;public uint Pid;public string CreationToken;public long BeforeQpc,ThroughQpc;public string[] Paths;public bool HistoryComplete;}
 public sealed class NativeSeal {
  public string SessionId, SessionName;public bool Stopped, ConsumerEof, ConsumerClosed, Complete; public uint EventsLost, LogBuffersLost, RealtimeBuffersLost, BufferEventsLost, ConsumerStatus;
  public bool PendingStartup, PendingStop, PendingConsumer; public long CompletedQpc; public string[] Faults; public NativeRecord[] Records;
 }
 public sealed class EtwAcquisitionV2 {
  static readonly Guid Provider = new Guid("22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716");
  readonly ManualResetEvent initializationDone; readonly object gate = new object(); readonly List<NativeRecord> records = new List<NativeRecord>();
  readonly List<string> faults = new List<string>(); readonly Dictionary<uint,string> active = new Dictionary<uint,string>();
  readonly Dictionary<uint,string> history = new Dictionary<uint,string>(); readonly List<Intent> intents = new List<Intent>();
  readonly string name; readonly Guid sessionGuid; readonly bool systemScopeExplicitlyAuthorized;
  ulong session, consumer = ulong.MaxValue; IntPtr properties, loggerNamePointer; Thread pump, stopper;
  EventCallback eventCallback; BufferCallback bufferCallback; uint consumerStatus = uint.MaxValue;
  volatile uint eventsLost, logLost, realtimeLost; long bytes, sequence; bool started; volatile bool stopRequested; volatile bool stopped, consumerClosed; int sealing; volatile bool stopCallFinished, consumeFinished, initializationFinished; bool initializationHandleClosed;
  long startQpc; readonly long initializationDeadlineQpc; long stopDeadlineQpc; int observedBuffersLost;
  sealed class Intent { internal uint Parent; internal string Path, Key; }
  public EtwAcquisitionV2(string uniqueSession, Guid exactGuid, long initializationCutoffQpc, bool allowSystemScope) {
   if (Environment.OSVersion.Platform != PlatformID.Win32NT || IntPtr.Size != 8 || !uniqueSession.StartsWith("sf-pgcpu1-", StringComparison.Ordinal) || uniqueSession.Length > 128 || exactGuid == Guid.Empty || initializationCutoffQpc <= Stopwatch.GetTimestamp()) throw new ArgumentException("ETW_CONFIG");
   if(uniqueSession!="sf-pgcpu1-"+exactGuid.ToString("N"))throw new ArgumentException("SESSION_GUID_NAME");
   initializationDone=new ManualResetEvent(false);name=uniqueSession;sessionGuid=exactGuid;initializationDeadlineQpc=initializationCutoffQpc;systemScopeExplicitlyAuthorized=allowSystemScope;
  }
  void Fault(string s) { lock(gate) { if(faults.Count<1024)faults.Add(s); } }
  public void RegisterRoot(uint pid, string creationFileTime) {
   lock(gate) { if(started || pid==0 || active.ContainsKey(pid))throw new InvalidOperationException("ROOT_STATE");
    using(Process p=Process.GetProcessById(checked((int)pid))) { if(p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(System.Globalization.CultureInfo.InvariantCulture)!=creationFileTime)throw new InvalidOperationException("ROOT_BIRTH"); }
    active.Add(pid,creationFileTime);history.Add(pid,creationFileTime);
   }
  }
  public void RegisterIntent(uint ownedParentPid, string exactNativeImagePath, string key) {
   lock(gate) { if(stopRequested || !active.ContainsKey(ownedParentPid) || !SafePath(exactNativeImagePath) || String.IsNullOrEmpty(key) || key.Length>128 || intents.Count>=1024 || intents.Exists(x=>x.Key==key))throw new InvalidOperationException("INTENT");
    intents.Add(new Intent {Parent=ownedParentPid,Path=exactNativeImagePath,Key=key}); }
  }
  public void Start() {
   lock(gate) { if(started || !systemScopeExplicitlyAuthorized || active.Count==0 || stopRequested)throw new InvalidOperationException("START_NOT_AUTHORIZED");started=true; }
   bool failed=false;
   try {
   if(Marshal.SizeOf(typeof(Wnode))!=48 || Marshal.SizeOf(typeof(Properties))!=120 || Marshal.SizeOf(typeof(Header))!=80 || Marshal.SizeOf(typeof(Record))!=112 || Marshal.SizeOf(typeof(LogFile))!=448)throw new InvalidOperationException("UNSUPPORTED_ABI");
    if(Stopwatch.GetTimestamp()>=initializationDeadlineQpc)throw new InvalidOperationException("START_DEADLINE");
    properties=AllocateProperties();uint r=StartTraceW(out session,name,properties);if(r!=0) { session=0;throw new InvalidOperationException("START_TRACE_"+r); }
    if(stopRequested)throw new InvalidOperationException("START_CANCELLED");
    eventCallback=OnEvent;bufferCallback=OnBuffer;
    LogFile log=new LogFile(); loggerNamePointer=Marshal.StringToHGlobalUni(name);log.LoggerName=loggerNamePointer;log.Mode=0x10000100U|0x1000U;
    log.EventCallback=Marshal.GetFunctionPointerForDelegate(eventCallback);log.BufferCallback=Marshal.GetFunctionPointerForDelegate(bufferCallback);
    consumer=OpenTraceW(ref log);
    if(consumer==ulong.MaxValue)throw new InvalidOperationException("OPEN_TRACE_"+Marshal.GetLastWin32Error());
    pump=new Thread(delegate(){try{consumerStatus=ProcessTrace(new ulong[]{consumer},1,IntPtr.Zero,IntPtr.Zero);}catch{consumerStatus=uint.MaxValue;Fault("PROCESS_TRACE_EXCEPTION");}finally{consumerClosed=CloseTrace(consumer)==0;if(!consumerClosed)Fault("CLOSE_TRACE");consumeFinished=true;ReleaseProperties();}});pump.IsBackground=true;pump.Start();
    Guid provider=Provider;uint enabled=EnableTraceEx2(session,ref provider,1,5,0x50UL,0UL,0,IntPtr.Zero);
    if(enabled!=0)throw new InvalidOperationException("ENABLE_PROVIDER_"+enabled);
    lock(gate){if(stopRequested || Stopwatch.GetTimestamp()>=initializationDeadlineQpc)throw new InvalidOperationException("START_CANCELLED_OR_LATE");startQpc=Stopwatch.GetTimestamp();}
   } catch { failed=true;Fault("START_FAILED");throw; }
   finally {initializationFinished=true;initializationDone.Set();if(failed&&!stopRequested){try{StopAndSeal(initializationDeadlineQpc);}catch{Fault("START_FAILURE_CLEANUP");}}}
  }
  public long ArmedQpc { get { lock(gate) { if(startQpc==0 || stopRequested)throw new InvalidOperationException("NOT_ARMED");return startQpc; } } }
  public NativeBaseline CaptureBaseline(uint pid) {
   string birth;lock(gate){if(startQpc==0 || stopRequested || !active.TryGetValue(pid,out birth))throw new InvalidOperationException("BASELINE_STATE");}
   long before=Stopwatch.GetTimestamp();List<string> paths=new List<string>();
   using(Process p=Process.GetProcessById(checked((int)pid))) {
    if(p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(System.Globalization.CultureInfo.InvariantCulture)!=birth)throw new InvalidOperationException("BASELINE_BIRTH");
    foreach(ProcessModule m in p.Modules){string file=m.FileName;if(!SafePath(file)||paths.Count>=2048)throw new InvalidOperationException("BASELINE_PATH");paths.Add(file);}
    p.Refresh();if(p.HasExited || p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(System.Globalization.CultureInfo.InvariantCulture)!=birth)throw new InvalidOperationException("BASELINE_EXIT");
   }
   long through=Stopwatch.GetTimestamp();lock(gate){string current;if(stopRequested||!active.TryGetValue(pid,out current)||current!=birth)throw new InvalidOperationException("BASELINE_CHANGED");long charge=0;foreach(string file in paths)charge+=Encoding.UTF8.GetByteCount(file)+8;if(bytes+charge>8388608)throw new InvalidOperationException("BASELINE_BUDGET");bytes+=charge;}
   return new NativeBaseline {SessionId=sessionGuid.ToString("D"),Pid=pid,CreationToken=birth,BeforeQpc=before,ThroughQpc=through,Paths=paths.ToArray(),HistoryComplete=false};
  }
  IntPtr AllocateProperties() {
   int size=120+(name.Length+1)*2;IntPtr p=Marshal.AllocHGlobal(size);for(int i=0;i<size;i++)Marshal.WriteByte(p,i,0);
   Properties v=new Properties();v.Wnode.BufferSize=(uint)size;v.Wnode.Guid=sessionGuid;v.Wnode.ClientContext=1;v.Wnode.Flags=0x20000;
   v.BufferSize=64;v.MinimumBuffers=2;v.MaximumBuffers=16;v.LogFileMode=0x100;v.FlushTimer=1;v.LoggerNameOffset=120;
   Marshal.StructureToPtr(v,p,false);byte[] n=Encoding.Unicode.GetBytes(name+"\0");Marshal.Copy(n,0,IntPtr.Add(p,120),n.Length);return p;
  }
  static bool SafePath(string p) { return !String.IsNullOrEmpty(p) && p.Length<=2048 && (p.StartsWith(@"\Device\",StringComparison.OrdinalIgnoreCase) || (p.Length>3 && p[1]==':' && p[2]=='\\')) && p.IndexOf('\0')<0 && p.IndexOf('\r')<0 && p.IndexOf('\n')<0 && p.IndexOf(".env",StringComparison.OrdinalIgnoreCase)<0; }
  byte[] Property(IntPtr record, string name, uint max) {
   IntPtr n=Marshal.StringToHGlobalUni(name);try { PropertyDescriptor d=new PropertyDescriptor();d.Name=(ulong)n.ToInt64();d.ArrayIndex=uint.MaxValue;uint size;uint r=TdhGetPropertySize(record,0,IntPtr.Zero,1,ref d,out size);if(r!=0 || size==0 || size>max)throw new InvalidOperationException("TDH_SIZE_"+name+"_"+r);
    byte[] data=new byte[size];r=TdhGetProperty(record,0,IntPtr.Zero,1,ref d,size,data);if(r!=0)throw new InvalidOperationException("TDH_READ_"+name+"_"+r);return data;
   } finally { Marshal.FreeHGlobal(n); }
  }
  uint U32(IntPtr r,string n) {byte[] b=Property(r,n,4);if(b.Length!=4)throw new InvalidOperationException("U32");return BitConverter.ToUInt32(b,0);}
  string U64(IntPtr r,string n) {byte[] b=Property(r,n,8);if(b.Length!=8)throw new InvalidOperationException("U64");return BitConverter.ToUInt64(b,0).ToString(System.Globalization.CultureInfo.InvariantCulture);}
  string Unicode(IntPtr r,string n) {byte[] b=Property(r,n,4098);if(b.Length%2!=0 || b.Length<2 || b[b.Length-1]!=0 || b[b.Length-2]!=0)throw new InvalidOperationException("UNICODE");string s=new UnicodeEncoding(false,false,true).GetString(b,0,b.Length-2);if(!SafePath(s))throw new InvalidOperationException("IMAGE_PATH");return s;}
  void OnEvent(IntPtr pointer) {
   try {
    Record r=(Record)Marshal.PtrToStructure(pointer,typeof(Record));if(r.Header.Provider!=Provider)return;
    ushort id=r.Header.Descriptor.Id;byte version=r.Header.Descriptor.Version;
    // Only these manifest versions were inspected. Unknown provider event schemas
    // fail closed, even if the callback cannot determine ownership safely.
    if(!((id==1 && version<=4) || (id==2 && version<=2) || ((id==5 || id==6) && version==0))) {Fault("UNKNOWN_SCHEMA_"+id+"_"+version);return;}
    uint pid=U32(pointer,"ProcessID");string kind=id==1?"start":id==2?"exit":id==5?"module":"unload";
    lock(gate) {
     string birth, intentKey=null, image=null;
     if(id==1) {
      uint parent=U32(pointer,"ParentProcessID");if(!active.ContainsKey(parent))return;
      image=Unicode(pointer,"ImageName");List<Intent> matches=intents.FindAll(x=>x.Parent==parent && String.Equals(x.Path,image,StringComparison.OrdinalIgnoreCase));
      if(matches.Count!=1){Fault("OWNED_CHILD_WITHOUT_UNIQUE_INTENT");return;}
      birth=U64(pointer,"CreateTime");if(history.ContainsKey(pid)){Fault("PID_REUSE");return;}
      intentKey=matches[0].Key;intents.Remove(matches[0]);active.Add(pid,birth);history.Add(pid,birth);
     } else {
      if(!active.TryGetValue(pid,out birth))return;
      if(id==2 && U64(pointer,"CreateTime")!=birth){Fault("EXIT_BIRTH");return;}
      if(id==5 || id==6)image=Unicode(pointer,"ImageName");
     }
     long charge=128+(image==null?0:Encoding.UTF8.GetByteCount(image));if(records.Count>=8192 || bytes+charge>8388608){Fault("EVENT_BUDGET");return;}bytes+=charge;
     records.Add(new NativeRecord {Sequence=++sequence,Qpc=r.Header.Timestamp,Pid=pid,OsThreadId=r.Header.ThreadId,Kind=kind,CreationToken=birth,ImagePath=image,IntentKey=intentKey});
     if(id==2)active.Remove(pid);
    }
   } catch(Exception e) { Fault("DECODE_"+e.GetType().Name); }
  }
  uint OnBuffer(IntPtr file) {try{if(Marshal.ReadInt32(file,168)!=0 || Marshal.ReadInt32(file,396)!=0)Interlocked.Exchange(ref observedBuffersLost,1);}catch{Fault("BUFFER_STATS");}return 1;}
  void ReleaseProperties() { lock(gate) { if(stopCallFinished && consumeFinished && initializationFinished){if(properties!=IntPtr.Zero){Marshal.FreeHGlobal(properties);properties=IntPtr.Zero;}if(loggerNamePointer!=IntPtr.Zero){Marshal.FreeHGlobal(loggerNamePointer);loggerNamePointer=IntPtr.Zero;}if(!initializationHandleClosed){initializationDone.Dispose();initializationHandleClosed=true;}} } }
  public NativeSeal StopAndSeal(long originalCutoffQpc) {
   if(Interlocked.CompareExchange(ref sealing,1,0)!=0)throw new InvalidOperationException("SEAL_ONCE");
   stopDeadlineQpc=originalCutoffQpc;
   lock(gate) {
    if(!stopRequested) {
     stopRequested=true;
     if(!started){initializationFinished=true;initializationDone.Set();}
     stopper=new Thread(delegate(){
      try {
       // A late successful StartTrace still belongs to this same cleanup request.
       // Waiting past the cutoff can never make the returned seal complete.
       initializationDone.WaitOne();
       if(pump==null || (pump.ThreadState & System.Threading.ThreadState.Unstarted)!=0){if(consumer!=ulong.MaxValue)consumerClosed=CloseTrace(consumer)==0;consumeFinished=true;}
       if(session!=0){uint r=ControlTraceW(session,null,properties,1);Properties v=(Properties)Marshal.PtrToStructure(properties,typeof(Properties));eventsLost=v.EventsLost;logLost=v.LogBuffersLost;realtimeLost=v.RealTimeBuffersLost;stopped=r==0;if(r!=0)Fault("STOP_TRACE_"+r);}
      }catch{Fault("STOP_TRACE_EXCEPTION");}finally{stopCallFinished=true;ReleaseProperties();}
     });stopper.IsBackground=true;stopper.Start();
    }
   }
   JoinBeforeCutoff(stopper);JoinBeforeCutoff(pump);
   ReleaseProperties();
   long completed=Stopwatch.GetTimestamp();lock(gate) {
    if(completed>=stopDeadlineQpc)Fault("SEAL_DEADLINE");if(intents.Count!=0)Fault("UNCONSUMED_INTENT");if(eventsLost!=0 || logLost!=0 || realtimeLost!=0 || observedBuffersLost!=0)Fault("LOST_EVENTS");
    bool eof=pump!=null&&!pump.IsAlive&&consumerStatus==0;
    // Never close a pending consumer to manufacture successful EOF.
    NativeSeal result=new NativeSeal {SessionId=sessionGuid.ToString("D"),SessionName=name,Stopped=stopped,ConsumerEof=eof,ConsumerClosed=consumerClosed,ConsumerStatus=consumerStatus,EventsLost=eventsLost,LogBuffersLost=logLost,RealtimeBuffersLost=realtimeLost,BufferEventsLost=(uint)observedBuffersLost,CompletedQpc=completed,PendingStartup=!initializationFinished,PendingStop=stopper!=null&&stopper.IsAlive,PendingConsumer=pump!=null&&pump.IsAlive,Complete=stopped&&eof&&consumerClosed&&stopCallFinished&&consumeFinished&&initializationFinished&&initializationHandleClosed&&properties==IntPtr.Zero&&loggerNamePointer==IntPtr.Zero&&stopper!=null&&!stopper.IsAlive&&faults.Count==0&&completed<stopDeadlineQpc,Records=records.ConvertAll(x=>new NativeRecord {Sequence=x.Sequence,Qpc=x.Qpc,Pid=x.Pid,OsThreadId=x.OsThreadId,Kind=x.Kind,CreationToken=x.CreationToken,ImagePath=x.ImagePath,IntentKey=x.IntentKey}).ToArray(),Faults=faults.ToArray()};

    result.CompletedQpc=Stopwatch.GetTimestamp();if(result.CompletedQpc>=stopDeadlineQpc)Fault("RESULT_DEADLINE");result.Faults=faults.ToArray();result.Complete=result.Complete&&result.CompletedQpc<stopDeadlineQpc&&faults.Count==0;
    return result;
   }
  }
  // Failure tail is retained ownership, never a new acceptance budget or retry.
  public void JoinOwnedFailureTail() { if(stopper!=null)stopper.Join();if(pump!=null && (pump.ThreadState & System.Threading.ThreadState.Unstarted)==0)pump.Join();ReleaseProperties(); }
  void JoinBeforeCutoff(Thread t) { if(t==null)return;long remaining=stopDeadlineQpc-Stopwatch.GetTimestamp();if(remaining>0)t.Join((int)Math.Min(int.MaxValue,Math.Max(0,remaining*1000/Stopwatch.Frequency))); }
  [StructLayout(LayoutKind.Sequential)] struct Wnode { public uint BufferSize,ProviderId;public ulong HistoricalContext;public long Timestamp;public Guid Guid;public uint ClientContext,Flags; }
  [StructLayout(LayoutKind.Sequential)] struct Properties {public Wnode Wnode;public uint BufferSize,MinimumBuffers,MaximumBuffers,MaximumFileSize,LogFileMode,FlushTimer,EnableFlags;public int AgeLimit;public uint NumberOfBuffers,FreeBuffers,EventsLost,BuffersWritten,LogBuffersLost,RealTimeBuffersLost;public IntPtr LoggerThreadId;public uint LogFileNameOffset,LoggerNameOffset;}
  [StructLayout(LayoutKind.Explicit,Size=448)] struct LogFile {[FieldOffset(8)]public IntPtr LoggerName;[FieldOffset(28)]public uint Mode;[FieldOffset(400)]public IntPtr BufferCallback;[FieldOffset(424)]public IntPtr EventCallback;}
  [StructLayout(LayoutKind.Sequential)] struct Descriptor {public ushort Id;public byte Version,Channel,Level,Opcode;public ushort Task;public ulong Keyword;}
  [StructLayout(LayoutKind.Sequential)] struct Header {public ushort Size,HeaderType,Flags,Property;public uint ThreadId,ProcessId;public long Timestamp;public Guid Provider;public Descriptor Descriptor;public uint KernelTime,UserTime;public Guid ActivityId;}
  [StructLayout(LayoutKind.Sequential)] struct Record {public Header Header;public uint BufferContext;public ushort ExtendedCount,Length;public IntPtr ExtendedData,UserData,Context;}
  [StructLayout(LayoutKind.Sequential)] struct PropertyDescriptor {public ulong Name;public uint ArrayIndex,Reserved;}
  [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate void EventCallback(IntPtr record);
  [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate uint BufferCallback(IntPtr logfile);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)] static extern uint StartTraceW(out ulong session,string name,IntPtr properties);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)] static extern ulong OpenTraceW(ref LogFile log);
  [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint EnableTraceEx2(ulong session,ref Guid provider,uint code,byte level,ulong any,ulong all,uint timeout,IntPtr parameters);
  [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint ProcessTrace(ulong[] handles,uint count,IntPtr start,IntPtr end);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)] static extern uint ControlTraceW(ulong session,string name,IntPtr properties,uint code);
  [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint CloseTrace(ulong handle);
  [DllImport("tdh.dll",ExactSpelling=true)] static extern uint TdhGetPropertySize(IntPtr record,uint contextCount,IntPtr context,uint count,ref PropertyDescriptor descriptor,out uint size);
  [DllImport("tdh.dll",ExactSpelling=true)] static extern uint TdhGetProperty(IntPtr record,uint contextCount,IntPtr context,uint count,ref PropertyDescriptor descriptor,uint size,[Out]byte[] buffer);
 }
}
