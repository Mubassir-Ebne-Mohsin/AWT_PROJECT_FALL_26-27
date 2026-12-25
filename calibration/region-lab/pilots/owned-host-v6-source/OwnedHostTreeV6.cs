using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Security.Cryptography;

namespace StressForge.RegionPilot.HostV6
{
    internal static class NativeMethods
    {
        public const int JobObjectBasicProcessIdList = 3;
        public const int JobObjectExtendedLimitInformation = 9;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

        public const uint CREATE_SUSPENDED = 0x00000004;
        public const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
        public const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
        public const uint CREATE_NO_WINDOW = 0x08000000;

        public const uint STARTF_USESHOWWINDOW = 0x00000001;
        public const uint STARTF_USESTDHANDLES = 0x00000100;
        public const short SW_HIDE = 0;

        public const uint HANDLE_FLAG_INHERIT = 0x00000001;
        public const uint GENERIC_READ = 0x80000000;
        public const uint FILE_SHARE_READ = 0x00000001;
        public const uint FILE_SHARE_WRITE = 0x00000002;
        public const uint OPEN_EXISTING = 3;

        public const uint WAIT_OBJECT_0 = 0x00000000;
        public const uint STILL_ACTIVE = 259;
        public const int ERROR_MORE_DATA = 234;
        public static readonly IntPtr PROC_THREAD_ATTRIBUTE_HANDLE_LIST = new IntPtr(0x00020002);
        public static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

        [StructLayout(LayoutKind.Sequential)]
        public struct SECURITY_ATTRIBUTES
        {
            public int nLength;
            public IntPtr lpSecurityDescriptor;
            public int bInheritHandle;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX;
            public int dwY;
            public int dwXSize;
            public int dwYSize;
            public int dwXCountChars;
            public int dwYCountChars;
            public int dwFillAttribute;
            public uint dwFlags;
            public short wShowWindow;
            public short cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct STARTUPINFOEX
        {
            public STARTUPINFO StartupInfo;
            public IntPtr lpAttributeList;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public uint dwProcessId;
            public uint dwThreadId;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetInformationJobObject(
            IntPtr hJob,
            int JobObjectInfoClass,
            IntPtr lpJobObjectInfo,
            uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool QueryInformationJobObject(
            IntPtr hJob,
            int JobObjectInfoClass,
            IntPtr lpJobObjectInfo,
            uint cbJobObjectInfoLength,
            out uint lpReturnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CreatePipe(
            out IntPtr hReadPipe,
            out IntPtr hWritePipe,
            ref SECURITY_ATTRIBUTES lpPipeAttributes,
            uint nSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetHandleInformation(IntPtr hObject, uint dwMask, uint dwFlags);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr CreateFileW(
            string lpFileName,
            uint dwDesiredAccess,
            uint dwShareMode,
            ref SECURITY_ATTRIBUTES lpSecurityAttributes,
            uint dwCreationDisposition,
            uint dwFlagsAndAttributes,
            IntPtr hTemplateFile);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool InitializeProcThreadAttributeList(
            IntPtr lpAttributeList,
            int dwAttributeCount,
            int dwFlags,
            ref IntPtr lpSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool UpdateProcThreadAttribute(
            IntPtr lpAttributeList,
            uint dwFlags,
            IntPtr Attribute,
            IntPtr lpValue,
            IntPtr cbSize,
            IntPtr lpPreviousValue,
            IntPtr lpReturnSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CreateProcessW(
            string lpApplicationName,
            StringBuilder lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFOEX lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint ResumeThread(IntPtr hThread);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool ReadFile(
            IntPtr hFile,
            byte[] lpBuffer,
            uint nNumberOfBytesToRead,
            out uint lpNumberOfBytesRead,
            IntPtr lpOverlapped);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CloseHandle(IntPtr hObject);
        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
    }

    // SOURCE CANDIDATE ONLY: no V6 binary has been built, loaded or qualified.
    // Limits are committed memory, not RSS or address-space reservation limits.
    public sealed class LimitSnapshot
    {
        public uint Flags { get; internal set; }
        public ulong JobCommitBytes { get; internal set; }
        public ulong ProcessCommitBytes { get; internal set; }
        public uint ActiveProcessLimit { get; internal set; }
        public ulong PeakJobCommitBytes { get; internal set; }
        public ulong PeakProcessCommitBytes { get; internal set; }
    }

    public sealed class OwnedTree : IDisposable
    {
        public const string ContractVersion = "RL-SV-OWNED-HOST-V6-SOURCE-1";
        public const ulong JobCommitLimitBytes = 268435456UL;
        public const ulong ProcessCommitLimitBytes = 268435456UL;
        public const uint ActiveProcessLimit = 2U;
        public const uint RequiredLimitFlags = 0x00002000U | 0x00000200U | 0x00000100U | 0x00000008U;
        public const int MaximumWorkMs = 300000;
        public const int MaximumCleanupMs = 30000;

        [StructLayout(LayoutKind.Sequential)]
        private struct Accounting
        {
            public long User, Kernel, PeriodUser, PeriodKernel;
            public uint Faults, Total, Active, Terminated;
        }
        private readonly object gate = new object();
        private IntPtr job, process, thread;
        private Timer timer;
        private long cutoff;
        private int cleanupBudgetMs;
        private bool resumed, disposed, timedOut, limitsVerified;
        private int terminationError;
        private OwnedTree() { }
        public uint Id { get; private set; }
        public bool TimedOut { get { lock (gate) { return timedOut; } } }
        public int TerminationError { get { lock (gate) { return terminationError; } } }

        private static Exception Error(string operation)
        {
            return new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), operation);
        }
        private static bool TryClose(ref IntPtr handle)
        {
            if (handle == IntPtr.Zero || handle == new IntPtr(-1)) { handle = IntPtr.Zero; return true; }
            if (!NativeMethods.CloseHandle(handle)) return false;
            handle = IntPtr.Zero; return true;
        }
        private static void Attribute(IntPtr list, int key, IntPtr value, int bytes)
        {
            if (!NativeMethods.UpdateProcThreadAttribute(list, 0, new IntPtr(key), value, new IntPtr(bytes), IntPtr.Zero, IntPtr.Zero))
                throw Error("UpdateProcThreadAttribute");
        }
        private static long AfterMs(int duration)
        {
            return checked(Stopwatch.GetTimestamp() + (long)Math.Floor(duration * (double)Stopwatch.Frequency / 1000.0));
        }
        private static bool LocalAbsolute(string value)
        {
            return !String.IsNullOrEmpty(value) && value.Length > 3 && value.IndexOf('\0') < 0 &&
                Char.IsLetter(value[0]) && value[1] == ':' && (value[2] == '\\' || value[2] == '/');
        }
        private static bool Inside(string directory, string value)
        {
            string prefix = Path.GetFullPath(directory).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            return Path.GetFullPath(value).StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
        }
        private static void NoReparseAncestors(string value)
        {
            string current = Path.GetFullPath(value);
            while (!String.IsNullOrEmpty(current))
            {
                if ((Directory.Exists(current) || File.Exists(current)) && (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                    throw new ArgumentException("Reparse path forbidden");
                DirectoryInfo parent = Directory.GetParent(current);
                current = parent == null ? null : parent.FullName;
            }
        }
        private static string Quote(string value)
        {
            if (value == null || value.IndexOf('\0') >= 0) throw new ArgumentException("Invalid argument");
            StringBuilder result = new StringBuilder("\""); int slashes = 0;
            foreach (char ch in value)
            {
                if (ch == '\\') { slashes++; continue; }
                if (ch == '"') { result.Append('\\', checked(slashes * 2 + 1)); result.Append(ch); }
                else { result.Append('\\', slashes); result.Append(ch); }
                slashes = 0;
            }
            result.Append('\\', checked(slashes * 2)); result.Append('"'); return result.ToString();
        }
        private static string EnvironmentBlock(string[] entries, string ownedDirectory)
        {
            if (entries == null || entries.Length != 4) throw new ArgumentException("Explicit four-name environment required");
            SortedDictionary<string, string> values = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string entry in entries)
            {
                if (String.IsNullOrEmpty(entry) || entry.Length > 4096 || entry.IndexOf('\0') >= 0 || entry.IndexOf('\r') >= 0 || entry.IndexOf('\n') >= 0)
                    throw new ArgumentException("Invalid environment entry");
                int equals = entry.IndexOf('=');
                if (equals <= 0 || equals == entry.Length - 1) throw new ArgumentException("Invalid environment syntax");
                string name = entry.Substring(0, equals), value = entry.Substring(equals + 1);
                if (!(String.Equals(name, "SystemRoot", StringComparison.OrdinalIgnoreCase) || String.Equals(name, "WINDIR", StringComparison.OrdinalIgnoreCase) ||
                      String.Equals(name, "TEMP", StringComparison.OrdinalIgnoreCase) || String.Equals(name, "TMP", StringComparison.OrdinalIgnoreCase)) || values.ContainsKey(name))
                    throw new ArgumentException("Environment name forbidden or duplicated");
                if (!LocalAbsolute(value)) throw new ArgumentException("Environment path must be absolute and local");
                if ((String.Equals(name, "TEMP", StringComparison.OrdinalIgnoreCase) || String.Equals(name, "TMP", StringComparison.OrdinalIgnoreCase)) &&
                    !(String.Equals(Path.GetFullPath(value), Path.GetFullPath(ownedDirectory), StringComparison.OrdinalIgnoreCase) || Inside(ownedDirectory, value)))
                    throw new ArgumentException("Temporary directory outside ownership");
                NoReparseAncestors(value); values.Add(name, value);
            }
            StringBuilder block = new StringBuilder();
            foreach (KeyValuePair<string, string> item in values) { block.Append(item.Key); block.Append('='); block.Append(item.Value); block.Append('\0'); }
            block.Append('\0');
            if (block.Length > 8192) throw new ArgumentException("Environment block too large");
            return block.ToString();
        }
        private static void RequireX64Layout()
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT || IntPtr.Size != 8 || Marshal.SizeOf(typeof(Accounting)) != 48 || Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_BASIC_LIMIT_INFORMATION)) != 64 ||
                Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION)) != 144 ||
                Marshal.SizeOf(typeof(NativeMethods.STARTUPINFO)) != 104 || Marshal.SizeOf(typeof(NativeMethods.STARTUPINFOEX)) != 112 ||
                Marshal.SizeOf(typeof(NativeMethods.PROCESS_INFORMATION)) != 24 || Marshal.SizeOf(typeof(NativeMethods.SECURITY_ATTRIBUTES)) != 24)
                throw new PlatformNotSupportedException("Reviewed x64 Windows ABI required");
        }
        private LimitSnapshot ReadLimits()
        {
            int size = Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr buffer = Marshal.AllocHGlobal(size);
            try
            {
                uint returned;
                if (!NativeMethods.QueryInformationJobObject(job, 9, buffer, (uint)size, out returned) || returned < (uint)size)
                    throw Error("Query extended job limits");
                NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION actual =
                    (NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION)Marshal.PtrToStructure(buffer, typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                return new LimitSnapshot { Flags = actual.BasicLimitInformation.LimitFlags,
                    ActiveProcessLimit = actual.BasicLimitInformation.ActiveProcessLimit,
                    JobCommitBytes = actual.JobMemoryLimit.ToUInt64(), ProcessCommitBytes = actual.ProcessMemoryLimit.ToUInt64(),
                    PeakJobCommitBytes = actual.PeakJobMemoryUsed.ToUInt64(), PeakProcessCommitBytes = actual.PeakProcessMemoryUsed.ToUInt64() };
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
        private void VerifyInstalledLimits()
        {
            LimitSnapshot actual = ReadLimits();
            if (actual.Flags != RequiredLimitFlags || actual.ActiveProcessLimit != ActiveProcessLimit ||
                actual.JobCommitBytes != JobCommitLimitBytes || actual.ProcessCommitBytes != ProcessCommitLimitBytes)
                throw new InvalidOperationException("Job limit readback mismatch");
            limitsVerified = true;
        }
        private void VerifyMembership()
        {
            bool member;
            if (!NativeMethods.IsProcessInJob(process, job, out member)) throw Error("IsProcessInJob");
            if (!member) throw new InvalidOperationException("Root not in owned job");
        }

        public static OwnedTree CreateSuspended(string image, string[] arguments, string cwd, string ownedDirectory,
            string output, string error, string[] environmentEntries, string expectedImageSha256, int workTimeoutMs, int cleanupTimeoutMs)
        {
            RequireX64Layout();
            if (workTimeoutMs < 1 || workTimeoutMs > MaximumWorkMs || cleanupTimeoutMs < 1 || cleanupTimeoutMs > MaximumCleanupMs ||
                !LocalAbsolute(image) || !LocalAbsolute(cwd) || !LocalAbsolute(ownedDirectory) || !LocalAbsolute(output) || !LocalAbsolute(error) ||
                !String.Equals(Path.GetFileName(image), "node.exe", StringComparison.OrdinalIgnoreCase) || arguments == null || arguments.Length > 128 ||
                !Directory.Exists(cwd) || !Directory.Exists(ownedDirectory) || !Inside(ownedDirectory, output) || !Inside(ownedDirectory, error) ||
                String.Equals(Path.GetFullPath(output), Path.GetFullPath(error), StringComparison.OrdinalIgnoreCase) ||
                expectedImageSha256 == null || expectedImageSha256.Length != 64)
                throw new ArgumentException("Invalid owned launch contract");
            foreach (char ch in expectedImageSha256) if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) throw new ArgumentException("Invalid image hash");
            NoReparseAncestors(image); NoReparseAncestors(cwd); NoReparseAncestors(ownedDirectory); NoReparseAncestors(output); NoReparseAncestors(error);
            StringBuilder command = new StringBuilder(Quote(image));
            foreach (string argument in arguments) { command.Append(' '); command.Append(Quote(argument)); }
            if (command.Length > 32766) throw new ArgumentException("Command line too large");
            string block = EnvironmentBlock(environmentEntries, ownedDirectory);
            OwnedTree tree = new OwnedTree(); tree.cleanupBudgetMs = cleanupTimeoutMs; tree.cutoff = AfterMs(workTimeoutMs);
            IntPtr attrs = IntPtr.Zero, handles = IntPtr.Zero, jobs = IntPtr.Zero, stdin = IntPtr.Zero, stdout = IntPtr.Zero, stderr = IntPtr.Zero, limits = IntPtr.Zero, environment = IntPtr.Zero;
            bool initialized = false, transferred = false;
            try
            {
                // FileShare.Read excludes concurrent writes/deletion through this image handle until creation completes.
                using (FileStream imageFile = new FileStream(image, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (SHA256 sha = SHA256.Create())
                {
                    string actualHash = BitConverter.ToString(sha.ComputeHash(imageFile)).Replace("-", "").ToLowerInvariant();
                    if (!String.Equals(actualHash, expectedImageSha256, StringComparison.Ordinal)) throw new InvalidOperationException("Image hash mismatch");
                    tree.job = NativeMethods.CreateJobObjectW(IntPtr.Zero, null);
                    if (tree.job == IntPtr.Zero) throw Error("CreateJobObject");
                    NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim = new NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                    lim.BasicLimitInformation.LimitFlags = RequiredLimitFlags;
                    lim.BasicLimitInformation.ActiveProcessLimit = ActiveProcessLimit;
                    lim.JobMemoryLimit = new UIntPtr(JobCommitLimitBytes);
                    lim.ProcessMemoryLimit = new UIntPtr(ProcessCommitLimitBytes);
                    int size = Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                    limits = Marshal.AllocHGlobal(size); Marshal.StructureToPtr(lim, limits, false);
                    if (!NativeMethods.SetInformationJobObject(tree.job, 9, limits, (uint)size)) throw Error("Set bounded job limits");
                    tree.VerifyInstalledLimits();
                    NativeMethods.SECURITY_ATTRIBUTES sa = new NativeMethods.SECURITY_ATTRIBUTES(); sa.nLength = Marshal.SizeOf(typeof(NativeMethods.SECURITY_ATTRIBUTES)); sa.bInheritHandle = 1;
                    stdin = NativeMethods.CreateFileW("NUL", 0x80000000, 1 | 2, ref sa, 3, 0, IntPtr.Zero);
                    stdout = NativeMethods.CreateFileW(output, 0x40000000, 1, ref sa, 1, 0, IntPtr.Zero);
                    stderr = NativeMethods.CreateFileW(error, 0x40000000, 1, ref sa, 1, 0, IntPtr.Zero);
                    if (stdin == new IntPtr(-1) || stdout == new IntPtr(-1) || stderr == new IntPtr(-1)) throw Error("Create exclusive stdio files");
                    IntPtr bytes = IntPtr.Zero; NativeMethods.InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref bytes);
                    if (bytes.ToInt64() <= 0 || bytes.ToInt64() > 1048576) throw Error("Attribute list size");
                    attrs = Marshal.AllocHGlobal(bytes);
                    if (!NativeMethods.InitializeProcThreadAttributeList(attrs, 2, 0, ref bytes)) throw Error("Initialize attributes"); initialized = true;
                    handles = Marshal.AllocHGlobal(3 * IntPtr.Size);
                    Marshal.WriteIntPtr(handles, 0, stdin); Marshal.WriteIntPtr(handles, IntPtr.Size, stdout); Marshal.WriteIntPtr(handles, 2 * IntPtr.Size, stderr);
                    Attribute(attrs, 0x20002, handles, 3 * IntPtr.Size);
                    jobs = Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(jobs, tree.job);
                    Attribute(attrs, 0x2000D, jobs, IntPtr.Size);
                    NativeMethods.STARTUPINFOEX si = new NativeMethods.STARTUPINFOEX();
                    si.StartupInfo.cb = Marshal.SizeOf(typeof(NativeMethods.STARTUPINFOEX)); si.StartupInfo.dwFlags = 0x101;
                    si.StartupInfo.wShowWindow = 0; si.StartupInfo.hStdInput = stdin; si.StartupInfo.hStdOutput = stdout; si.StartupInfo.hStdError = stderr; si.lpAttributeList = attrs;
                    environment = Marshal.StringToHGlobalUni(block);
                    NativeMethods.PROCESS_INFORMATION pi;
                    if (!tree.limitsVerified || Stopwatch.GetTimestamp() >= tree.cutoff) throw new TimeoutException("Expired before atomic create");
                    if (!NativeMethods.CreateProcessW(image, command, IntPtr.Zero, IntPtr.Zero, true,
                        NativeMethods.CREATE_SUSPENDED | NativeMethods.EXTENDED_STARTUPINFO_PRESENT | NativeMethods.CREATE_NO_WINDOW | NativeMethods.CREATE_UNICODE_ENVIRONMENT,
                        environment, cwd, ref si, out pi)) throw Error("Create suspended in bounded job");
                    tree.process = pi.hProcess; tree.thread = pi.hThread; tree.Id = pi.dwProcessId;
                    tree.VerifyMembership();
                    int remaining = (int)Math.Max(1, Math.Ceiling((tree.cutoff - Stopwatch.GetTimestamp()) * 1000.0 / Stopwatch.Frequency));
                    tree.timer = new Timer(delegate(object unused)
                    {
                        lock (tree.gate)
                        {
                            if (tree.disposed) return;
                            long now = Stopwatch.GetTimestamp();
                            if (now < tree.cutoff)
                            {
                                int delay = (int)Math.Max(1, Math.Ceiling((tree.cutoff - now) * 1000.0 / Stopwatch.Frequency));
                                if (tree.timer != null) tree.timer.Change(delay, Timeout.Infinite);
                                return;
                            }
                            tree.timedOut = true;
                            try { if (!NativeMethods.TerminateJobObject(tree.job, 124)) tree.terminationError = Marshal.GetLastWin32Error(); }
                            catch { tree.terminationError = -1; }
                        }
                    }, null, Timeout.Infinite, Timeout.Infinite);
                    tree.timer.Change(remaining, Timeout.Infinite);
                }
                transferred = true; return tree;
            }
            finally
            {
                if (initialized) NativeMethods.DeleteProcThreadAttributeList(attrs);
                if (attrs != IntPtr.Zero) Marshal.FreeHGlobal(attrs); if (handles != IntPtr.Zero) Marshal.FreeHGlobal(handles);
                if (jobs != IntPtr.Zero) Marshal.FreeHGlobal(jobs); if (limits != IntPtr.Zero) Marshal.FreeHGlobal(limits);
                if (environment != IntPtr.Zero) Marshal.FreeHGlobal(environment);
                TryClose(ref stdin); TryClose(ref stdout); TryClose(ref stderr);
                if (!transferred) tree.EmergencyClose();
            }
        }

        public void Resume()
        {
            lock (gate)
            {
                try
                {
                    if (disposed || resumed || timedOut || Stopwatch.GetTimestamp() >= cutoff) throw new InvalidOperationException("Resume refused");
                    VerifyInstalledLimits(); VerifyMembership();
                    if (RootExited) throw new InvalidOperationException("Root exited before resume");
                    if (NativeMethods.ResumeThread(thread) == UInt32.MaxValue) throw Error("Resume");
                    resumed = true;
                    if (!TryClose(ref thread)) throw Error("Close resumed thread");
                }
                catch { EmergencyClose(); throw; }
            }
        }
        public LimitSnapshot GetLimits() { lock (gate) { if (disposed) throw new ObjectDisposedException("OwnedTree"); VerifyInstalledLimits(); return ReadLimits(); } }
        public uint ActiveProcesses
        {
            get { lock (gate) {
                if (disposed) throw new ObjectDisposedException("OwnedTree");
                int size = Marshal.SizeOf(typeof(Accounting)); IntPtr buffer = Marshal.AllocHGlobal(size);
                try { uint returned; if (!NativeMethods.QueryInformationJobObject(job, 1, buffer, (uint)size, out returned) || returned < (uint)size) throw Error("Job accounting unavailable");
                    uint active = ((Accounting)Marshal.PtrToStructure(buffer, typeof(Accounting))).Active;
                    if (active > ActiveProcessLimit) throw new InvalidOperationException("Job process limit violated"); return active;
                } finally { Marshal.FreeHGlobal(buffer); }
            } }
        }
        public uint[] ProcessIds
        {
            get { lock (gate) {
                if (disposed) throw new ObjectDisposedException("OwnedTree");
                int size = checked(8 + (int)ActiveProcessLimit * IntPtr.Size); IntPtr buffer = Marshal.AllocHGlobal(size);
                try { uint returned; if (!NativeMethods.QueryInformationJobObject(job, 3, buffer, (uint)size, out returned)) throw Error("Job PID list unavailable");
                    int assigned = Marshal.ReadInt32(buffer, 0), count = Marshal.ReadInt32(buffer, 4);
                    if (returned < 8 || count < 0 || count > (int)ActiveProcessLimit || assigned != count || returned < (uint)(8 + count * IntPtr.Size)) throw new InvalidOperationException("Incomplete job PID list");
                    uint[] result = new uint[count];
                    for (int i = 0; i < count; i++) { long id = Marshal.ReadInt64(buffer, 8 + i * IntPtr.Size); if (id <= 0 || id > UInt32.MaxValue) throw new InvalidOperationException("Invalid PID"); result[i] = (uint)id; }
                    return result;
                } finally { Marshal.FreeHGlobal(buffer); }
            } }
        }
        public bool RootExited { get { lock (gate) { if (disposed) throw new ObjectDisposedException("OwnedTree"); uint state = NativeMethods.WaitForSingleObject(process, 0); if (state == 0xFFFFFFFF) throw Error("Root wait unavailable"); return state == 0; } } }
        public bool HasExited { get { lock (gate) { return RootExited && ActiveProcesses == 0 && ProcessIds.Length == 0; } } }
        public int ExitCode { get { lock (gate) { if (!HasExited) throw new InvalidOperationException("Tree still active"); uint code; if (!NativeMethods.GetExitCodeProcess(process, out code)) throw Error("Exit code unavailable"); return unchecked((int)code); } } }
        public bool WaitForExit(int timeoutMs)
        {
            if (timeoutMs < 0 || timeoutMs > cleanupBudgetMs) throw new ArgumentException("Bounded wait required");
            long end = AfterMs(timeoutMs);
            do { if (HasExited) return true; if (Stopwatch.GetTimestamp() >= end) return false; Thread.Sleep(1); } while (true);
        }
        public void Kill() { lock (gate) { if (disposed) throw new ObjectDisposedException("OwnedTree"); if (!NativeMethods.TerminateJobObject(job, 125)) { terminationError = Marshal.GetLastWin32Error(); throw Error("Terminate entire job"); } } }
        public void CloseVerified()
        {
            lock (gate)
            {
                if (disposed || !HasExited) throw new InvalidOperationException("Cannot close unverified tree");
                if (timer != null) { timer.Dispose(); timer = null; }
                bool closed = TryClose(ref thread); closed = TryClose(ref process) && closed; closed = TryClose(ref job) && closed;
                disposed = true;
                if (!closed) throw Error("Close verified handles");
                GC.SuppressFinalize(this);
            }
        }
        public void TerminateAndVerify(int timeoutMs)
        {
            if (timeoutMs < 1 || timeoutMs > cleanupBudgetMs) throw new ArgumentException("Bounded cleanup required");
            try { if (!HasExited) Kill(); if (!WaitForExit(timeoutMs)) throw new TimeoutException("Job cleanup deadline exhausted"); CloseVerified(); }
            catch { EmergencyClose(); throw; }
        }
        private void EmergencyClose()
        {
            lock (gate)
            {
                try { if (timer != null) { timer.Dispose(); timer = null; } } catch { }
                try { if (job != IntPtr.Zero) NativeMethods.TerminateJobObject(job, 126); } catch { }
                // Emergency close requests termination but never represents verified cleanup.
                TryClose(ref job); TryClose(ref thread); TryClose(ref process); disposed = true;
            }
        }
        public void Dispose() { lock (gate) { if (disposed) return; } TerminateAndVerify(cleanupBudgetMs); }
        ~OwnedTree() { try { EmergencyClose(); } catch { } }
    }
}
