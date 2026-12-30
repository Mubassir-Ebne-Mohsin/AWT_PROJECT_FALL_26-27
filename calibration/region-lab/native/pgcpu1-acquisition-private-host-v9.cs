// Source-only V6 acquisition host (C# 5, uncompiled, unexecuted), self-contained kernel-v6 & JobEvidenceEmitterV4.
// R1/F2 correction: pgctl-stop is prospectively declared and bound at Bind() time, created/resumed/observed
// through the standard ordered create/identity/resume/poll/job-evidence/release lease path (never spawned or
// using-disposed inside stop-postgres). Every Registry entry remains live with open handles until release/shutdown,
// so bootstrap-evidence Accounting() succeeds across all launches including pgctl-stop.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace StressForge.PgCpu1.AcquisitionV8 {
 internal static class AcquisitionPrivateHostV9 {
  static StreamReader PipeIn;
  static StreamWriter PipeOut;
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 16384, RecursionLimit = 32 };
  static readonly OwnedLaunchRegistry Registry = new OwnedLaunchRegistry();
  static readonly Dictionary<string, FixedLaunchProfile> Profiles = new Dictionary<string, FixedLaunchProfile>();
  static readonly Dictionary<string, HeldLaunch> Leases = new Dictionary<string, HeldLaunch>();
  static readonly Dictionary<string, int> ProfileCounts = new Dictionary<string, int>(), ProfileLimits = new Dictionary<string, int>();
  static JobEvidenceEmitterV4 bootstrapEvidence;
  static string CoverageHash, NormalStopHash, OwnedRoot, OwnedDataDir, OwnedClusterKey, OwnedMarkerPath, OwnedMarkerSha256, OwnedMarkerFileId;
  static byte[] OwnedMarkerCanonicalBytes;
  static int OwnedPort = 55470;
  static string ExpectedPostgresPath, ExpectedPostgresSha256, ExpectedPostgresFileId;
  static string AdoptedPostgresLeaseKey;
  static AdoptedDescendant AdoptedPostgres;
  static long commandsFencedQpc, normalControlFencedQpc, lockedCutoffQpc;
  static int deniedNormalStopCount;
  static Dictionary<string, object> Context, Broker;
  static string Nonce, PlanHash;
  const long RpcTotalLimit = 16384, RpcNormalLimit = 8192;
  static bool CleanupOperation(string op) { return Array.IndexOf(new string[] { "lock-cutoff", "fence-normal", "stop-postgres", "descendant-page", "terminate", "accounting", "job-evidence", "fence", "bootstrap-evidence", "release", "shutdown" }, op) >= 0; }
  static long serial, hardStop, operationStop;
  static Thread ownerWatch;
  static IntPtr owner, selfJob;
  static volatile bool finishing;

  static void Need(bool v, string c) { if (!v) throw new InvalidOperationException("PGCPU1_HOST_" + c); }
  static Dictionary<string, object> O(params object[] pairs) { var d = new Dictionary<string, object>(); for (int i = 0; i < pairs.Length; i += 2) d.Add((string)pairs[i], pairs[i + 1]); return d; }
  static Dictionary<string, object> D(object x) { Need(x is Dictionary<string, object>, "OBJECT"); return (Dictionary<string, object>)x; }
  static string S(Dictionary<string, object> d, string k) { object v; Need(d.TryGetValue(k, out v) && v is string && ((string)v).Length <= 4096, "STRING"); return (string)v; }
  static long L(Dictionary<string, object> d, string k) { long v; Need(Int64.TryParse(S(d, k), NumberStyles.None, CultureInfo.InvariantCulture, out v) && v >= 0, "INTEGER"); return v; }
  static int I(Dictionary<string, object> d, string k) { return checked((int)Convert.ToInt64(d[k], CultureInfo.InvariantCulture)); }
  static void Fields(Dictionary<string, object> d, params string[] keys) { Need(d.Count == keys.Length, "FIELDS"); foreach (string k in keys) Need(d.ContainsKey(k), "FIELD"); }
  static string T(long n) { return n.ToString(CultureInfo.InvariantCulture); }
  static string Hash(byte[] b) { return FixedLaunchProfile.Hash(b); }
  static string PathKey(string s) { return s.Replace('\\', '/').ToLowerInvariant(); }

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
    Need(c != 13 && b.Length < 16383, "FRAME_CAP");
    b.Append((char)c);
   }
   string text = b.ToString();
   Need(Encoding.UTF8.GetByteCount(text) + 1 <= 16384, "FRAME_BYTES");
   var d = D(Json.DeserializeObject(text));
   Need(Canon(d) == text, "CANONICAL");
   return d;
  }

  static void Emit(long id, string op, object data) {
   var m = O("format", "pgcpu1-acquisition-rpc-v1", "context", Context, "nonce", Nonce, "id", id, "op", op, "ok", true, "data", data);
   string line = Canon(m) + "\n";
   Need(Encoding.UTF8.GetByteCount(line) <= 16384, "OUTPUT_CAP");
   PipeOut.Write(line); PipeOut.Flush();
  }

  static string FileId(FileStream f) {
   LaunchNative.FileInfo i;
   Need(LaunchNative.GetFileInformationByHandle(f.SafeFileHandle, out i), "FILE_ID");
   return i.Volume.ToString("x8", CultureInfo.InvariantCulture) + ":" + i.IndexHigh.ToString("x8", CultureInfo.InvariantCulture) + i.IndexLow.ToString("x8", CultureInfo.InvariantCulture);
  }

  static object Identity(HeldLaunch h) {
   return O("pid", h.Pid, "creationFileTime", h.Birth.ToString(CultureInfo.InvariantCulture), "nonce", h.Nonce, "imageSha256", h.ImageSha256, "imageFileId", h.ImageFileId, "containerId", h.ContainerId, "handleLeaseId", h.LeaseId);
  }

  static object DescendantIdentity(AdoptedDescendant d) {
   return O("pid", d.Pid, "creationFileTime", d.Birth.ToString(CultureInfo.InvariantCulture), "nonce", d.Nonce, "imageSha256", d.ImageSha256, "imageFileId", d.ImageFileId, "containerId", d.ContainerId, "handleLeaseId", d.LeaseId);
  }

  static long Deadline(Dictionary<string, object> p) {
   long d = L(p, "deadlineQpc"), now = Stopwatch.GetTimestamp();
   Need(d > now && d <= Interlocked.Read(ref hardStop) && d - now <= checked(5 * Stopwatch.Frequency), "DEADLINE");
   return d;
  }

  static bool IsPortFree(int port) {
   TcpListener listener = null;
   try {
    listener = new TcpListener(IPAddress.Loopback, port);
    listener.Start();
    return true;
   } catch (SocketException) {
    return false;
   } finally {
    if (listener != null) { try { listener.Stop(); } catch { } }
   }
  }

  static void AssertNoReparsePoint(string path) {
   uint attr = LaunchNative.GetFileAttributesW(path);
   Need(attr != 0xFFFFFFFFu && (attr & 0x400u) == 0, "REPARSE_POINT");
  }

  static byte[] BuildCanonicalOwnershipMarkerBytes(string dataDir) {
   var doc = O("format", "pgcpu1-owned-cluster-marker-v1", "context", Context, "clusterKey", OwnedClusterKey, "dataDir", PathKey(dataDir), "port", OwnedPort);
   return Encoding.UTF8.GetBytes(Canon(doc) + "\n");
  }

  static string VerifyOwnedMarkerOnDisk(out string observedFileId) {
   Need(OwnedMarkerPath != null && OwnedMarkerSha256 != null && OwnedMarkerFileId != null && OwnedMarkerCanonicalBytes != null, "MARKER_UNINITIALIZED");
   AssertNoReparsePoint(OwnedRoot);
   AssertNoReparsePoint(OwnedDataDir);
   AssertNoReparsePoint(OwnedMarkerPath);
   using (var fs = new FileStream(OwnedMarkerPath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
    LaunchNative.FileInfo fi;
    Need(LaunchNative.GetFileInformationByHandle(fs.SafeFileHandle, out fi) && (fi.Attributes & 0x400u) == 0, "MARKER_REPARSE");
    observedFileId = FileId(fs);
    Need(observedFileId == OwnedMarkerFileId, "MARKER_FILE_ID_CHANGED");
    Need(fs.Length > 0 && fs.Length <= 4096 && fs.Length == OwnedMarkerCanonicalBytes.Length, "MARKER_SIZE_MISMATCH");
    byte[] actual = new byte[fs.Length];
    int total = 0;
    while (total < actual.Length) {
     int got = fs.Read(actual, total, actual.Length - total);
     Need(got > 0, "MARKER_READ_TRUNCATED");
     total += got;
    }
    for (int i = 0; i < actual.Length; i++) Need(actual[i] == OwnedMarkerCanonicalBytes[i], "MARKER_BYTES_TAMPERED");
    string actualSha = Hash(actual);
    Need(actualSha == OwnedMarkerSha256, "MARKER_SHA256_MISMATCH");
    return actualSha;
   }
  }

  static void Bootstrap(Dictionary<string, object> b) {
   Fields(b, "format", "context", "nonce", "ownerPid", "ownerBirth", "binarySha256");
   Need(S(b, "format") == "pgcpu1-acquisition-bootstrap-v1", "BOOTSTRAP");
   Context = D(b["context"]);
   Fields(Context, "runId", "cellId", "generation", "scopeToken", "sessionId");
   foreach (string k in Context.Keys) Need(S(Context, k).Length > 0 && S(Context, k).Length <= 128, "CONTEXT");
   Nonce = S(b, "nonce"); Need(System.Text.RegularExpressions.Regex.IsMatch(Nonce, "^[a-f0-9]{32}$"), "NONCE");
   int ownerPid = checked((int)L(b, "ownerPid"));
   LaunchNative.BasicInfo info; int length;
   Need(LaunchNative.NtQueryInformationProcess(GetCurrentProcess(), 0, out info, Marshal.SizeOf(typeof(LaunchNative.BasicInfo)), out length) == 0 && info.Parent.ToInt64() == ownerPid, "PARENT_PID");
   owner = LaunchNative.OpenProcess(LaunchNative.ProcessQueryLimitedSync, false, checked((uint)ownerPid));
   Need(owner != IntPtr.Zero, "OWNER_HANDLE");
   LaunchNative.FileTime born, exit, kernel, user;
   Need(LaunchNative.GetProcessTimes(owner, out born, out exit, out kernel, out user) && born.Value.ToString(CultureInfo.InvariantCulture) == S(b, "ownerBirth"), "OWNER_BIRTH");
   hardStop = Stopwatch.GetTimestamp() + checked(5 * Stopwatch.Frequency);
   ownerWatch = new Thread(delegate() {
    while (!finishing) {
     uint result = LaunchNative.WaitForSingleObject(owner, 1);
     if (result != 258 || (Stopwatch.GetTimestamp() >= Interlocked.Read(ref hardStop) || (Interlocked.Read(ref operationStop) != 0 && Stopwatch.GetTimestamp() >= Interlocked.Read(ref operationStop)))) ExitProcess(74);
    }
   });
   ownerWatch.IsBackground = true; ownerWatch.Start();
   bool alreadyInJob;
   Need(LaunchNative.IsProcessInJob(GetCurrentProcess(), IntPtr.Zero, out alreadyInJob), "OUTER_JOB_QUERY");
   if (alreadyInJob) {
    // Windows 11 desktop/terminal hosts place processes in an outer Job (typically flags=0x2000 KILL_ON_JOB_CLOSE).
    // Inspect the current Job via QueryInformationJobObject(NULL, ExtendedLimitInformation) and fail closed
    // if ANY active-process, CPU-time, working-set, or memory limit is imposed by the outer Job.
    LaunchNative.ExtendedLimits outerLim; uint outerLen;
    uint extSize = (uint)Marshal.SizeOf(typeof(LaunchNative.ExtendedLimits));
    Need(QueryOuterLimits(IntPtr.Zero, 9, out outerLim, extSize, out outerLen) && outerLen >= extSize, "OUTER_JOB_INSPECT");
    const uint ForbiddenOuterLimits = 0x0001u | 0x0002u | 0x0004u | 0x0008u | 0x0100u | 0x0200u;
    Need((outerLim.Basic.Flags & ForbiddenOuterLimits) == 0 && outerLim.Basic.ActiveLimit == 0, "OUTER_JOB_HAS_LIMITS");
   }
   selfJob = LaunchNative.CreateJobObjectW(IntPtr.Zero, null);
   Need(selfJob != IntPtr.Zero, "BOOTSTRAP_JOB");
   bootstrapEvidence = new JobEvidenceEmitterV4(selfJob, "acquisition-host-" + Nonce, 1025);
   bootstrapEvidence.SetOnce(); bootstrapEvidence.AssignBootstrapOnce(GetCurrentProcess());
   using (var f = new FileStream(Process.GetCurrentProcess().MainModule.FileName, FileMode.Open, FileAccess.Read, FileShare.Read)) {
    string sha; using (var h = SHA256.Create()) sha = BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
    Need(sha == S(b, "binarySha256"), "SELF_PIN");
    Need(LaunchNative.GetProcessTimes(GetCurrentProcess(), out born, out exit, out kernel, out user), "SELF_BIRTH");
    Broker = O("pid", Process.GetCurrentProcess().Id, "creationFileTime", born.Value.ToString(CultureInfo.InvariantCulture), "nonce", Nonce, "imageSha256", sha, "imageFileId", FileId(f), "containerId", "acquisition-host-" + Nonce, "handleLeaseId", "host-" + Nonce);
   }
   Emit(0, "hello", O("broker", Broker, "ownerPid", ownerPid, "ownerBirth", S(b, "ownerBirth"), "qpc", T(Stopwatch.GetTimestamp()), "frequency", T(Stopwatch.Frequency), "complete", false, "nativePending", true));
  }

  static void Bind(Dictionary<string, object> data) {
   Fields(data, "plan", "planSha256", "profiles", "normalStop", "normalStopSha256", "hardStopQpc", "coveragePolicy", "coveragePolicySha256", "coverageRevisionSha256", "chronologyRevisionSha256");
   Need(S(data, "chronologyRevisionSha256") == "adb5a0addd803b849b98b0b0333278e81289c9013420e6f6ae96cc100d49522d", "CHRONOLOGY_V3_PIN");
   Need(PlanHash == null && Leases.Count == 0, "BIND_ONCE");
   var plan = D(data["plan"]);
   Need(S(plan, "format") == "pgcpu1-acquisition-plan-v1" && Canon(D(plan["context"])) == Canon(Context) && Canon(D(plan["broker"])) == Canon(Broker), "PLAN_BROKER");
   string hash = Hash(Encoding.UTF8.GetBytes(Canon(plan) + "\n"));
   var coverage = D(data["coveragePolicy"]);
   Need(S(data, "coverageRevisionSha256") == "5af3b8e3e4ac57a785b7bdd75b6af534ba5b94bb65facf5b48b3360a15a19947" && S(coverage, "revisionSha256") == S(data, "coverageRevisionSha256") && S(coverage, "basePlanSha256") == hash && Hash(Encoding.UTF8.GetBytes(Canon(coverage) + "\n")) == S(data, "coveragePolicySha256"), "COVERAGE_V2_PIN");
   Need(hash == S(data, "planSha256"), "PLAN_HASH");
   OwnedRoot = S(plan, "ownedRoot");
   var pgImg = D(plan["postgresImage"]);
   ExpectedPostgresPath = S(pgImg, "path"); ExpectedPostgresSha256 = S(pgImg, "sha256"); ExpectedPostgresFileId = S(pgImg, "imageFileId");
   var cluster = D(plan["cluster"]);
   OwnedClusterKey = S(cluster, "key"); OwnedDataDir = S(cluster, "dataDir"); OwnedMarkerSha256 = S(cluster, "markerSha256");
   var profilePins = (object[])plan["profiles"]; var configs = (object[])data["profiles"];
   Need(profilePins.Length == 6 && configs.Length == 6, "PROFILE_COUNT");
   string pgctlStartDeps = null;
   foreach (object value in configs) {
    var x = D(value); Fields(x, "id", "image", "commandLine", "commandSha256", "environmentBlock", "environmentSha256", "directory", "imageSha256", "imageFileId", "imageBytes", "dependenciesSha256");
    string id = S(x, "id"); Dictionary<string, object> pin = null;
    foreach (object v in profilePins) if (S(D(v), "id") == id) { Need(pin == null, "PROFILE_AMBIGUOUS"); pin = D(v); }
    Need(pin != null && !Profiles.ContainsKey(id), "PROFILE");
    Need(PathKey(S(pin, "path")) == PathKey(S(x, "image")) && S(pin, "sha256") == S(x, "imageSha256") && S(pin, "imageFileId") == S(x, "imageFileId") && S(pin, "argumentsSha256") == S(x, "commandSha256") && S(pin, "dependenciesSha256") == S(x, "dependenciesSha256") && Convert.ToInt64(pin["bytes"], CultureInfo.InvariantCulture) == L(x, "imageBytes"), "PROFILE_PIN");
    int max = Convert.ToInt32(pin["maxInstances"], CultureInfo.InvariantCulture);
    Need(max > 0 && max <= 1024 && ((id == "power-helper" || id == "safety-control") || max == 1), "PROFILE_LIMIT");
    if (id == "pgctl-start") pgctlStartDeps = S(x, "dependenciesSha256");
    ProfileLimits.Add(id, max); ProfileCounts.Add(id, 0);
    Profiles.Add(id, new FixedLaunchProfile(id, S(x, "image"), S(x, "commandLine"), S(x, "commandSha256"), S(x, "environmentBlock"), S(x, "environmentSha256"), S(x, "directory"), S(x, "imageSha256"), S(x, "imageFileId"), L(x, "imageBytes")));
   }

   // Validate and register the prospectively declared normal-stop profile (pgctl-stop).
   var ns = D(data["normalStop"]);
   Fields(ns, "id", "image", "commandLine", "commandSha256", "environmentBlock", "environmentSha256", "directory", "imageSha256", "imageFileId", "imageBytes", "dependenciesSha256", "timeoutSeconds");
   Need(S(ns, "id") == "pgctl-stop" && !Profiles.ContainsKey("pgctl-stop"), "NORMAL_STOP_ID");
   int stopTimeout = I(ns, "timeoutSeconds");
   Need(stopTimeout >= 1 && stopTimeout <= 3, "NORMAL_STOP_TIMEOUT");
   FixedLaunchProfile pgStart = Profiles["pgctl-start"];
   Need(PathKey(S(ns, "image")) == PathKey(pgStart.Image) && S(ns, "imageSha256") == pgStart.Sha256 && S(ns, "imageFileId") == pgStart.FileId && L(ns, "imageBytes") == pgStart.Bytes && S(ns, "dependenciesSha256") == pgctlStartDeps && S(ns, "environmentBlock") == pgStart.EnvironmentBlock, "NORMAL_STOP_PIN");
   string expectedStopCmd = "\"" + S(ns, "image") + "\" -D \"" + OwnedDataDir + "\" -m fast -t " + stopTimeout.ToString(CultureInfo.InvariantCulture) + " stop";
   Need(S(ns, "commandLine") == expectedStopCmd && Hash(Encoding.UTF8.GetBytes(expectedStopCmd)) == S(ns, "commandSha256"), "NORMAL_STOP_COMMAND");
   var nsDto = O("format", "pgcpu1-normal-stop-contract-v1", "planSha256", hash, "profile", O("argumentsSha256", S(ns, "commandSha256"), "bytes", pgStart.Bytes, "dependenciesSha256", pgctlStartDeps, "id", "pgctl-stop", "imageFileId", pgStart.FileId, "maxInstances", 1, "path", S(ns, "image"), "role", "native-control", "sha256", pgStart.Sha256, "timeoutSeconds", stopTimeout));
   string nsHash = Hash(Encoding.UTF8.GetBytes(Canon(nsDto) + "\n"));
   Need(nsHash == S(data, "normalStopSha256"), "NORMAL_STOP_CONTRACT_HASH");
   ProfileLimits.Add("pgctl-stop", 1); ProfileCounts.Add("pgctl-stop", 0);
   Profiles.Add("pgctl-stop", new FixedLaunchProfile("pgctl-stop", S(ns, "image"), S(ns, "commandLine"), S(ns, "commandSha256"), S(ns, "environmentBlock"), S(ns, "environmentSha256"), S(ns, "directory"), S(ns, "imageSha256"), S(ns, "imageFileId"), L(ns, "imageBytes")));

   long cutoff = L(data, "hardStopQpc"), now = Stopwatch.GetTimestamp();
   Need(cutoff > now && cutoff - now <= checked(600 * Stopwatch.Frequency), "HARD_STOP");
   Interlocked.Exchange(ref hardStop, cutoff); PlanHash = hash; CoverageHash = S(data, "coveragePolicySha256"); NormalStopHash = nsHash;
  }

  static object Execute(string op, Dictionary<string, object> p) {
   if (op == "clock") { Fields(p); return O("qpc", T(Stopwatch.GetTimestamp()), "frequency", T(Stopwatch.Frequency)); }
   if (op == "bind") { Bind(p); return O("planSha256", PlanHash, "normalStopSha256", NormalStopHash, "complete", false, "nativePending", true); }
   Need(PlanHash != null, "UNBOUND");

   if (op == "prepare-dir") {
    Fields(p, "ownedRoot", "dataDir", "markerSha256", "port", "deadlineQpc"); Deadline(p);
    Need(OwnedMarkerPath == null && commandsFencedQpc == 0, "PREPARE_DIR_ONCE");
    string root = Path.GetFullPath(S(p, "ownedRoot")), dataDir = Path.GetFullPath(S(p, "dataDir"));
    Need(PathKey(root) == PathKey(OwnedRoot) && PathKey(dataDir) == PathKey(OwnedDataDir), "DIR_PIN");
    Need(PathKey(dataDir).StartsWith(PathKey(root).TrimEnd('/') + "/", StringComparison.Ordinal), "DIR_ESCAPE");
    Need(S(p, "markerSha256") == OwnedMarkerSha256 && I(p, "port") == OwnedPort, "DIR_PORT_OR_MARKER");
    Need(Directory.Exists(root), "OWNED_ROOT_MISSING"); AssertNoReparsePoint(root);
    Need(!Directory.Exists(dataDir), "DATA_DIR_EXISTS");
    Need(IsPortFree(OwnedPort), "PORT_OCCUPIED");
    byte[] markerBytes = BuildCanonicalOwnershipMarkerBytes(dataDir);
    string computedSha = Hash(markerBytes);
    Need(computedSha == OwnedMarkerSha256, "MARKER_CONTENT_HASH_MISMATCH");
    Directory.CreateDirectory(dataDir); AssertNoReparsePoint(dataDir);
    string markerPath = Path.Combine(Path.GetDirectoryName(dataDir), "ownership.marker.json");
    using (var fs = new FileStream(markerPath, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
     fs.Write(markerBytes, 0, markerBytes.Length);
     fs.Flush(true);
     OwnedMarkerFileId = FileId(fs);
    }
    OwnedMarkerPath = markerPath;
    OwnedMarkerCanonicalBytes = markerBytes;
    string verifiedFileId;
    string verifiedSha = VerifyOwnedMarkerOnDisk(out verifiedFileId);
    return O("ownerMarkerVerified", true, "ownerSha256", verifiedSha, "markerFileId", verifiedFileId, "markerBytesSha256", verifiedSha, "dataDir", dataDir, "portFree", true, "observedQpc", T(Stopwatch.GetTimestamp()));
   }

   if (op == "adopt-postgres") {
    Fields(p, "launchKey", "ancestor", "expectedImagePath", "expectedImageSha256", "expectedImageFileId", "deadlineQpc"); long dl = Deadline(p);
    Need(OwnedMarkerPath != null && AdoptedPostgres == null && commandsFencedQpc == 0, "ADOPT_PREREQ");
    string adoptMarkerFileId;
    string adoptMarkerSha = VerifyOwnedMarkerOnDisk(out adoptMarkerFileId);
    string ancestorKey = S(p, "launchKey"); Need(Leases.ContainsKey(ancestorKey), "ADOPT_ANCESTOR");
    HeldLaunch ancestor = Leases[ancestorKey]; Need(ancestor.ProfileId == "pgctl-start", "ADOPT_PROFILE");
    Need(Canon(D(p["ancestor"])) == Canon(Identity(ancestor)), "ADOPT_ANCESTOR_ID");
    Need(PathKey(S(p, "expectedImagePath")) == PathKey(ExpectedPostgresPath) && S(p, "expectedImageSha256") == ExpectedPostgresSha256 && S(p, "expectedImageFileId") == ExpectedPostgresFileId, "ADOPT_EXPECTED_PIN");
    string childNonce = Hash(Encoding.UTF8.GetBytes(Nonce + ":postgres:" + ancestorKey));
    string pidFile = Path.Combine(OwnedDataDir, "postmaster.pid");
    Need(File.Exists(pidFile), "POSTMASTER_PID_MISSING");
    string firstLine = File.ReadAllLines(pidFile)[0].Trim();
    uint pmPid; Need(UInt32.TryParse(firstLine, NumberStyles.None, CultureInfo.InvariantCulture, out pmPid) && pmPid > 0, "POSTMASTER_PID_PARSE");
    AdoptedDescendant adopted = ancestor.AdoptHeldPostgres(ExpectedPostgresPath, ExpectedPostgresSha256, ExpectedPostgresFileId, childNonce, "lease-" + childNonce, dl, pmPid);
    AdoptedPostgresLeaseKey = ancestorKey; AdoptedPostgres = adopted;
    return O("identity", DescendantIdentity(adopted), "ancestor", Identity(ancestor), "dataDir", OwnedDataDir, "ownerSha256", adoptMarkerSha, "markerFileId", adoptMarkerFileId, "database", O("host", "127.0.0.1", "port", OwnedPort, "user", "sf_pgcpu1", "database", "sf_pgcpu1"), "heldDescendantVerified", true, "observedQpc", T(Stopwatch.GetTimestamp()));
   }

   if (op == "lock-cutoff") {
    Fields(p, "cutoffQpc", "deadlineQpc"); Deadline(p);
    long cut = L(p, "cutoffQpc"), now = Stopwatch.GetTimestamp();
    Need(cut > now && cut <= Interlocked.Read(ref hardStop) && cut - now <= checked(5 * Stopwatch.Frequency), "CUTOFF_RANGE");
    if (lockedCutoffQpc != 0) Need(lockedCutoffQpc == cut, "CUTOFF_RESET");
    else lockedCutoffQpc = cut;
    return O("cutoffQpc", T(lockedCutoffQpc), "observedQpc", T(now), "locked", true);
   }

   if (op == "fence-normal") {
    Fields(p, "deadlineQpc"); Deadline(p);
    Need(normalControlFencedQpc == 0 && commandsFencedQpc == 0 && ProfileCounts["pgctl-stop"] == 0, "FENCE_NORMAL_ONCE");
    FixedLaunchProfile normalPgCtl = Profiles["pgctl-start"];
    string origSha;
    using (var fs = new FileStream(normalPgCtl.Image, FileMode.Open, FileAccess.Read, FileShare.Read)) {
     using (var h = SHA256.Create()) origSha = BitConverter.ToString(h.ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
    }
    Need(origSha == normalPgCtl.Sha256, "ORIGINAL_PGCTL_CHANGED");
    normalControlFencedQpc = Stopwatch.GetTimestamp();
    return O("normalCapabilityRevoked", true, "originalFileUnavailable", false, "original", O("path", normalPgCtl.Image, "sha256", origSha, "present", true, "unchanged", true), "fencedQpc", T(normalControlFencedQpc), "deniedNormalStopCount", deniedNormalStopCount);
   }

   if (op == "stop-postgres") {
    string mode = S(p, "mode"); Need(mode == "normal" || mode == "emergency", "STOP_MODE");
    long dl = Deadline(p);
    Need(OwnedDataDir != null && Directory.Exists(OwnedDataDir), "STOP_DATADIR_MISSING");
    string stopMarkerFileId;
    string stopMarkerSha = VerifyOwnedMarkerOnDisk(out stopMarkerFileId);
    Need(AdoptedPostgresLeaseKey != null && Leases.ContainsKey(AdoptedPostgresLeaseKey), "STOP_NO_ADOPTED_POSTGRES");
    HeldLaunch pgLease = Leases[AdoptedPostgresLeaseKey];
    bool normalShutdownInvoked = false;
    object normalShutdownExitCode = null;
    object normalStopLaunchKeyOut = null;
    object normalStopIdentityOut = null;
    bool fallbackJobTerminated = false;
    bool stopJobEmpty = true;

    if (mode == "normal") {
     Fields(p, "mode", "normalStopLaunchKey", "deadlineQpc");
     if (normalControlFencedQpc > 0) {
      deniedNormalStopCount++;
      throw new InvalidOperationException("PGCPU1_HOST_NORMAL_CONTROL_FENCED");
     }
     // Normal stop MUST reference a declared, armed, observed, retained pgctl-stop lease in Leases/Registry.
     string stopKey = S(p, "normalStopLaunchKey");
     Need(Leases.ContainsKey(stopKey), "NORMAL_STOP_LEASE_MISSING");
     HeldLaunch stopLease = Leases[stopKey];
     Need(stopLease.ProfileId == "pgctl-stop", "NORMAL_STOP_PROFILE");
     normalShutdownInvoked = true;
     normalStopLaunchKeyOut = stopKey;
     normalStopIdentityOut = Identity(stopLease);

     uint stopCode; long stopObs;
     bool stopExited = stopLease.TryExit(out stopCode, out stopObs);
     normalShutdownExitCode = stopExited ? (object)checked((int)stopCode) : -1;

     long nowQpc = Stopwatch.GetTimestamp();
     long settleCutoffQpc = nowQpc + Math.Max(1L, (dl - nowQpc) / 2L);
     if (stopExited && stopCode == 0) {
      while (Stopwatch.GetTimestamp() < settleCutoffQpc && (!pgLease.AdoptedPostgresExited() || pgLease.Accounting().ActiveProcesses > 0 || stopLease.Accounting().ActiveProcesses > 0)) {
       Thread.Sleep(5);
      }
     }

     // Safe containment fallback ONLY if normal-stop helper or postmaster/Job descendants survive; NEVER Dispose() here.
     bool stopAliveOrDirty = !stopExited || stopLease.Accounting().ActiveProcesses > 0;
     bool pgAliveOrDirty = !pgLease.AdoptedPostgresExited() || pgLease.Accounting().ActiveProcesses > 0;
     if (stopAliveOrDirty || pgAliveOrDirty) {
      fallbackJobTerminated = true;
      if (stopAliveOrDirty && Stopwatch.GetTimestamp() < dl) stopLease.StopUntil(dl);
      if (pgAliveOrDirty && Stopwatch.GetTimestamp() < dl) pgLease.StopUntil(dl);
     }
     stopJobEmpty = stopLease.Accounting().ActiveProcesses == 0;
    } else {
     Fields(p, "mode", "deadlineQpc");
     Need(normalControlFencedQpc > 0, "EMERGENCY_NOT_FENCED");
     Need(ProfileCounts["pgctl-stop"] == 0, "NORMAL_STOP_AFTER_FENCE");
     bool emergencyExitedClean = false;
     foreach (var kv in Leases) {
      if (kv.Value.ProfileId == "emergency-stop") {
       uint emCode; long emObs;
       if (kv.Value.TryExit(out emCode, out emObs) && emCode == 0) { emergencyExitedClean = true; break; }
      }
     }
     Need(emergencyExitedClean, "EMERGENCY_STOP_NOT_EXITED");
     bool pgExitedBeforeFallback = pgLease.AdoptedPostgresExited();
     bool jobEmptyBeforeFallback = pgLease.Accounting().ActiveProcesses == 0;
     if (!pgExitedBeforeFallback || !jobEmptyBeforeFallback) {
      fallbackJobTerminated = true;
      if (Stopwatch.GetTimestamp() < dl) pgLease.StopUntil(dl);
     }
    }

    // Truthful post-stop filesystem, port, and held-process checks (never delete postmaster.pid to manufacture success).
    bool pidAbsent = !File.Exists(Path.Combine(OwnedDataDir, "postmaster.pid"));
    bool portFree = IsPortFree(OwnedPort);
    bool pgExited = pgLease.AdoptedPostgresExited();
    bool pgJobEmpty = pgLease.Accounting().ActiveProcesses == 0;
    bool normalClean = mode == "normal" ? (normalShutdownInvoked && normalShutdownExitCode is int && (int)normalShutdownExitCode == 0 && stopJobEmpty) : !normalShutdownInvoked;
    bool stopped = normalClean && !fallbackJobTerminated && pidAbsent && portFree && pgExited && pgJobEmpty;
    return O("mode", mode, "normalShutdownInvoked", normalShutdownInvoked, "normalShutdownExitCode", normalShutdownExitCode, "normalStopLaunchKey", normalStopLaunchKeyOut, "normalStopIdentity", normalStopIdentityOut, "fallbackJobTerminated", fallbackJobTerminated, "markerVerified", true, "markerFileId", stopMarkerFileId, "ownerSha256", stopMarkerSha, "stopped", stopped, "pidFileAbsent", pidAbsent, "listenerAbsent", portFree, "postmasterExited", pgExited, "observedQpc", T(Stopwatch.GetTimestamp()));
   }

   if (op == "fence") { Fields(p, "deadlineQpc"); Deadline(p); Need(commandsFencedQpc == 0, "FENCE_ONCE"); commandsFencedQpc = Stopwatch.GetTimestamp(); return O("commandsFencedQpc", T(commandsFencedQpc)); }
   if (op == "bootstrap-evidence") { Fields(p, "deadlineQpc"); Deadline(p); Need(commandsFencedQpc > 0, "FENCE_REQUIRED"); foreach (var x in Registry.Snapshot()) Need(x.Accounting().ActiveProcesses == 0, "CHILD_NOT_EMPTY"); return O("admission", bootstrapEvidence.Admission(CoverageHash, PlanHash, Context, Broker), "job", bootstrapEvidence.Snapshot(CoverageHash), "commandsFencedQpc", T(commandsFencedQpc), "outerInspectionComplete", true, "unknownOuterJobs", 0); }
   if (op == "shutdown") { Fields(p, "deadlineQpc"); Deadline(p); if (commandsFencedQpc == 0) commandsFencedQpc = Stopwatch.GetTimestamp(); foreach (var x in Registry.Snapshot()) x.DisposeUntil(L(p, "deadlineQpc")); foreach (var x in Registry.Snapshot()) Need(x.HandlesClosed, "CLEANUP_FAULT"); return O("handlesClosed", true); }

   string key = S(p, "launchKey"); Need(System.Text.RegularExpressions.Regex.IsMatch(key, "^[a-z0-9][a-z0-9-]{0,127}$"), "LAUNCH_KEY");
   long deadline = Deadline(p);
   if (op == "create") {
    Need(commandsFencedQpc == 0, "FENCED");
    Fields(p, "launchKey", "profile", "deadlineQpc");
    string id = S(p, "profile");
    Need(Array.IndexOf(new string[] { "initdb", "pgctl-start", "pgctl-stop", "createdb", "power-helper", "emergency-stop", "safety-control" }, id) >= 0 && !Leases.ContainsKey(key), "FIXED_PROFILE");
    if (id == "emergency-stop") Need(normalControlFencedQpc > 0, "EMERGENCY_FENCE_REQUIRED");
    if (id == "pgctl-start") Need(normalControlFencedQpc == 0, "NORMAL_CONTROL_FENCED");
    if (id == "pgctl-stop") Need(normalControlFencedQpc == 0 && AdoptedPostgres != null && lockedCutoffQpc > 0, "NORMAL_STOP_PREREQ");
    Need(ProfileCounts[id] < ProfileLimits[id], "PROFILE_EXHAUSTED");
    ProfileCounts[id]++;
    string childNonce = Hash(Encoding.UTF8.GetBytes(Nonce + ":" + key));
    var h = HeldLaunch.CreateSuspended(Registry, Profiles[id], childNonce, "lease-" + childNonce, "job-" + childNonce, deadline);
    Leases.Add(key, h);
    return O("identity", Identity(h), "parent", Broker, "creationTimeJobList", true, "suspended", true, "restrictedInheritance", true, "breakaway", false);
   }

   Need(Leases.ContainsKey(key), "LEASE");
   var held = Leases[key];
   if (op == "descendant-page") {
    Fields(p, "launchKey", "deadlineQpc", "offset", "max");
    int offset = I(p,"offset"), max = I(p,"max"); Need(offset >= 0 && max >= 1 && max <= 8, "DESCENDANT_PAGE");
    object[] rows;
    try { rows = held.SealDescendants(deadline); }
    catch (Exception failure) { return O("format", "pgcpu1-held-descendant-invalid-v2", "context", Context, "launchKey", key, "reason", failure.Message, "complete", false, "physicalQualified", false); }
    Need(offset <= rows.Length, "DESCENDANT_OFFSET");
    var page = new List<object>(); int pageBytes = 0; for (int i = offset; i < Math.Min(rows.Length, offset + max); i++) { int rowBytes = Encoding.UTF8.GetByteCount(Canon(rows[i])); Need(rowBytes <= 8192, "DESCENDANT_ROW_BUDGET"); if (page.Count > 0 && pageBytes + rowBytes > 10000) break; page.Add(rows[i]); pageBytes += rowBytes; }
    var a = held.Accounting();
    return O("format","pgcpu1-held-descendant-page-v1","context",Context,"planSha256",PlanHash,"policySha256",CoverageHash,"launchKey",key,"rootIdentity",Identity(held),"containerId",held.ContainerId,"armedBeforeCreation",held.ProfileId != "power-helper","sealed",true,"totalProcesses",a.TotalProcesses,"activeProcesses",a.ActiveProcesses,"capturedDescendants",rows.Length,"offset",offset,"records",page.ToArray(),"next",offset + page.Count,"done",offset + page.Count == rows.Length,"complete",false,"physicalQualified",false);
   }
   if (op == "identity") { Fields(p, "launchKey", "deadlineQpc"); return Identity(held); }
   if (op == "resume") { Need(commandsFencedQpc == 0, "FENCED"); Fields(p, "launchKey", "deadlineQpc", "identity", "ownershipReady"); var identity = D(p["identity"]); Need(Canon(identity) == Canon(Identity(held)) && p["ownershipReady"] is bool && (bool)p["ownershipReady"], "OWNERSHIP_BINDING"); long commit = held.ResumeOnce(held.Nonce, held.LeaseId, held.Pid, held.Birth, true, deadline); return O("previousSuspendCount", 1, "commitQpc", T(commit)); }
   if (op == "poll") { Fields(p, "launchKey", "deadlineQpc"); uint code; long observed; bool exited = held.TryExit(out code, out observed); return O("identity", Identity(held), "heldHandleSignaled", exited, "exitCode", code, "exitObservedQpc", T(observed)); }
   if (op == "power-output") { Fields(p, "launchKey", "maxBytes", "deadlineQpc"); Need(held.ProfileId == "power-helper", "POWER_PROFILE_ONLY"); int maxBytes = I(p, "maxBytes"); string stdoutText, stderrText; held.ReadHeldOutput(maxBytes, deadline, out stdoutText, out stderrText); return O("identity", Identity(held), "stdout", stdoutText, "stderr", stderrText, "bytes", Encoding.UTF8.GetByteCount(stdoutText) + Encoding.UTF8.GetByteCount(stderrText), "truncated", false, "observedQpc", T(Stopwatch.GetTimestamp())); }
   if (op == "verify-helper-job") { Fields(p, "launchKey", "deadlineQpc"); Need(held.ProfileId == "power-helper", "POWER_PROFILE_ONLY"); var proof = held.VerifyHelperJob(deadline); proof.Add("identity", Identity(held)); return proof; }
   if (op == "job-evidence") { Fields(p, "launchKey", "deadlineQpc"); return held.LimitEvidence(CoverageHash); }
   if (op == "accounting") { Fields(p, "launchKey", "deadlineQpc"); var a = held.Accounting(); return O("containerId", held.ContainerId, "totalProcesses", a.TotalProcesses, "activeProcesses", a.ActiveProcesses, "totalTerminatedProcesses", a.TotalTerminatedProcesses, "limitEvidencePending", true); }
   if (op == "terminate") { Fields(p, "launchKey", "deadlineQpc"); return O("empty", held.StopUntil(deadline)); }
   if (op == "release") { Fields(p, "launchKey", "deadlineQpc"); held.DisposeUntil(deadline); return O("handlesClosed", held.HandlesClosed, "faults", held.CleanupFaults); }
   throw new InvalidOperationException("PGCPU1_HOST_OPERATION");
  }

  public static int Main(string[] args) {
   PipeIn = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false, true), false, 4096); PipeOut = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false, true), 4096);
   try {
    Need(args.Length == 0 && Environment.OSVersion.Platform == PlatformID.Win32NT && IntPtr.Size == 8 && GetFileType(GetStdHandle(-10)) == 3 && GetFileType(GetStdHandle(-11)) == 3, "PRIVATE_PIPE");
    Bootstrap(Read());
    for (;;) {
     var m = Read(); Need(m != null, "PARENT_EOF");
     Fields(m, "format", "context", "nonce", "id", "op", "payload");
     Need(S(m, "format") == "pgcpu1-acquisition-rpc-v1" && Canon(D(m["context"])) == Canon(Context) && S(m, "nonce") == Nonce && Convert.ToInt64(m["id"], CultureInfo.InvariantCulture) == serial + 1 && serial < RpcTotalLimit && (CleanupOperation(S(m, "op")) || serial < RpcNormalLimit), "ENVELOPE");
     Need(m["id"] is int || m["id"] is long, "ID_TYPE");
     serial++; string op = S(m, "op"); var payload = D(m["payload"]);
     if (payload.ContainsKey("deadlineQpc")) Interlocked.Exchange(ref operationStop, Deadline(payload));
     object result;
     try { result = Execute(op, payload); Emit(serial, op, result); }
     finally { if (op != "shutdown") Interlocked.Exchange(ref operationStop, 0); }
     if (op == "shutdown") return 0;
    }
   } catch { return 2; }
   finally {
    long finalCutoff = lockedCutoffQpc > 0 ? lockedCutoffQpc : (Interlocked.Read(ref operationStop) > 0 ? Interlocked.Read(ref operationStop) : Math.Min(Interlocked.Read(ref hardStop), Stopwatch.GetTimestamp() + 5 * Stopwatch.Frequency));
    foreach (var x in Registry.Snapshot()) if (x.BoundCleanupCutoff > 0) finalCutoff = Math.Min(finalCutoff, x.BoundCleanupCutoff);
    foreach (var x in Registry.Snapshot()) { try { x.DisposeUntil(finalCutoff); } catch { } }
    finishing = true;
    if (ownerWatch != null && !ownerWatch.Join(50)) ExitProcess(75);
    if (owner != IntPtr.Zero) LaunchNative.CloseHandle(owner);
   }
  }

  [DllImport("kernel32.dll", ExactSpelling = true)] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern IntPtr GetStdHandle(int kind);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern uint GetFileType(IntPtr handle);
  [DllImport("kernel32.dll", EntryPoint = "QueryInformationJobObject", ExactSpelling = true, SetLastError = true)] static extern bool QueryOuterLimits(IntPtr job, int cls, out LaunchNative.ExtendedLimits value, uint size, out uint length);
  [DllImport("kernel32.dll", ExactSpelling = true)] static extern void ExitProcess(uint code);
 }
}
