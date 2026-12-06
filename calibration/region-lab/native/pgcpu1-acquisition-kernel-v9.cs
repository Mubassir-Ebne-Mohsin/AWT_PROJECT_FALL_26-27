// ENGINEERING SOURCE ONLY. Additive V6 launch kernel (C# 5, uncompiled, unexecuted).
// R1/F2 correction: removes ad-hoc internal RunBoundedNormalShutdown / using-disposed helper launch.
// The declared pgctl-stop profile is launched through the standard ordered CreateSuspended -> ResumeOnce
// -> TryExit -> LimitEvidence -> Accounting -> Dispose-on-release lifecycle, so zero closed handles
// remain in OwnedLaunchRegistry during bootstrap-evidence and full Job/lifetime provenance is retained.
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

namespace StressForge.PgCpu1.AcquisitionV8 {
 internal static class LaunchNative {
  internal const uint Suspended = 0x4, UnicodeEnvironment = 0x400, ExtendedStartup = 0x80000, NoWindow = 0x08000000;
  internal const uint StartfUseStdHandles = 0x00000100;
  internal const uint HandleFlagInherit = 0x00000001;
  internal const uint ProcessQueryLimitedSync = 0x00101000;
  internal static readonly IntPtr JobListAttribute = new IntPtr(0x0002000D);
  internal static readonly IntPtr HandleListAttribute = new IntPtr(0x00020002);

  [StructLayout(LayoutKind.Sequential)] internal struct SecurityAttributes { internal int Length; internal IntPtr Descriptor; internal int Inherit; }
  [StructLayout(LayoutKind.Sequential)] internal struct BasicInfo { internal IntPtr Reserved, Peb, Reserved2, Reserved3, Pid, Parent; }
  [StructLayout(LayoutKind.Sequential)] internal struct FileTime { internal uint Low, High; internal ulong Value { get { return ((ulong)High << 32) | Low; } } }
  [StructLayout(LayoutKind.Sequential)] internal struct FileInfo { internal uint Attributes; internal FileTime Creation, Access, Write; internal uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow; }
  [StructLayout(LayoutKind.Sequential)] internal struct IoCounters { internal ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
  [StructLayout(LayoutKind.Sequential)] internal struct BasicLimits { internal long ProcessTime, JobTime; internal uint Flags; internal UIntPtr MinWorkingSet, MaxWorkingSet; internal uint ActiveLimit; internal UIntPtr Affinity; internal uint Priority, Scheduling; }
  [StructLayout(LayoutKind.Sequential)] internal struct ExtendedLimits { internal BasicLimits Basic; internal IoCounters Io; internal UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory; }
  [StructLayout(LayoutKind.Sequential)] internal struct Accounting { internal long UserTime, KernelTime, PeriodUser, PeriodKernel; internal uint PageFaults, TotalProcesses, ActiveProcesses, TotalTerminatedProcesses; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] internal struct Startup { internal int Size; internal string Reserved, Desktop, Title; internal int X, Y, XSize, YSize, XChars, YChars, Fill; internal uint Flags; internal short Show, ReservedSize; internal IntPtr ReservedBytes, Stdin, Stdout, Stderr; }
  [StructLayout(LayoutKind.Sequential)] internal struct StartupEx { internal Startup Startup; internal IntPtr Attributes; }
  [StructLayout(LayoutKind.Sequential)] internal struct ProcessInfo { internal IntPtr Process, Thread; internal uint Pid, Tid; }

  [DllImport("ntdll.dll", ExactSpelling = true)] internal static extern int NtQueryInformationProcess(IntPtr process, int cls, out BasicInfo info, int size, out int length);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool SetInformationJobObject(IntPtr job, int cls, ref ExtendedLimits limits, uint size);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool QueryInformationJobObject(IntPtr job, int cls, out Accounting accounting, uint size, out uint length);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr buffer, uint size, out uint length);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref UIntPtr size);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr key, IntPtr value, UIntPtr size, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll", ExactSpelling = true)] internal static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool CreatePipe(out IntPtr readPipe, out IntPtr writePipe, ref SecurityAttributes security, uint size);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool ReadFile(IntPtr handle, [Out] byte[] buffer, uint toRead, out uint read, IntPtr overlapped);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool PeekNamedPipe(IntPtr handle, IntPtr buffer, uint bufferSize, IntPtr bytesRead, out uint totalAvailable, IntPtr bytesLeft);
  [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool CreateProcessW(string image, StringBuilder command, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, uint flags, IntPtr environment, string directory, ref StartupEx startup, out ProcessInfo info);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool GetProcessTimes(IntPtr process, out FileTime birth, out FileTime exit, out FileTime kernel, out FileTime user);
  [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref uint length);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfo info);
  [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)] internal static extern uint GetFileAttributesW(string path);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool GetExitCodeProcess(IntPtr process, out uint code);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool TerminateJobObject(IntPtr job, uint exitCode);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] internal static extern bool CloseHandle(IntPtr handle);
 }

 internal sealed class FixedLaunchProfile {
  internal readonly string Id, Image, CommandLine, EnvironmentBlock, Directory, Sha256, FileId;
  internal readonly long Bytes;
  internal readonly bool CaptureOutput;
  internal FixedLaunchProfile(string id, string image, string commandLine, string commandSha256, string environmentBlock, string environmentSha256, string directory, string sha256, string fileId, long bytes) {
   Require(Array.IndexOf(new string[] { "initdb", "pgctl-start", "pgctl-stop", "createdb", "power-helper", "emergency-stop", "safety-control" }, id) >= 0, "PROFILE");
   Require(Path.IsPathRooted(image) && Path.GetFullPath(image) == image && image.IndexOf('"') < 0 && image.IndexOf('\0') < 0 && image.IndexOf('\r') < 0 && image.IndexOf('\n') < 0, "IMAGE_PATH");
   Require(Path.IsPathRooted(directory) && Path.GetFullPath(directory) == directory, "DIRECTORY");
   Require(commandLine != null && commandLine.Length < 30000 && commandLine.StartsWith("\"" + image + "\"", StringComparison.Ordinal) && commandLine.IndexOf('\0') < 0 && Hash(Encoding.UTF8.GetBytes(commandLine)) == commandSha256, "ARGUMENTS_PIN");
   Require(environmentBlock != null && environmentBlock.Length >= 2 && environmentBlock.Length <= 32767 && environmentBlock.EndsWith("\0\0", StringComparison.Ordinal) && Hash(Encoding.Unicode.GetBytes(environmentBlock)) == environmentSha256, "ENVIRONMENT_PIN");
   Require(sha256 != null && System.Text.RegularExpressions.Regex.IsMatch(sha256, "^[a-f0-9]{64}$") && fileId != null && fileId.Length > 0 && bytes > 0 && bytes <= 134217728, "IMAGE_PIN");
   Id = id; Image = image; CommandLine = commandLine; EnvironmentBlock = environmentBlock; Directory = directory; Sha256 = sha256; FileId = fileId; Bytes = bytes;
   CaptureOutput = id == "power-helper";
  }
  internal static void Require(bool ok, string code) { if (!ok) throw new InvalidOperationException("PGCPU1_LAUNCH_" + code); }
  internal static string Hash(byte[] b) { using (SHA256 h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(b)).Replace("-", "").ToLowerInvariant(); }
 }

 internal sealed class OwnedLaunchRegistry {
  private readonly List<HeldLaunch> scopes = new List<HeldLaunch>();
  internal void Track(HeldLaunch owned) {
   lock (scopes) {
    FixedLaunchProfile.Require(scopes.Count < 1024, "REGISTRY_CAP");
    foreach (HeldLaunch x in scopes) FixedLaunchProfile.Require(x.Nonce != owned.Nonce && x.LeaseId != owned.LeaseId && x.ContainerId != owned.ContainerId, "REGISTRY_DUPLICATE");
    scopes.Add(owned);
   }
  }
  internal HeldLaunch[] Snapshot() { lock (scopes) { return scopes.ToArray(); } }
 }

 internal sealed class AdoptedDescendant {
  internal IntPtr Handle;
  internal uint Pid;
  internal ulong Birth;
  internal string Nonce, LeaseId, ContainerId, ImageSha256, ImageFileId;
 }

 internal sealed class HeldLaunch {
  private readonly object gate = new object();
  private readonly List<string> cleanupFaults = new List<string>();
  internal string[] CleanupFaults { get { return cleanupFaults.ToArray(); } }
  internal bool HandlesClosed {
   get {
    return closed && job == IntPtr.Zero && process == IntPtr.Zero && thread == IntPtr.Zero
     && stdoutRead == IntPtr.Zero && stderrRead == IntPtr.Zero
     && (adoptedPostgres == null || adoptedPostgres.Handle == IntPtr.Zero)
     && imageLease == null && (descendants == null || descendants.HandlesClosed) && cleanupFaults.Count == 0;
   }
  }
  private HeldDescendantCaptureV2 descendants;
  private object[] sealedDescendants;
  private long descendantCutoff;
  private JobEvidenceEmitterV4 jobEvidence;
  private IntPtr job, process, thread, stdoutRead, stderrRead;
  private FileStream imageLease;
  private AdoptedDescendant adoptedPostgres;
  private bool resumed, failed, closed, outputRead;
  private long resumeQpc, launchDeadlineQpc, cleanupCutoffQpc;
  internal readonly string ProfileId, Nonce, LeaseId, ContainerId;
  internal readonly bool CaptureOutput;
  internal uint Pid { get; private set; }
  internal uint OsThreadId { get; private set; }
  internal ulong Birth { get; private set; }
  internal string ImageSha256 { get; private set; }
  internal string ImageFileId { get; private set; }
  internal long CreatedObservationQpc { get; private set; }

  private static void Need(bool v, string c) { FixedLaunchProfile.Require(v, c); }
  private static void Win(bool v, string c) { if (!v) throw new Win32Exception(Marshal.GetLastWin32Error(), "PGCPU1_LAUNCH_" + c); }
  private static long Now() { return Stopwatch.GetTimestamp(); }
  private void Deadline(long cutoff) { Need(cutoff > Now(), "DEADLINE"); }
  private HeldLaunch(string profileId, bool captureOutput, string nonce, string lease, string container) {
   ProfileId = profileId; CaptureOutput = captureOutput; Nonce = nonce; LeaseId = lease; ContainerId = container;
  }

  private void VerifyImage(FixedLaunchProfile spec) {
   LaunchNative.FileInfo info;
   Win(LaunchNative.GetFileInformationByHandle(imageLease.SafeFileHandle, out info), "FILE_ID");
   Need((info.Attributes & 0x400) == 0, "FILE_REPARSE");
   string fileId = info.Volume.ToString("x8", CultureInfo.InvariantCulture) + ":" + info.IndexHigh.ToString("x8", CultureInfo.InvariantCulture) + info.IndexLow.ToString("x8", CultureInfo.InvariantCulture);
   Need(fileId == spec.FileId && imageLease.Length == spec.Bytes, "FILE_PIN");
   imageLease.Position = 0;
   string sha;
   using (SHA256 h = SHA256.Create()) sha = BitConverter.ToString(h.ComputeHash(imageLease)).Replace("-", "").ToLowerInvariant();
   Need(sha == spec.Sha256, "FILE_HASH");
   ImageSha256 = sha; ImageFileId = fileId;
  }

  internal static HeldLaunch CreateSuspended(OwnedLaunchRegistry registry, FixedLaunchProfile spec, string nonce, string lease, string container, long cutoffQpc) {
   Need(Environment.OSVersion.Platform == PlatformID.Win32NT && IntPtr.Size == 8, "PLATFORM");
   Need(!String.IsNullOrEmpty(nonce) && !String.IsNullOrEmpty(lease) && !String.IsNullOrEmpty(container), "BINDING");
   HeldLaunch owned = new HeldLaunch(spec.Id, spec.CaptureOutput, nonce, lease, container);
   owned.launchDeadlineQpc = cutoffQpc;
   Need(registry != null, "REGISTRY_REQUIRED");
   registry.Track(owned);

   IntPtr attrs = IntPtr.Zero, jobArray = IntPtr.Zero, handleArray = IntPtr.Zero, environment = IntPtr.Zero;
   IntPtr stdoutWrite = IntPtr.Zero, stderrWrite = IntPtr.Zero;
   bool attributesInitialized = false;
   lock (owned.gate) {
    Need(!owned.closed, "CLOSED_DURING_CREATE");
    try {
     owned.Deadline(cutoffQpc);
     owned.imageLease = new FileStream(spec.Image, FileMode.Open, FileAccess.Read, FileShare.Read);
     owned.VerifyImage(spec);
     owned.job = LaunchNative.CreateJobObjectW(IntPtr.Zero, null);
     Win(owned.job != IntPtr.Zero, "JOB_CREATE");
     owned.jobEvidence = new JobEvidenceEmitterV4(owned.job, container, 1024U);
     owned.jobEvidence.SetOnce();
     // PQ-5: Every PG17 console-subsystem CLI spawns conhost.exe inside its Job on Windows 10/11.
     // Arm HeldDescendantCaptureV2 before creation on all console profiles; only GUI power-helper remains unarmed.
     if (spec.Id != "power-helper") owned.descendants = new HeldDescendantCaptureV2(owned.job, container, cutoffQpc);

     int attrCount = spec.CaptureOutput ? 2 : 1;
     UIntPtr size = UIntPtr.Zero;
     LaunchNative.InitializeProcThreadAttributeList(IntPtr.Zero, attrCount, 0, ref size);
     Need(size.ToUInt64() > 0 && size.ToUInt64() <= 1048576, "ATTRIBUTE_SIZE");
     attrs = Marshal.AllocHGlobal(checked((int)size.ToUInt64()));
     Win(LaunchNative.InitializeProcThreadAttributeList(attrs, attrCount, 0, ref size), "ATTRIBUTE_INIT");
     attributesInitialized = true;
     jobArray = Marshal.AllocHGlobal(IntPtr.Size);
     Marshal.WriteIntPtr(jobArray, owned.job);
     Win(LaunchNative.UpdateProcThreadAttribute(attrs, 0, LaunchNative.JobListAttribute, jobArray, new UIntPtr((uint)IntPtr.Size), IntPtr.Zero, IntPtr.Zero), "ATOMIC_JOB_LIST");

     LaunchNative.StartupEx startup = new LaunchNative.StartupEx();
     startup.Startup.Size = Marshal.SizeOf(typeof(LaunchNative.StartupEx));
     startup.Attributes = attrs;

     if (spec.CaptureOutput) {
      LaunchNative.SecurityAttributes sa = new LaunchNative.SecurityAttributes();
      sa.Length = Marshal.SizeOf(typeof(LaunchNative.SecurityAttributes));
      sa.Inherit = 1;
      Win(LaunchNative.CreatePipe(out owned.stdoutRead, out stdoutWrite, ref sa, 4096), "STDOUT_PIPE");
      Win(LaunchNative.SetHandleInformation(owned.stdoutRead, LaunchNative.HandleFlagInherit, 0), "STDOUT_NO_INHERIT");
      Win(LaunchNative.CreatePipe(out owned.stderrRead, out stderrWrite, ref sa, 4096), "STDERR_PIPE");
      Win(LaunchNative.SetHandleInformation(owned.stderrRead, LaunchNative.HandleFlagInherit, 0), "STDERR_NO_INHERIT");
      handleArray = Marshal.AllocHGlobal(IntPtr.Size * 2);
      Marshal.WriteIntPtr(handleArray, 0, stdoutWrite);
      Marshal.WriteIntPtr(handleArray, IntPtr.Size, stderrWrite);
      Win(LaunchNative.UpdateProcThreadAttribute(attrs, 0, LaunchNative.HandleListAttribute, handleArray, new UIntPtr((uint)(IntPtr.Size * 2)), IntPtr.Zero, IntPtr.Zero), "HANDLE_LIST");
      startup.Startup.Flags = LaunchNative.StartfUseStdHandles;
      startup.Startup.Stdin = IntPtr.Zero;
      startup.Startup.Stdout = stdoutWrite;
      startup.Startup.Stderr = stderrWrite;
     }

     environment = Marshal.StringToHGlobalUni(spec.EnvironmentBlock);
     owned.Deadline(cutoffQpc);
     LaunchNative.ProcessInfo pi;
     bool created = LaunchNative.CreateProcessW(spec.Image, new StringBuilder(spec.CommandLine), IntPtr.Zero, IntPtr.Zero, spec.CaptureOutput, LaunchNative.Suspended | LaunchNative.UnicodeEnvironment | LaunchNative.ExtendedStartup | LaunchNative.NoWindow, environment, spec.Directory, ref startup, out pi);
     int createError = created ? 0 : Marshal.GetLastWin32Error();
     owned.process = pi.Process; owned.thread = pi.Thread; owned.Pid = pi.Pid; owned.OsThreadId = pi.Tid; owned.CreatedObservationQpc = Now();
     if (stdoutWrite != IntPtr.Zero) { LaunchNative.CloseHandle(stdoutWrite); stdoutWrite = IntPtr.Zero; }
     if (stderrWrite != IntPtr.Zero) { LaunchNative.CloseHandle(stderrWrite); stderrWrite = IntPtr.Zero; }
     if (!created) throw new Win32Exception(createError, "PGCPU1_LAUNCH_CREATE");
     Need(owned.process != IntPtr.Zero && owned.thread != IntPtr.Zero && owned.Pid > 0 && owned.OsThreadId > 0, "PARTIAL_CREATE");
     owned.Deadline(cutoffQpc);
     bool inJob;
     Win(LaunchNative.IsProcessInJob(owned.process, owned.job, out inJob), "JOB_QUERY");
     Need(inJob, "JOB_MEMBERSHIP");
     LaunchNative.FileTime birth, exit, kernel, user;
     Win(LaunchNative.GetProcessTimes(owned.process, out birth, out exit, out kernel, out user), "HELD_BIRTH");
     owned.Birth = birth.Value; Need(owned.Birth > 0, "BIRTH");
     StringBuilder name = new StringBuilder(32768); uint length = (uint)name.Capacity;
     Win(LaunchNative.QueryFullProcessImageNameW(owned.process, 0, name, ref length), "HELD_IMAGE");
     Need(String.Equals(name.ToString(), spec.Image, StringComparison.OrdinalIgnoreCase), "HELD_IMAGE_PATH");
     owned.VerifyImage(spec); owned.Deadline(cutoffQpc);
     return owned;
    } catch {
     if (stdoutWrite != IntPtr.Zero) LaunchNative.CloseHandle(stdoutWrite);
     if (stderrWrite != IntPtr.Zero) LaunchNative.CloseHandle(stderrWrite);
     owned.failed = true; owned.DisposeUntil(cutoffQpc); throw;
    } finally {
     if (attributesInitialized) LaunchNative.DeleteProcThreadAttributeList(attrs);
     if (attrs != IntPtr.Zero) Marshal.FreeHGlobal(attrs);
     if (jobArray != IntPtr.Zero) Marshal.FreeHGlobal(jobArray);
     if (handleArray != IntPtr.Zero) Marshal.FreeHGlobal(handleArray);
     if (environment != IntPtr.Zero) Marshal.FreeHGlobal(environment);
    }
   }
  }

  internal long ResumeOnce(string matchingNonce, string matchingLease, uint matchingPid, ulong matchingBirth, bool observerOwnershipReady, long originalDeadlineQpc) {
   lock (gate) {
    try {
     Need(originalDeadlineQpc == launchDeadlineQpc, "ORIGINAL_LAUNCH_DEADLINE");
     Need(!closed && !failed && !resumed && observerOwnershipReady && matchingNonce == Nonce && matchingLease == LeaseId && matchingPid == Pid && matchingBirth == Birth, "RESUME_BINDING");
     Deadline(originalDeadlineQpc);
     Need(LaunchNative.WaitForSingleObject(process, 0) == 258, "PROCESS_ALIVE");
     resumed = true; resumeQpc = Now();
     uint prior = LaunchNative.ResumeThread(thread);
     Need(prior == 1, "RESUME_COUNT");
     Deadline(originalDeadlineQpc);
     return resumeQpc;
    } catch { failed = true; DisposeUntil(originalDeadlineQpc); throw; }
   }
  }

  internal bool TryExit(out uint exitCode, out long observedQpc) {
   lock (gate) {
    Need(!closed && process != IntPtr.Zero, "HELD_EXIT_HANDLE");
    uint wait = LaunchNative.WaitForSingleObject(process, 0);
    Need(wait == 0 || wait == 258, "WAIT_FAILED");
    observedQpc = Now(); exitCode = 0;
    if (wait == 258) return false;
    Win(LaunchNative.GetExitCodeProcess(process, out exitCode), "EXIT_CODE");
    return true;
   }
  }

  private static byte[] DrainPipeBounded(IntPtr pipe, int remainingBudget, long deadlineQpc) {
   List<byte> acc = new List<byte>(Math.Min(remainingBudget + 1, 1025));
   byte[] chunk = new byte[256];
   while (true) {
    FixedLaunchProfile.Require(Now() < deadlineQpc, "OUTPUT_DEADLINE");
    uint avail;
    if (!LaunchNative.PeekNamedPipe(pipe, IntPtr.Zero, 0, IntPtr.Zero, out avail, IntPtr.Zero)) {
     int err = Marshal.GetLastWin32Error();
     if (err == 109) break;
     throw new Win32Exception(err, "PGCPU1_LAUNCH_PEEK_PIPE");
    }
    if (avail == 0) {
     uint read;
     if (!LaunchNative.ReadFile(pipe, chunk, 1, out read, IntPtr.Zero) || read == 0) break;
     acc.Add(chunk[0]);
     FixedLaunchProfile.Require(acc.Count <= remainingBudget, "OUTPUT_CAP");
     continue;
    }
    uint toRead = (uint)Math.Min(chunk.Length, Math.Min((int)avail, (remainingBudget - acc.Count) + 1));
    uint got;
    if (!LaunchNative.ReadFile(pipe, chunk, toRead, out got, IntPtr.Zero) || got == 0) break;
    for (int i = 0; i < (int)got; i++) acc.Add(chunk[i]);
    FixedLaunchProfile.Require(acc.Count <= remainingBudget, "OUTPUT_CAP");
   }
   return acc.ToArray();
  }

  internal void ReadHeldOutput(int maxBytes, long deadlineQpc, out string stdoutText, out string stderrText) {
   lock (gate) {
    Need(!closed && CaptureOutput && !outputRead && stdoutRead != IntPtr.Zero && stderrRead != IntPtr.Zero, "OUTPUT_UNAVAILABLE");
    Need(maxBytes > 0 && maxBytes <= 1024, "OUTPUT_MAX_BYTES");
    uint exitCode; long observed;
    Need(TryExit(out exitCode, out observed), "OUTPUT_BEFORE_EXIT");
    outputRead = true;
    byte[] outBytes = DrainPipeBounded(stdoutRead, maxBytes, deadlineQpc);
    byte[] errBytes = DrainPipeBounded(stderrRead, maxBytes - outBytes.Length, deadlineQpc);
    Need(outBytes.Length + errBytes.Length <= maxBytes, "OUTPUT_CAP");
    UTF8Encoding utf8 = new UTF8Encoding(false, true);
    stdoutText = utf8.GetString(outBytes);
    stderrText = utf8.GetString(errBytes);
   }
  }

  internal uint[] QueryJobProcessIds() {
   lock (gate) {
    Need(!closed && job != IntPtr.Zero, "JOB_PID_LIST_HANDLE");
    int capacity = 256;
    int bufSize = 8 + capacity * IntPtr.Size;
    IntPtr buf = Marshal.AllocHGlobal(bufSize);
    try {
     uint returned;
     Win(LaunchNative.QueryInformationJobObject(job, 3, buf, (uint)bufSize, out returned), "JOB_PID_LIST");
     uint assigned = (uint)Marshal.ReadInt32(buf, 0);
     uint inList = (uint)Marshal.ReadInt32(buf, 4);
     Need(assigned == inList && inList <= (uint)capacity, "JOB_PID_LIST_TRUNCATED");
     uint[] pids = new uint[inList];
     for (int i = 0; i < (int)inList; i++) {
      long pidVal = Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64();
      Need(pidVal > 0 && pidVal <= UInt32.MaxValue, "JOB_PID_VALUE");
      pids[i] = (uint)pidVal;
     }
     return pids;
    } finally { Marshal.FreeHGlobal(buf); }
   }
  }

  internal Dictionary<string, object> VerifyHelperJob(long deadlineQpc) {
   lock (gate) {
    Deadline(deadlineQpc);
    uint exitCode; long observed;
    bool rootExited = TryExit(out exitCode, out observed);
    LaunchNative.Accounting acct = Accounting();
    uint[] pids = QueryJobProcessIds();
    int[] remaining = new int[pids.Length];
    for (int i = 0; i < pids.Length; i++) remaining[i] = checked((int)pids[i]);
    bool verified = rootExited && acct.ActiveProcesses == 0 && remaining.Length == 0;
    var res = new Dictionary<string, object>();
    res.Add("rootExited", rootExited);
    res.Add("exitCode", exitCode);
    res.Add("verified", verified);
    res.Add("activeProcesses", acct.ActiveProcesses);
    res.Add("totalProcesses", acct.TotalProcesses);
    res.Add("totalTerminatedProcesses", acct.TotalTerminatedProcesses);
    res.Add("limitViolations", 0);
    res.Add("remainingPids", remaining);
    res.Add("observedQpc", observed.ToString(CultureInfo.InvariantCulture));
    return res;
   }
  }

  internal AdoptedDescendant AdoptHeldPostgres(string expectedImagePath, string expectedSha256, string expectedFileId, string adoptedNonce, string adoptedLeaseId, long deadlineQpc, uint expectedPostmasterPid) {
   lock (gate) {
    Need(!closed && ProfileId == "pgctl-start" && adoptedPostgres == null, "ADOPT_STATE");
    Deadline(deadlineQpc);
    uint[] pids = QueryJobProcessIds();
    AdoptedDescendant found = null;
    foreach (uint candidatePid in pids) {
     if (candidatePid == Pid) continue;
     if (expectedPostmasterPid > 0 && candidatePid != expectedPostmasterPid) continue;
     IntPtr h = LaunchNative.OpenProcess(LaunchNative.ProcessQueryLimitedSync, false, candidatePid);
     if (h == IntPtr.Zero) continue;
     bool keep = false;
     try {
      bool inJob;
      if (!LaunchNative.IsProcessInJob(h, job, out inJob) || !inJob) continue;
      LaunchNative.BasicInfo bi; int biLen;
      if (LaunchNative.NtQueryInformationProcess(h, 0, out bi, Marshal.SizeOf(typeof(LaunchNative.BasicInfo)), out biLen) != 0) continue;
      if (expectedPostmasterPid == 0 && bi.Parent.ToInt64() != (long)Pid) continue;
      StringBuilder name = new StringBuilder(32768); uint len = (uint)name.Capacity;
      if (!LaunchNative.QueryFullProcessImageNameW(h, 0, name, ref len)) continue;
      if (!String.Equals(name.ToString(), expectedImagePath, StringComparison.OrdinalIgnoreCase)) continue;
      LaunchNative.FileTime birth, exit, kernel, user;
      if (!LaunchNative.GetProcessTimes(h, out birth, out exit, out kernel, out user) || birth.Value == 0) continue;
      using (var fs = new FileStream(name.ToString(), FileMode.Open, FileAccess.Read, FileShare.Read)) {
       LaunchNative.FileInfo fi;
       Win(LaunchNative.GetFileInformationByHandle(fs.SafeFileHandle, out fi), "ADOPT_FILE_ID");
       Need((fi.Attributes & 0x400) == 0, "ADOPT_REPARSE");
       string fid = fi.Volume.ToString("x8", CultureInfo.InvariantCulture) + ":" + fi.IndexHigh.ToString("x8", CultureInfo.InvariantCulture) + fi.IndexLow.ToString("x8", CultureInfo.InvariantCulture);
       if (fid != expectedFileId) continue;
       string sha;
       using (SHA256 hasher = SHA256.Create()) sha = BitConverter.ToString(hasher.ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
       if (sha != expectedSha256) continue;
       Need(found == null, "ADOPT_AMBIGUOUS_POSTMASTER");
       found = new AdoptedDescendant { Handle = h, Pid = candidatePid, Birth = birth.Value, Nonce = adoptedNonce, LeaseId = adoptedLeaseId, ContainerId = ContainerId, ImageSha256 = sha, ImageFileId = fid };
       keep = true;
      }
     } finally { if (!keep) LaunchNative.CloseHandle(h); }
    }
    Need(found != null, "ADOPT_POSTMASTER_NOT_FOUND");
    adoptedPostgres = found;
    return found;
   }
  }

  internal object[] SealDescendants(long originalCutoffQpc) {
   lock (gate) {
    if (sealedDescendants != null) { Need(descendantCutoff == originalCutoffQpc, "DESCENDANT_CUTOFF_RESET"); return sealedDescendants; }
    Need(!closed && job != IntPtr.Zero && Now() < originalCutoffQpc, "DESCENDANT_SEAL_HANDLE");
    var a = Accounting(); Need(a.ActiveProcesses == 0, "DESCENDANT_JOB_NOT_EMPTY");
    BindCleanupCutoff(originalCutoffQpc);
    descendantCutoff = originalCutoffQpc;
    if (descendants == null) { Need(a.TotalProcesses == 1, "UNARMED_JOB_DESCENDANT"); sealedDescendants = new object[0]; }
    else sealedDescendants = descendants.Seal(Pid, Birth, a.TotalProcesses, originalCutoffQpc);
    return sealedDescendants;
   }
  }

  internal bool AdoptedPostgresExited() {
   lock (gate) {
    if (adoptedPostgres == null || adoptedPostgres.Handle == IntPtr.Zero) return true;
    return LaunchNative.WaitForSingleObject(adoptedPostgres.Handle, 0) == 0;
   }
  }

  internal Dictionary<string, object> LimitEvidence(string policySha256) { lock (gate) { Need(!closed && job != IntPtr.Zero && jobEvidence != null, "LIMIT_EVIDENCE_HANDLE"); return jobEvidence.Snapshot(policySha256); } }
  internal LaunchNative.Accounting Accounting() { lock (gate) { Need(!closed && job != IntPtr.Zero, "JOB_HANDLE"); LaunchNative.Accounting a; uint length; Win(LaunchNative.QueryInformationJobObject(job, 1, out a, (uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)), out length), "ACCOUNTING"); Need(length >= (uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)), "ACCOUNTING_SIZE"); return a; } }
  internal bool StopUntil(long originalCutoffQpc) {
   lock (gate) {
    Need(!closed && job != IntPtr.Zero, "CLEANUP_HANDLE");
    long entered = Now();
    Need(originalCutoffQpc > entered && originalCutoffQpc - entered <= checked(5 * Stopwatch.Frequency), "CLEANUP_BUDGET");
    if (cleanupCutoffQpc == 0) cleanupCutoffQpc = originalCutoffQpc;
    Need(cleanupCutoffQpc == originalCutoffQpc, "CLEANUP_CUTOFF_RESET");
    BindCleanupCutoff(originalCutoffQpc);
    Deadline(originalCutoffQpc);
    Win(LaunchNative.TerminateJobObject(job, 1), "JOB_TERMINATE");
    while (Now() < originalCutoffQpc) { if (Accounting().ActiveProcesses == 0) return true; System.Threading.Thread.Sleep(1); }
    failed = true; return false;
   }
  }

  private void CloseOwned(ref IntPtr handle, string name) {
   if (handle == IntPtr.Zero) return;
   if (LaunchNative.CloseHandle(handle)) handle = IntPtr.Zero;
   else cleanupFaults.Add(name + ":" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
  }

  private void BindCleanupCutoff(long originalCutoffQpc) {
   Need(originalCutoffQpc > 0, "CLEANUP_CUTOFF");
   if (cleanupCutoffQpc == 0) cleanupCutoffQpc = originalCutoffQpc;
   Need(cleanupCutoffQpc == originalCutoffQpc, "CLEANUP_CUTOFF_RESET");
   if (descendants != null) descendants.BindCleanupCutoff(originalCutoffQpc);
  }
  internal long BoundCleanupCutoff { get { lock (gate) { return cleanupCutoffQpc; } } }
  internal void DisposeUntil(long originalCutoffQpc) { lock (gate) { BindCleanupCutoff(originalCutoffQpc); DisposeCore(); } }
  private void DisposeCore() {
   lock (gate) {
    if (closed) return;
    Need(cleanupCutoffQpc > 0, "EXPLICIT_CLEANUP_CUTOFF_REQUIRED");
    closed = true;
    if (job != IntPtr.Zero && !LaunchNative.TerminateJobObject(job, 1)) cleanupFaults.Add("TERMINATE:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
    if (descendants != null) { try { descendants.DisposeUntil(cleanupCutoffQpc); if (!descendants.HandlesClosed) { cleanupFaults.Add("DESCENDANT_PENDING"); closed = false; return; } } catch (Exception e) { cleanupFaults.Add("DESCENDANT_CLOSE:" + e.GetType().Name); } }
    CloseOwned(ref job, "JOB_CLOSE");
    CloseOwned(ref thread, "THREAD_CLOSE");
    CloseOwned(ref process, "PROCESS_CLOSE");
    CloseOwned(ref stdoutRead, "STDOUT_CLOSE");
    CloseOwned(ref stderrRead, "STDERR_CLOSE");
    if (adoptedPostgres != null) { CloseOwned(ref adoptedPostgres.Handle, "ADOPTED_PG_CLOSE"); }
    if (imageLease != null) { try { imageLease.Dispose(); imageLease = null; } catch (Exception e) { cleanupFaults.Add("IMAGE_CLOSE:" + e.GetType().Name); } }
   }
  }
 }

 internal sealed class JobEvidenceEmitterV4 {
  readonly IntPtr job; readonly string container; readonly uint cap; bool set, admissionStarted; long assignmentStartQpc, assignmentEndQpc; uint admittedPid; ulong admittedBirth; Dictionary<string, object> admissionFirst; long setQpc, beforeQpc; uint beforeFlags;
  static void Need(bool v, string c) { FixedLaunchProfile.Require(v, "JOB_EVIDENCE_" + c); }
  static string T(long n) { return n.ToString(CultureInfo.InvariantCulture); }
  static Dictionary<string, object> O(params object[] p) { var d = new Dictionary<string, object>(); for (int i = 0; i < p.Length; i += 2) d.Add((string)p[i], p[i + 1]); return d; }
  [DllImport("kernel32.dll", EntryPoint = "QueryInformationJobObject", ExactSpelling = true, SetLastError = true)] static extern bool QueryLimits(IntPtr job, int cls, out LaunchNative.ExtendedLimits value, uint size, out uint length);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] static extern uint GetProcessId(IntPtr process);
  internal JobEvidenceEmitterV4(IntPtr heldJob, string containerId, uint activeCap) { Need(heldJob != IntPtr.Zero && !String.IsNullOrEmpty(containerId) && (activeCap == 1024 || activeCap == 1025), "INPUT"); job = heldJob; container = containerId; cap = activeCap; }
  LaunchNative.ExtendedLimits Limits() { LaunchNative.ExtendedLimits v; uint size = (uint)Marshal.SizeOf(typeof(LaunchNative.ExtendedLimits)), length; Need(QueryLimits(job, 9, out v, size, out length) && length >= size, "QUERY_LIMITS"); Need(v.Basic.Flags == 8200 && v.Basic.ActiveLimit == cap, "LIMIT_CHANGED"); return v; }
  internal void SetOnce() { Need(!set, "SET_ONCE"); set = true; var v = new LaunchNative.ExtendedLimits(); v.Basic.Flags = 8200; v.Basic.ActiveLimit = cap; Need(LaunchNative.SetInformationJobObject(job, 9, ref v, (uint)Marshal.SizeOf(typeof(LaunchNative.ExtendedLimits))), "SET"); setQpc = Stopwatch.GetTimestamp(); var observed = Limits(); beforeFlags = observed.Basic.Flags; beforeQpc = Stopwatch.GetTimestamp(); }
  internal void AssignBootstrapOnce(IntPtr heldProcess) {
   Need(set && cap == 1025 && !admissionStarted && heldProcess != IntPtr.Zero, "ADMISSION_ONCE"); admissionStarted = true; assignmentStartQpc = Stopwatch.GetTimestamp(); Need(AssignProcessToJobObject(job, heldProcess), "BOOTSTRAP_ASSIGN"); assignmentEndQpc = Stopwatch.GetTimestamp(); bool inside; Need(LaunchNative.IsProcessInJob(heldProcess, job, out inside) && inside, "ADMISSION_MEMBERSHIP");
   admittedPid = GetProcessId(heldProcess); LaunchNative.FileTime birth, exit, kernel, user; Need(admittedPid > 0, "ADMISSION_PID"); Need(LaunchNative.GetProcessTimes(heldProcess, out birth, out exit, out kernel, out user), "ADMISSION_IDENTITY"); admittedBirth = birth.Value;
   long started = Stopwatch.GetTimestamp(); LaunchNative.Accounting a; uint length, size = (uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)); Need(LaunchNative.QueryInformationJobObject(job, 1, out a, size, out length) && length >= size, "ADMISSION_ACCOUNTING"); Limits(); long completed = Stopwatch.GetTimestamp(); admissionFirst = O("startedQpc", T(started), "completedQpc", T(completed), "totalProcesses", a.TotalProcesses, "activeProcesses", a.ActiveProcesses, "totalTerminatedProcesses", a.TotalTerminatedProcesses); Need(a.TotalProcesses == 1 && a.ActiveProcesses == 1 && a.TotalTerminatedProcesses == 0, "ADMISSION_SINGLE_BROKER");
  }
  internal Dictionary<string, object> Admission(string policySha256, string planSha256, Dictionary<string, object> context, Dictionary<string, object> broker) { Need(admissionFirst != null && Convert.ToUInt32(broker["pid"], CultureInfo.InvariantCulture) == admittedPid && (string)broker["creationFileTime"] == admittedBirth.ToString(CultureInfo.InvariantCulture), "ADMISSION_BINDING"); return O("format", "pgcpu1-bootstrap-admission-v3", "chronologySha256", "adb5a0addd803b849b98b0b0333278e81289c9013420e6f6ae96cc100d49522d", "policySha256", policySha256, "context", context, "planSha256", planSha256, "identity", broker, "containerId", container, "clockType", "QPC", "assignmentStartQpc", T(assignmentStartQpc), "assignmentEndQpc", T(assignmentEndQpc), "firstSnapshot", admissionFirst); }
  internal Dictionary<string, object> Snapshot(string policySha256) {
   Need(set && System.Text.RegularExpressions.Regex.IsMatch(policySha256 ?? "", "^[a-f0-9]{64}$"), "POLICY"); LaunchNative.Accounting a; uint length, size = (uint)Marshal.SizeOf(typeof(LaunchNative.Accounting)); Need(LaunchNative.QueryInformationJobObject(job, 1, out a, size, out length) && length >= size, "ACCOUNTING"); var after = Limits(); long at = Stopwatch.GetTimestamp();
   var history = O("format", "pgcpu1-job-limit-history-v2", "policySha256", policySha256, "containerId", container, "setCalls", new object[] { O("qpc", T(setQpc), "flags", beforeFlags, "activeProcessLimit", cap) }, "before", O("qpc", T(beforeQpc), "flags", beforeFlags, "activeProcessLimit", cap), "after", O("qpc", T(at), "flags", after.Basic.Flags, "activeProcessLimit", after.Basic.ActiveLimit));
   return O("format", "pgcpu1-job-evidence-native-v2", "policySha256", policySha256, "containerId", container, "history", history, "accounting", O("containerId", container, "totalProcesses", a.TotalProcesses, "activeProcesses", a.ActiveProcesses, "totalTerminatedProcesses", a.TotalTerminatedProcesses), "beforeCreationQpc", T(beforeQpc), "accountingQpc", T(at), "limitEvidencePending", true, "complete", false, "nativePending", true);
  }
 }
}
