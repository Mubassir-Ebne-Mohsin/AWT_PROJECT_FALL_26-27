// Additive V4 private typed observer RPC host.
// PQ-1: Uses Console.OpenStandardInput/Output() for /target:winexe redirected pipes.
// PQ-2: Inspects Windows 11 outer Job via QueryInformationJobObject(NULL, 9) and fails closed on any resource limit (0x030Fu).
// PQ-3: Wired to EtwAcquisitionV6 + TdhEvidenceEmitterV5 (pgcpu1-tdh-catalog-v3 with real Windows Kernel-Process schemas,
// volumeAliases, and allowlisted ignoredEvents).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using StressForge.PgCpu1.EvidenceV6;

namespace StressForge.PgCpu1.ObserverV4 {
 internal static class PrivateEtwHostV4 {
  static StreamReader PipeIn;
  static StreamWriter PipeOut;
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 131072, RecursionLimit = 32 };
  static Dictionary<string, object> Context;
  static string Nonce, OwnerBirth, PolicyHash;
  static int OwnerPid;
  static Guid Session;
  static IntPtr owner, job;
  static long serial, hardStop, operationStop, cleanupCutoff;
  static volatile bool finishing;
  static Thread watch;
  static EtwAcquisitionV6 source;
  static bool sealedOnce;

  static void Need(bool v, string c) { if (!v) throw new InvalidOperationException("PGCPU1_HOST_" + c); }
  static Dictionary<string, object> O(params object[] pairs) { var d = new Dictionary<string, object>(); for (int i = 0; i < pairs.Length; i += 2) d.Add((string)pairs[i], pairs[i + 1]); return d; }
  static Dictionary<string, object> D(object x) { Need(x is Dictionary<string, object>, "OBJECT"); return (Dictionary<string, object>)x; }
  static string S(Dictionary<string, object> d, string k) { object v; Need(d.TryGetValue(k, out v) && v is string && ((string)v).Length <= 4096, "STRING"); return (string)v; }
  static long L(Dictionary<string, object> d, string k) { long v; Need(Int64.TryParse(S(d, k), NumberStyles.None, CultureInfo.InvariantCulture, out v) && v >= 0, "INTEGER"); return v; }
  static void Fields(Dictionary<string, object> d, params string[] keys) { Need(d.Count == keys.Length, "FIELDS"); foreach (string k in keys) Need(d.ContainsKey(k), "FIELD"); }
  static string T(long n) { return n.ToString(CultureInfo.InvariantCulture); }

  static string Quote(string s) {
   var b = new StringBuilder("\"");
   foreach (char c in s) {
    switch (c) {
     case '"': b.Append("\\\""); break;
     case '\\': b.Append("\\\\"); break;
     case '\b': b.Append("\\b"); break;
     case '\f': b.Append("\\f"); break;
     case '\n': b.Append("\\n"); break;
     case '\r': b.Append("\\r"); break;
     case '\t': b.Append("\\t"); break;
     default:
      if (c < 32 || Char.IsSurrogate(c)) b.Append("\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture));
      else b.Append(c);
      break;
    }
   }
   return b.Append('"').ToString();
  }

  static string Canon(object v) {
   if (v == null) return "null";
   if (v is string) return Quote((string)v);
   if (v is bool) return (bool)v ? "true" : "false";
   var d = v as Dictionary<string, object>;
   if (d != null) {
    var keys = new List<string>(d.Keys); keys.Sort(StringComparer.Ordinal);
    var parts = new List<string>();
    foreach (string k in keys) { Need(k != "__proto__" && k != "constructor" && k != "prototype", "KEY"); parts.Add(Quote(k) + ":" + Canon(d[k])); }
    return "{" + String.Join(",", parts.ToArray()) + "}";
   }
   if (v is IEnumerable) {
    var parts = new List<string>();
    foreach (object x in (IEnumerable)v) { Need(parts.Count < 8192, "ARRAY_CAP"); parts.Add(Canon(x)); }
    return "[" + String.Join(",", parts.ToArray()) + "]";
   }
   double n = Convert.ToDouble(v, CultureInfo.InvariantCulture);
   Need(!Double.IsNaN(n) && !Double.IsInfinity(n) && Math.Abs(n) <= 9007199254740991d && Math.Floor(n) == n, "NUMBER");
   return n.ToString("0", CultureInfo.InvariantCulture);
  }

  static Dictionary<string, object> Read() {
   var b = new StringBuilder();
   for (;;) {
    int c = PipeIn.Read();
    if (c < 0) { Need(b.Length == 0, "TRUNCATED"); return null; }
    if (c == 10) break;
    Need(c != 13 && b.Length < 65535, "FRAME_CAP");
    b.Append((char)c);
   }
   string text = b.ToString();
   Need(Encoding.UTF8.GetByteCount(text) + 1 <= 65536, "FRAME_BYTES");
   var d = D(Json.DeserializeObject(text));
   Need(Canon(d) == text, "CANONICAL");
   return d;
  }

  static string Hash(byte[] b) { using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(b)).Replace("-", "").ToLowerInvariant(); }
  static string HashFile(string p) { using (var f = File.OpenRead(p)) using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant(); }

  static object OwnJob(Guid guid) {
   job = CreateJobObjectW(IntPtr.Zero, "sf-pgcpu1-observer-" + guid.ToString("N"));
   int error = Marshal.GetLastWin32Error();
   if (job == IntPtr.Zero || error == 183) throw new Exception("JOB_CREATE");
   var limit = new ExtendedLimits();
   limit.Basic.Flags = 0x2000 | 0x8;
   limit.Basic.ActiveProcessLimit = 1;
   int size = Marshal.SizeOf(typeof(ExtendedLimits));
   IntPtr buffer = Marshal.AllocHGlobal(size);
   try {
    Marshal.StructureToPtr(limit, buffer, false);
    if (!SetInformationJobObject(job, 9, buffer, (uint)size) || !AssignProcessToJobObject(job, GetCurrentProcess())) throw new Exception("JOB_ASSIGN");
   } finally { Marshal.FreeHGlobal(buffer); }
   buffer = Marshal.AllocHGlobal(40);
   try {
    uint length;
    if (!QueryInformationJobObject(job, 3, buffer, 40, out length) || Marshal.ReadInt32(buffer, 0) != 1 || Marshal.ReadInt32(buffer, 4) != 1 || Marshal.ReadInt64(buffer, 8) != Process.GetCurrentProcess().Id) throw new Exception("JOB_VERIFY");
   } finally { Marshal.FreeHGlobal(buffer); }
   return O("name", "sf-pgcpu1-observer-" + guid.ToString("N"), "pid", Process.GetCurrentProcess().Id, "assignedCount", 1, "activeProcessLimit", 1, "killOnClose", true);
  }

  static void Emit(long id, string op, string type, object data) {
   var m = O("format", "pgcpu1-observer-rpc-v4", "context", Context, "nonce", Nonce, "id", id, "op", op, "type", type, "data", data);
   string line = Canon(m) + "\n";
   Need(Encoding.UTF8.GetByteCount(line) <= 16384, "OUTPUT_CAP");
   PipeOut.Write(line);
   PipeOut.Flush();
  }

  static long Deadline(Dictionary<string, object> p) {
   long d = L(p, "deadlineQpc"), now = Stopwatch.GetTimestamp();
   Need(d > now && d <= Interlocked.Read(ref hardStop) && d - now <= 5 * Stopwatch.Frequency && (cleanupCutoff == 0 || d == cleanupCutoff), "DEADLINE");
   return d;
  }

  static void Parts(long id, string op, byte[][] frames, long after) {
   for (int n = 0; n < frames.Length; n++) {
    Need(frames[n].Length > 0 && frames[n].Length <= 16384, "TDH_FRAME");
    string b = Convert.ToBase64String(frames[n]);
    int count = (b.Length + 2047) / 2048;
    for (int part = 0; part < count; part++) {
     Need(Stopwatch.GetTimestamp() < Interlocked.Read(ref operationStop), "EMIT_DEADLINE");
     Emit(id, op, "frame-part", O("sequence", after + n + 1, "part", part, "parts", count, "chunk", b.Substring(part * 2048, Math.Min(2048, b.Length - part * 2048))));
    }
   }
  }

  static Dictionary<string, object>[] DictArray(object raw, int max) {
   var arr = raw as object[];
   Need(arr != null && arr.Length <= max, "ARRAY_SHAPE");
   var outArr = new Dictionary<string, object>[arr.Length];
   for (int i = 0; i < arr.Length; i++) outArr[i] = D(arr[i]);
   return outArr;
  }

  static object Execute(long id, string op, Dictionary<string, object> p) {
   if (op == "clock") { Fields(p); return O("qpc", T(Stopwatch.GetTimestamp()), "frequency", T(Stopwatch.Frequency)); }

   if (op == "configure") {
    Fields(p, "deadlineQpc", "hardStopQpc", "catalog", "catalogSha256", "systemScopeApproved");
    Need(source == null && Object.Equals(p["systemScopeApproved"], true), "CONFIGURE_ONCE");
    var c = D(p["catalog"]);
    Fields(c, "format", "buildSha256", "pointerBytes", "clockType", "volumeAliases", "ignoredEvents", "entries");
    Need(S(c, "format") == "pgcpu1-tdh-catalog-v3" && Convert.ToInt32(c["pointerBytes"], CultureInfo.InvariantCulture) == 8 && S(c, "clockType") == "QPC" && Hash(Encoding.UTF8.GetBytes(Canon(c) + "\n")) == S(p, "catalogSha256"), "CATALOG_PIN");
    var entries = DictArray(c["entries"], 64);
    Need(entries.Length > 0, "CATALOG_COUNT");
    for (int i = 0; i < entries.Length; i++) Need(S(entries[i], "provider") == "22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716", "PROVIDER");
    var aliases = DictArray(c["volumeAliases"], 32);
    var ignored = DictArray(c["ignoredEvents"], 32);
    long stop = L(p, "hardStopQpc");
    Need(stop > Stopwatch.GetTimestamp() && stop - Stopwatch.GetTimestamp() <= 600 * Stopwatch.Frequency, "HARD_STOP");
    Interlocked.Exchange(ref hardStop, stop);
    source = new EtwAcquisitionV6("sf-pgcpu1-" + Session.ToString("N"), Session, Deadline(p), true, S(p, "catalogSha256"), entries, aliases, ignored);
    source.RegisterRoot((uint)OwnerPid, OwnerBirth);
    source.Start();
    return O("armedQpc", T(source.ArmedQpc), "catalogSha256", S(p, "catalogSha256"), "sessionId", Session.ToString("D"));
   }

   Need(source != null, "UNCONFIGURED");
   if (op == "arm") { Fields(p, "deadlineQpc", "nativeImagePath"); Need(!sealedOnce, "SEALED"); source.ArmBroker(S(p, "nativeImagePath")); return O("registered", true); }
   if (op == "bind") {
    Fields(p, "deadlineQpc", "brokerPid", "brokerBirth", "policySha256", "planSha256");
    Need(!sealedOnce && PolicyHash == null && System.Text.RegularExpressions.Regex.IsMatch(S(p, "policySha256"), "^[a-f0-9]{64}$") && System.Text.RegularExpressions.Regex.IsMatch(S(p, "planSha256"), "^[a-f0-9]{64}$"), "BIND_ONCE");
    source.BindBroker(checked((uint)L(p, "brokerPid")), S(p, "brokerBirth"));
    PolicyHash = S(p, "policySha256");
    return O("bound", true, "policySha256", PolicyHash);
   }
   if (op == "baseline") {
    Fields(p, "deadlineQpc", "pid", "creationToken");
    Need(!sealedOnce, "SEALED");
    uint pid = checked((uint)L(p, "pid"));
    Need(source.RuntimeBirth(pid) == S(p, "creationToken"), "BASELINE_EPOCH");
    var baseline = source.CaptureBaseline(pid, Deadline(p));
    Need(baseline.CreationToken == S(p, "creationToken") && baseline.Paths.Length > 0, "BASELINE_RESULT");
    var raw = new List<byte>();
    foreach (string path in baseline.Paths) {
     Need(Stopwatch.GetTimestamp() < operationStop, "BASELINE_EMIT_DEADLINE");
     var row = O("path", path);
     raw.AddRange(Encoding.UTF8.GetBytes(Canon(row) + "\n"));
     Need(raw.Count <= 8388608, "BASELINE_BYTES");
     Emit(id, op, "module-path", row);
    }
    return O("pid", pid, "creationToken", baseline.CreationToken, "beforeQpc", T(baseline.BeforeQpc), "throughQpc", T(baseline.ThroughQpc), "pathCount", baseline.Paths.Length, "pathsSha256", Hash(raw.ToArray()), "historyComplete", false);
   }
   if (op == "thread-check") {
    Fields(p, "deadlineQpc", "pid", "creationToken", "osThreadId", "threadCreationToken", "challenge");
    Need(!sealedOnce && L(p, "pid") == OwnerPid && S(p, "creationToken") == OwnerBirth, "THREAD_SCOPE");
    return StressForge.PgCpu1.RuntimeV1.RuntimeSnapshotV1.CheckThread((uint)OwnerPid, OwnerBirth, checked((uint)L(p, "osThreadId")), S(p, "threadCreationToken"), S(p, "challenge"), Deadline(p));
   }
   if (op == "drain") {
    Fields(p, "deadlineQpc", "after", "max");
    Need(!sealedOnce, "SEALED");
    long after = Convert.ToInt64(p["after"], CultureInfo.InvariantCulture);
    int max = Convert.ToInt32(p["max"], CultureInfo.InvariantCulture);
    var frames = source.DrainFrames(after, max);
    Parts(id, op, frames, after);
    return O("delivered", frames.Length, "latestSequence", source.FrameCount, "ignoredEvents", source.IgnoredEvents, "sourceInvalid", source.TdhInvalid, "sourceFault", source.TdhFault);
   }
   if (op == "seal") {
    Fields(p, "deadlineQpc", "after");
    Need(!sealedOnce, "SEAL_ONCE");
    sealedOnce = true;
    cleanupCutoff = Deadline(p);
    var s = source.StopAndSeal(cleanupCutoff);
    long after = Convert.ToInt64(p["after"], CultureInfo.InvariantCulture);
    Need(after >= 0 && after <= s.TdhFrames.Length, "SEAL_CURSOR");
    var remaining = new byte[s.TdhFrames.Length - (int)after][];
    Array.Copy(s.TdhFrames, (int)after, remaining, 0, remaining.Length);
    Parts(id, op, remaining, after);
    string hash;
    using (var h = SHA256.Create()) {
     foreach (var f in s.TdhFrames) h.TransformBlock(f, 0, f.Length, null, 0);
     h.TransformFinalBlock(new byte[0], 0, 0);
     hash = BitConverter.ToString(h.Hash).Replace("-", "").ToLowerInvariant();
    }
    return O("frameCount", s.TdhFrames.Length, "ignoredEvents", s.IgnoredEvents, "rawFramesSha256", hash, "sourceComplete", s.Complete, "sourceInvalid", s.TdhInvalid, "sourceFaults", s.Faults, "controllerStopped", s.Stopped, "consumerEof", s.ConsumerEof, "consumerClosed", s.ConsumerClosed, "eventsLost", s.EventsLost, "logBuffersLost", s.LogBuffersLost, "realtimeBuffersLost", s.RealtimeBuffersLost, "bufferEventsLost", s.BufferEventsLost, "consumerStatus", s.ConsumerStatus, "pendingStartup", s.PendingStartup, "pendingStop", s.PendingStop, "pendingConsumer", s.PendingConsumer, "completedQpc", T(s.CompletedQpc));
   }
   if (op == "shutdown") { Fields(p, "deadlineQpc"); Need(sealedOnce, "SEAL_REQUIRED"); source.JoinOwnedFailureTail(); return O("closed", true); }
   throw new InvalidOperationException("PGCPU1_OBSERVER_OPERATION");
  }

  public static int Main(string[] args) {
   PipeIn = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false, true), false, 4096);
   PipeOut = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false, true), 4096);
   try {
    Need(args.Length == 0 && Environment.OSVersion.Platform == PlatformID.Win32NT && IntPtr.Size == 8 && GetFileType(GetStdHandle(-10)) == 3 && GetFileType(GetStdHandle(-11)) == 3, "PRIVATE_PIPES");
    var b = Read();
    Fields(b, "format", "context", "nonce", "ownerPid", "binarySha256");
    Need(S(b, "format") == "pgcpu1-observer-bootstrap-v4", "BOOTSTRAP");
    Context = D(b["context"]);
    Fields(Context, "runId", "cellId", "generation", "scopeToken", "sessionId");
    Nonce = S(b, "nonce");
    Need(System.Text.RegularExpressions.Regex.IsMatch(Nonce, "^[a-f0-9]{64}$") && Guid.TryParseExact(S(Context, "sessionId"), "D", out Session), "SCOPE");
    OwnerPid = checked((int)L(b, "ownerPid"));
    BasicInfo info; int length;
    Need(NtQueryInformationProcess(GetCurrentProcess(), 0, out info, Marshal.SizeOf(typeof(BasicInfo)), out length) == 0 && info.Parent.ToInt64() == OwnerPid, "PARENT");
    owner = OpenProcess(0x00101000, false, OwnerPid);
    Need(owner != IntPtr.Zero, "OWNER_HANDLE");
    FileTime born, exit, kernel, user;
    Need(GetProcessTimes(owner, out born, out exit, out kernel, out user), "OWNER_BIRTH");
    OwnerBirth = born.Value.ToString(CultureInfo.InvariantCulture);
    hardStop = Stopwatch.GetTimestamp() + 5 * Stopwatch.Frequency;
    watch = new Thread(delegate() {
     while (!finishing) {
      long d = Interlocked.Read(ref operationStop);
      if (WaitForSingleObject(owner, 1) != 258 || Stopwatch.GetTimestamp() >= Interlocked.Read(ref hardStop) || (d != 0 && Stopwatch.GetTimestamp() >= d)) ExitProcess(74);
     }
    });
    watch.IsBackground = true;
    watch.Start();

    // PQ-2: Windows 11 desktop/terminal hosts place processes in a benign outer OS Job (flags=0x2000 KILL_ON_JOB_CLOSE).
    // Inspect outer Job via QueryInformationJobObject(NULL, 9) and fail closed if any active/CPU/memory limit (0x030Fu) is set.
    bool inside;
    Need(IsProcessInJob(GetCurrentProcess(), IntPtr.Zero, out inside), "OUTER_JOB_QUERY");
    if (inside) {
     ExtendedLimits outerLim; uint outerLen;
     uint extSize = (uint)Marshal.SizeOf(typeof(ExtendedLimits));
     Need(QueryOuterLimits(IntPtr.Zero, 9, out outerLim, extSize, out outerLen) && outerLen >= extSize, "OUTER_JOB_INSPECT");
     const uint ForbiddenOuterLimits = 0x0001u | 0x0002u | 0x0004u | 0x0008u | 0x0100u | 0x0200u;
     Need((outerLim.Basic.Flags & ForbiddenOuterLimits) == 0 && outerLim.Basic.ActiveProcessLimit == 0, "OUTER_JOB_HAS_LIMITS");
    }

    var ownJob = OwnJob(Session);
    Need(HashFile(Process.GetCurrentProcess().MainModule.FileName) == S(b, "binarySha256"), "SELF_PIN");
    Need(GetProcessTimes(GetCurrentProcess(), out born, out exit, out kernel, out user), "SELF_BIRTH");
    Emit(0, "hello", "hello", O("pid", Process.GetCurrentProcess().Id, "ownerPid", OwnerPid, "ownerBirth", OwnerBirth, "birth", born.Value.ToString(CultureInfo.InvariantCulture), "qpc", T(Stopwatch.GetTimestamp()), "frequency", T(Stopwatch.Frequency), "job", ownJob));

    for (;;) {
     var m = Read();
     Need(m != null, "OWNER_EOF");
     Fields(m, "format", "context", "nonce", "id", "op", "payload");
     Need(S(m, "format") == "pgcpu1-observer-rpc-v4" && Canon(D(m["context"])) == Canon(Context) && S(m, "nonce") == Nonce && (m["id"] is int || m["id"] is long) && Convert.ToInt64(m["id"], CultureInfo.InvariantCulture) == serial + 1 && serial < 4096, "RPC_SCOPE");
     serial++;
     string op = S(m, "op");
     var p = D(m["payload"]);
     if (op != "clock") Interlocked.Exchange(ref operationStop, Deadline(p));
     bool replied = false;
     try {
      var result = Execute(serial, op, p);
      Emit(serial, op, "response", result);
      replied = true;
     } finally {
      if (cleanupCutoff == 0 && replied) Interlocked.Exchange(ref operationStop, 0);
     }
     if (op == "shutdown") return 0;
    }
   } catch (Exception ex) {
    try { Console.Error.WriteLine("FATAL:" + ex.GetType().Name + ":" + ex.Message); } catch { }
    return 2;
   } finally {
    if (source != null) {
     long activeDeadline = Interlocked.Read(ref operationStop);
     long cutoff = cleanupCutoff > 0 ? cleanupCutoff : Math.Min(Interlocked.Read(ref hardStop), activeDeadline > 0 ? activeDeadline : Stopwatch.GetTimestamp() + 5 * Stopwatch.Frequency);
     Interlocked.Exchange(ref operationStop, cutoff);
     if (!sealedOnce) { try { source.StopAndSeal(cutoff); } catch { } }
     try { source.JoinOwnedFailureTail(); } catch { }
    }
    finishing = true;
    if (watch != null && !watch.Join(50)) ExitProcess(75);
    if (owner != IntPtr.Zero) CloseHandle(owner);
   }
  }

  [StructLayout(LayoutKind.Sequential)] struct FileTime { public uint Low, High; public ulong Value { get { return ((ulong)High << 32) | Low; } } }
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern bool GetProcessTimes(IntPtr process, out FileTime birth, out FileTime exit, out FileTime kernel, out FileTime user);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern void ExitProcess(uint code);
  [StructLayout(LayoutKind.Sequential)] struct BasicInfo { public IntPtr Reserved, Peb, Reserved2, Reserved3, Pid, Parent; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits { public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinWorking, MaxWorking; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint Priority, Scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct Counters { public ulong A, B, C, D, E, F; }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits { public BasicLimits Basic; public Counters Io; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob; }
  [DllImport("ntdll.dll", ExactSpelling = true)] static extern int NtQueryInformationProcess(IntPtr process, int cls, out BasicInfo info, int size, out int length);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern IntPtr GetStdHandle(int kind);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern uint GetFileType(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, uint size);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, uint size, out uint length);
  [DllImport("kernel32.dll", EntryPoint = "QueryInformationJobObject", ExactSpelling = true, SetLastError = true)] static extern bool QueryOuterLimits(IntPtr job, int cls, out ExtendedLimits info, uint size, out uint length);
 }
}
