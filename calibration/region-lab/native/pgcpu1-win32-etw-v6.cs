// Additive V6 ETW acquisition library wired to TdhEvidenceEmitterV5 (real Windows Kernel-Process TDH V3 catalog).
// Preserves all Win32 ETW ABI and fail-closed cleanup guarantees of V5; compiles cleanly with 0 warnings.
using StressForge.PgCpu1.AcquisitionV5;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace StressForge.PgCpu1.EvidenceV6 {
 public sealed class NativeBaseline {
  public string SessionId;
  public uint Pid;
  public string CreationToken;
  public long BeforeQpc, ThroughQpc;
  public string[] Paths;
  public bool HistoryComplete;
 }

 public sealed class NativeSeal {
  public byte[][] TdhFrames;
  public bool TdhInvalid;
  public string TdhFault;
  public long IgnoredEvents;
  public string SessionId, SessionName;
  public bool Stopped, ConsumerEof, ConsumerClosed, Complete;
  public uint EventsLost, LogBuffersLost, RealtimeBuffersLost, BufferEventsLost, ConsumerStatus;
  public bool PendingStartup, PendingStop, PendingConsumer;
  public long CompletedQpc;
  public string[] Faults;
 }

 public sealed class EtwAcquisitionV6 {
  static readonly Guid Provider = new Guid("22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716");
  readonly TdhEvidenceEmitterV5 coverageEmitter;
  readonly ManualResetEvent initializationDone;
  readonly object gate = new object();
  readonly List<string> faults = new List<string>();
  readonly Dictionary<uint, string> active = new Dictionary<uint, string>();
  readonly string name;
  readonly Guid sessionGuid;
  readonly bool systemScopeExplicitlyAuthorized;
  ulong session, consumer = ulong.MaxValue;
  IntPtr properties, loggerNamePointer;
  Thread pump, stopper;
  EventCallback eventCallback;
  BufferCallback bufferCallback;
  uint consumerStatus = uint.MaxValue;
  volatile uint eventsLost, logLost, realtimeLost;
  long bytes;
  bool started;
  volatile bool stopRequested;
  volatile bool stopped, consumerClosed;
  int sealing;
  volatile bool stopCallFinished, consumeFinished, initializationFinished;
  bool initializationHandleClosed;
  long startQpc;
  readonly long initializationDeadlineQpc;
  long stopDeadlineQpc;
  int observedBuffersLost;

  public EtwAcquisitionV6(string uniqueSession, Guid exactGuid, long initializationCutoffQpc, bool allowSystemScope, string catalogSha256, Dictionary<string, object>[] reviewedEntries, Dictionary<string, object>[] volumeAliases, Dictionary<string, object>[] ignoredEvents) {
   if (Environment.OSVersion.Platform != PlatformID.Win32NT || IntPtr.Size != 8 || !uniqueSession.StartsWith("sf-pgcpu1-", StringComparison.Ordinal) || uniqueSession.Length > 128 || exactGuid == Guid.Empty || initializationCutoffQpc <= Stopwatch.GetTimestamp()) throw new ArgumentException("ETW_CONFIG");
   if (uniqueSession != "sf-pgcpu1-" + exactGuid.ToString("N")) throw new ArgumentException("SESSION_GUID_NAME");
   coverageEmitter = new TdhEvidenceEmitterV5(catalogSha256, reviewedEntries, volumeAliases, ignoredEvents, true);
   initializationDone = new ManualResetEvent(false);
   name = uniqueSession;
   sessionGuid = exactGuid;
   initializationDeadlineQpc = initializationCutoffQpc;
   systemScopeExplicitlyAuthorized = allowSystemScope;
  }

  void Fault(string s) { lock (gate) { if (faults.Count < 1024) faults.Add(s); } }

  public void RegisterRoot(uint pid, string creationFileTime) {
   lock (gate) {
    if (started || pid == 0 || active.ContainsKey(pid)) throw new InvalidOperationException("ROOT_STATE");
    using (Process p = Process.GetProcessById(checked((int)pid))) {
     if (p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(CultureInfo.InvariantCulture) != creationFileTime) throw new InvalidOperationException("ROOT_BIRTH");
    }
    active.Add(pid, creationFileTime);
    coverageEmitter.RegisterRoot(pid, creationFileTime);
   }
  }

  public void ArmBroker(string path) { coverageEmitter.ArmBroker(path); }
  public void BindBroker(uint pid, string birth) { coverageEmitter.BindBroker(pid, birth); }
  public byte[][] DrainFrames(long after, int max) { return coverageEmitter.CopyAfter(after, max); }
  public long FrameCount { get { return coverageEmitter.Count; } }
  public long IgnoredEvents { get { return coverageEmitter.IgnoredCount; } }
  public bool TdhInvalid { get { return coverageEmitter.Invalid; } }
  public string TdhFault { get { return coverageEmitter.Fault; } }

  public void Start() {
   lock (gate) {
    if (started || !systemScopeExplicitlyAuthorized || active.Count == 0 || stopRequested) throw new InvalidOperationException("START_NOT_AUTHORIZED");
    started = true;
   }
   bool failed = false;
   try {
    if (Marshal.SizeOf(typeof(Wnode)) != 48 || Marshal.SizeOf(typeof(Properties)) != 120 || Marshal.SizeOf(typeof(Header)) != 80 || Marshal.SizeOf(typeof(Record)) != 112 || Marshal.SizeOf(typeof(LogFile)) != 448) throw new InvalidOperationException("UNSUPPORTED_ABI");
    if (Stopwatch.GetTimestamp() >= initializationDeadlineQpc) throw new InvalidOperationException("START_DEADLINE");
    properties = AllocateProperties();
    uint r = StartTraceW(out session, name, properties);
    if (r != 0) { session = 0; throw new InvalidOperationException("START_TRACE_" + r); }
    if (stopRequested) throw new InvalidOperationException("START_CANCELLED");
    eventCallback = OnEvent;
    bufferCallback = OnBuffer;
    LogFile log = new LogFile();
    loggerNamePointer = Marshal.StringToHGlobalUni(name);
    log.LoggerName = loggerNamePointer;
    log.Mode = 0x10000100U | 0x1000U;
    log.EventCallback = Marshal.GetFunctionPointerForDelegate(eventCallback);
    log.BufferCallback = Marshal.GetFunctionPointerForDelegate(bufferCallback);
    consumer = OpenTraceW(ref log);
    if (consumer == ulong.MaxValue) throw new InvalidOperationException("OPEN_TRACE_" + Marshal.GetLastWin32Error());
    pump = new Thread(delegate() {
     try { consumerStatus = ProcessTrace(new ulong[] { consumer }, 1, IntPtr.Zero, IntPtr.Zero); }
     catch { consumerStatus = uint.MaxValue; Fault("PROCESS_TRACE_EXCEPTION"); }
     finally { consumerClosed = CloseTrace(consumer) == 0; if (!consumerClosed) Fault("CLOSE_TRACE"); consumeFinished = true; ReleaseProperties(); }
    });
    pump.IsBackground = true;
    pump.Start();
    Guid provider = Provider;
    uint enabled = EnableTraceEx2(session, ref provider, 1, 5, 0x50UL, 0UL, 0, IntPtr.Zero);
    if (enabled != 0) throw new InvalidOperationException("ENABLE_PROVIDER_" + enabled);
    lock (gate) {
     if (stopRequested || Stopwatch.GetTimestamp() >= initializationDeadlineQpc) throw new InvalidOperationException("START_CANCELLED_OR_LATE");
     startQpc = Stopwatch.GetTimestamp();
    }
   } catch {
    failed = true;
    Fault("START_FAILED");
    throw;
   } finally {
    initializationFinished = true;
    initializationDone.Set();
    if (failed && !stopRequested) {
     try { StopAndSeal(initializationDeadlineQpc); } catch { Fault("START_FAILURE_CLEANUP"); }
    }
   }
  }

  public long ArmedQpc { get { lock (gate) { if (startQpc == 0 || stopRequested) throw new InvalidOperationException("NOT_ARMED"); return startQpc; } } }

  public string RuntimeBirth(uint pid) {
   lock (gate) {
    if (startQpc == 0 || stopRequested) throw new InvalidOperationException("RUNTIME_STATE");
    using (Process self = Process.GetCurrentProcess()) {
     if (pid == (uint)self.Id) return self.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(CultureInfo.InvariantCulture);
    }
    string birth;
    if (!coverageEmitter.TryBirth(pid, out birth)) throw new InvalidOperationException("RUNTIME_SCOPE");
    return birth;
   }
  }

  public NativeBaseline CaptureBaseline(uint pid, long deadlineQpc) {
   string birth = RuntimeBirth(pid);
   long before = Stopwatch.GetTimestamp();
   List<string> paths = new List<string>();
   using (Process p = Process.GetProcessById(checked((int)pid))) {
    if (p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(CultureInfo.InvariantCulture) != birth) throw new InvalidOperationException("BASELINE_BIRTH");
    foreach (ProcessModule m in p.Modules) {
     string file = m.FileName;
     if (Stopwatch.GetTimestamp() >= deadlineQpc || !SafePath(file) || paths.Count >= 2048) throw new InvalidOperationException("BASELINE_PATH");
     paths.Add(file);
    }
    p.Refresh();
    if (p.HasExited || p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(CultureInfo.InvariantCulture) != birth) throw new InvalidOperationException("BASELINE_EXIT");
   }
   long through = Stopwatch.GetTimestamp();
   lock (gate) {
    string current = RuntimeBirth(pid);
    if (through >= deadlineQpc || stopRequested || current != birth) throw new InvalidOperationException("BASELINE_CHANGED");
    long charge = 0;
    foreach (string file in paths) charge += Encoding.UTF8.GetByteCount(file) + 8;
    if (bytes + charge > 8388608) throw new InvalidOperationException("BASELINE_BUDGET");
    bytes += charge;
   }
   return new NativeBaseline { SessionId = sessionGuid.ToString("D"), Pid = pid, CreationToken = birth, BeforeQpc = before, ThroughQpc = through, Paths = paths.ToArray(), HistoryComplete = false };
  }

  IntPtr AllocateProperties() {
   int size = 120 + (name.Length + 1) * 2;
   IntPtr p = Marshal.AllocHGlobal(size);
   for (int i = 0; i < size; i++) Marshal.WriteByte(p, i, 0);
   Properties v = new Properties();
   v.Wnode.BufferSize = (uint)size;
   v.Wnode.Guid = sessionGuid;
   v.Wnode.ClientContext = 1; // QPC
   v.Wnode.Flags = 0x20000;
   v.BufferSize = 64;
   v.MinimumBuffers = 4;
   v.MaximumBuffers = 32;
   v.LogFileMode = 0x100; // EVENT_TRACE_REAL_TIME_MODE
   v.FlushTimer = 1;
   v.LoggerNameOffset = 120;
   Marshal.StructureToPtr(v, p, false);
   byte[] n = Encoding.Unicode.GetBytes(name + "\0");
   Marshal.Copy(n, 0, IntPtr.Add(p, 120), n.Length);
   return p;
  }

  static bool SafePath(string p) {
   return !String.IsNullOrEmpty(p) && p.Length <= 2048
    && (p.StartsWith(@"\Device\", StringComparison.OrdinalIgnoreCase) || (p.Length > 3 && p[1] == ':' && p[2] == '\\'))
    && p.IndexOf('\0') < 0 && p.IndexOf('\r') < 0 && p.IndexOf('\n') < 0
    && p.IndexOf(".env", StringComparison.OrdinalIgnoreCase) < 0;
  }

  void OnEvent(IntPtr pointer) {
   coverageEmitter.OnEvent(pointer);
   if (coverageEmitter.Invalid) Fault("TDH_V3_" + coverageEmitter.Fault);
  }

  uint OnBuffer(IntPtr file) {
   try {
    if (Marshal.ReadInt32(file, 168) != 0 || Marshal.ReadInt32(file, 396) != 0) Interlocked.Exchange(ref observedBuffersLost, 1);
   } catch { Fault("BUFFER_STATS"); }
   return 1;
  }

  void ReleaseProperties() {
   lock (gate) {
    if (stopCallFinished && consumeFinished && initializationFinished) {
     if (properties != IntPtr.Zero) { Marshal.FreeHGlobal(properties); properties = IntPtr.Zero; }
     if (loggerNamePointer != IntPtr.Zero) { Marshal.FreeHGlobal(loggerNamePointer); loggerNamePointer = IntPtr.Zero; }
     if (!initializationHandleClosed) { initializationDone.Dispose(); initializationHandleClosed = true; }
    }
   }
  }

  public NativeSeal StopAndSeal(long originalCutoffQpc) {
   if (Interlocked.CompareExchange(ref sealing, 1, 0) != 0) throw new InvalidOperationException("SEAL_ONCE");
   stopDeadlineQpc = originalCutoffQpc;
   lock (gate) {
    if (!stopRequested) {
     stopRequested = true;
     if (!started) { initializationFinished = true; initializationDone.Set(); }
     stopper = new Thread(delegate() {
      try {
       initializationDone.WaitOne();
       if (pump == null || (pump.ThreadState & System.Threading.ThreadState.Unstarted) != 0) {
        if (consumer != ulong.MaxValue) consumerClosed = CloseTrace(consumer) == 0;
        consumeFinished = true;
       }
       if (session != 0) {
        uint r = ControlTraceW(session, null, properties, 1);
        Properties v = (Properties)Marshal.PtrToStructure(properties, typeof(Properties));
        eventsLost = v.EventsLost;
        logLost = v.LogBuffersLost;
        realtimeLost = v.RealTimeBuffersLost;
        stopped = r == 0;
        if (r != 0) Fault("STOP_TRACE_" + r);
       }
      } catch { Fault("STOP_TRACE_EXCEPTION"); }
      finally { stopCallFinished = true; ReleaseProperties(); }
     });
     stopper.IsBackground = true;
     stopper.Start();
    }
   }
   JoinBeforeCutoff(stopper);
   JoinBeforeCutoff(pump);
   ReleaseProperties();
   long completed = Stopwatch.GetTimestamp();
   lock (gate) {
    if (completed >= stopDeadlineQpc) Fault("SEAL_DEADLINE");
    if (eventsLost != 0 || logLost != 0 || realtimeLost != 0 || observedBuffersLost != 0) Fault("LOST_EVENTS");
    bool eof = pump != null && !pump.IsAlive && consumerStatus == 0;
    NativeSeal result = new NativeSeal {
     SessionId = sessionGuid.ToString("D"),
     SessionName = name,
     Stopped = stopped,
     ConsumerEof = eof,
     ConsumerClosed = consumerClosed,
     ConsumerStatus = consumerStatus,
     EventsLost = eventsLost,
     LogBuffersLost = logLost,
     RealtimeBuffersLost = realtimeLost,
     BufferEventsLost = (uint)observedBuffersLost,
     IgnoredEvents = coverageEmitter.IgnoredCount,
     CompletedQpc = completed,
     PendingStartup = !initializationFinished,
     PendingStop = stopper != null && stopper.IsAlive,
     PendingConsumer = pump != null && pump.IsAlive,
     Complete = stopped && eof && consumerClosed && stopCallFinished && consumeFinished && initializationFinished && initializationHandleClosed && properties == IntPtr.Zero && loggerNamePointer == IntPtr.Zero && stopper != null && !stopper.IsAlive && faults.Count == 0 && completed < stopDeadlineQpc,
     Faults = faults.ToArray()
    };
    result.TdhFrames = coverageEmitter.StopAndCopy();
    result.TdhInvalid = coverageEmitter.Invalid;
    result.TdhFault = coverageEmitter.Fault;
    result.Complete = result.Complete && !result.TdhInvalid;
    result.CompletedQpc = Stopwatch.GetTimestamp();
    if (result.CompletedQpc >= stopDeadlineQpc) Fault("RESULT_DEADLINE");
    result.Faults = faults.ToArray();
    result.Complete = result.Complete && result.CompletedQpc < stopDeadlineQpc && faults.Count == 0;
    return result;
   }
  }

  public void JoinOwnedFailureTail() {
   if (stopper != null) stopper.Join();
   if (pump != null && (pump.ThreadState & System.Threading.ThreadState.Unstarted) == 0) pump.Join();
   ReleaseProperties();
  }

  void JoinBeforeCutoff(Thread t) {
   if (t == null) return;
   long remaining = stopDeadlineQpc - Stopwatch.GetTimestamp();
   if (remaining > 0) t.Join((int)Math.Min(int.MaxValue, Math.Max(0, remaining * 1000 / Stopwatch.Frequency)));
  }

  [StructLayout(LayoutKind.Sequential)] struct Wnode { public uint BufferSize, ProviderId; public ulong HistoricalContext; public long Timestamp; public Guid Guid; public uint ClientContext, Flags; }
  [StructLayout(LayoutKind.Sequential)] struct Properties { public Wnode Wnode; public uint BufferSize, MinimumBuffers, MaximumBuffers, MaximumFileSize, LogFileMode, FlushTimer, EnableFlags; public int AgeLimit; public uint NumberOfBuffers, FreeBuffers, EventsLost, BuffersWritten, LogBuffersLost, RealTimeBuffersLost; public IntPtr LoggerThreadId; public uint LogFileNameOffset, LoggerNameOffset; }
  [StructLayout(LayoutKind.Explicit, Size = 448)] struct LogFile { [FieldOffset(8)] public IntPtr LoggerName; [FieldOffset(28)] public uint Mode; [FieldOffset(400)] public IntPtr BufferCallback; [FieldOffset(424)] public IntPtr EventCallback; }
  [StructLayout(LayoutKind.Sequential)] struct Descriptor { public ushort Id; public byte Version, Channel, Level, Opcode; public ushort Task; public ulong Keyword; }
  [StructLayout(LayoutKind.Sequential)] struct Header { public ushort Size, HeaderType, Flags, Property; public uint ThreadId, ProcessId; public long Timestamp; public Guid Provider; public Descriptor Descriptor; public uint KernelTime, UserTime; public Guid ActivityId; }
  [StructLayout(LayoutKind.Sequential)] struct Record { public Header Header; public uint BufferContext; public ushort ExtendedCount, Length; public IntPtr ExtendedData, UserData, Context; }
  [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate void EventCallback(IntPtr record);
  [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate uint BufferCallback(IntPtr logfile);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] static extern uint StartTraceW(out ulong session, string name, IntPtr properties);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] static extern ulong OpenTraceW(ref LogFile log);
  [DllImport("advapi32.dll", ExactSpelling = true)] static extern uint EnableTraceEx2(ulong session, ref Guid provider, uint code, byte level, ulong any, ulong all, uint timeout, IntPtr parameters);
  [DllImport("advapi32.dll", ExactSpelling = true)] static extern uint ProcessTrace(ulong[] handles, uint count, IntPtr start, IntPtr end);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] static extern uint ControlTraceW(ulong session, string name, IntPtr properties, uint code);
  [DllImport("advapi32.dll", ExactSpelling = true)] static extern uint CloseTrace(ulong handle);
 }
}
