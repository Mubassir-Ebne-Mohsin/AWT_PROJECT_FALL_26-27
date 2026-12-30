using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace StressForge.TimingR2
{
    internal static class NativeMethods
    {
        public const int JobObjectBasicProcessIdList = 3;
        public const int JobObjectExtendedLimitInformation = 9;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

        public const uint CREATE_SUSPENDED = 0x00000004;
        public const uint DETACHED_PROCESS = 0x00000008;
        public const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
        public const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
        public const uint CREATE_NO_WINDOW = 0x08000000;
        public const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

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
        public static extern IntPtr OpenProcess(
            uint dwDesiredAccess,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle,
            uint dwProcessId);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool QueryFullProcessImageNameW(
            IntPtr hProcess,
            uint dwFlags,
            StringBuilder lpExeName,
            ref uint lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CloseHandle(IntPtr hObject);
    }

    internal sealed class StrictJsonParser
    {
        private readonly string _src;
        private int _pos;

        private StrictJsonParser(string src)
        {
            _src = src;
            _pos = 0;
        }

        public static Dictionary<string, object> ParseFlatObject(string line)
        {
            StrictJsonParser p = new StrictJsonParser(line);
            p.SkipWs();
            Dictionary<string, object> obj = p.ReadObject();
            p.SkipWs();
            if (p._pos != p._src.Length)
            {
                throw new FormatException("TRAILING_JSON_DATA");
            }
            return obj;
        }

        private void SkipWs()
        {
            while (_pos < _src.Length)
            {
                char c = _src[_pos];
                if (c == ' ' || c == '\t' || c == '\r' || c == '\n')
                {
                    _pos++;
                }
                else
                {
                    break;
                }
            }
        }

        private Dictionary<string, object> ReadObject()
        {
            if (_pos >= _src.Length || _src[_pos] != '{')
            {
                throw new FormatException("EXPECTED_OBJECT");
            }
            _pos++;
            Dictionary<string, object> map = new Dictionary<string, object>(StringComparer.Ordinal);
            SkipWs();
            if (_pos < _src.Length && _src[_pos] == '}')
            {
                _pos++;
                return map;
            }
            while (true)
            {
                SkipWs();
                string key = ReadString();
                if (map.ContainsKey(key))
                {
                    throw new FormatException("DUPLICATE_JSON_KEY");
                }
                SkipWs();
                if (_pos >= _src.Length || _src[_pos] != ':')
                {
                    throw new FormatException("EXPECTED_COLON");
                }
                _pos++;
                SkipWs();
                object val = ReadPrimitive();
                map[key] = val;
                SkipWs();
                if (_pos >= _src.Length)
                {
                    throw new FormatException("UNTERMINATED_OBJECT");
                }
                char sep = _src[_pos];
                if (sep == '}')
                {
                    _pos++;
                    return map;
                }
                if (sep != ',')
                {
                    throw new FormatException("EXPECTED_COMMA_OR_END");
                }
                _pos++;
            }
        }

        private string ReadString()
        {
            if (_pos >= _src.Length || _src[_pos] != '"')
            {
                throw new FormatException("EXPECTED_STRING");
            }
            _pos++;
            StringBuilder sb = new StringBuilder();
            while (_pos < _src.Length)
            {
                char c = _src[_pos++];
                if (c == '"')
                {
                    return sb.ToString();
                }
                if (c < 0x20)
                {
                    throw new FormatException("UNESCAPED_CONTROL_CHAR");
                }
                if (c == '\\')
                {
                    if (_pos >= _src.Length)
                    {
                        throw new FormatException("UNTERMINATED_ESCAPE");
                    }
                    char e = _src[_pos++];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (_pos + 4 > _src.Length)
                            {
                                throw new FormatException("INVALID_UNICODE_ESCAPE");
                            }
                            int code = int.Parse(_src.Substring(_pos, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                            _pos += 4;
                            sb.Append((char)code);
                            break;
                        default:
                            throw new FormatException("INVALID_ESCAPE");
                    }
                }
                else
                {
                    sb.Append(c);
                }
            }
            throw new FormatException("UNTERMINATED_STRING");
        }

        private object ReadPrimitive()
        {
            if (_pos >= _src.Length)
            {
                throw new FormatException("EXPECTED_VALUE");
            }
            char c = _src[_pos];
            if (c == '"')
            {
                return ReadString();
            }
            if (c == 't' && _src.Length - _pos >= 4 && _src.Substring(_pos, 4) == "true")
            {
                _pos += 4;
                return true;
            }
            if (c == 'f' && _src.Length - _pos >= 5 && _src.Substring(_pos, 5) == "false")
            {
                _pos += 5;
                return false;
            }
            if (c == 'n' && _src.Length - _pos >= 4 && _src.Substring(_pos, 4) == "null")
            {
                _pos += 4;
                return null;
            }
            if (c == '-' || (c >= '0' && c <= '9'))
            {
                int start = _pos;
                if (c == '-')
                {
                    _pos++;
                }
                while (_pos < _src.Length && _src[_pos] >= '0' && _src[_pos] <= '9')
                {
                    _pos++;
                }
                bool isFloat = false;
                if (_pos < _src.Length && _src[_pos] == '.')
                {
                    isFloat = true;
                    _pos++;
                    while (_pos < _src.Length && _src[_pos] >= '0' && _src[_pos] <= '9')
                    {
                        _pos++;
                    }
                }
                if (_pos < _src.Length && (_src[_pos] == 'e' || _src[_pos] == 'E'))
                {
                    isFloat = true;
                    _pos++;
                    if (_pos < _src.Length && (_src[_pos] == '+' || _src[_pos] == '-'))
                    {
                        _pos++;
                    }
                    while (_pos < _src.Length && _src[_pos] >= '0' && _src[_pos] <= '9')
                    {
                        _pos++;
                    }
                }
                string token = _src.Substring(start, _pos - start);
                if (!isFloat)
                {
                    long lval;
                    if (long.TryParse(token, NumberStyles.Integer, CultureInfo.InvariantCulture, out lval))
                    {
                        return lval;
                    }
                }
                double dval;
                if (!double.TryParse(token, NumberStyles.Float, CultureInfo.InvariantCulture, out dval) || double.IsNaN(dval) || double.IsInfinity(dval))
                {
                    throw new FormatException("UNREPRESENTABLE_NUMBER");
                }
                return dval;
            }
            throw new FormatException("UNSUPPORTED_JSON_VALUE");
        }
    }

    internal static class JsonEmit
    {
        public static string Escape(string s)
        {
            if (s == null)
            {
                return "null";
            }
            StringBuilder sb = new StringBuilder(s.Length + 2);
            sb.Append('"');
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20)
                        {
                            sb.Append("\\u");
                            sb.Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static string IntArray(List<long> values)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append('[');
            for (int i = 0; i < values.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(values[i].ToString(CultureInfo.InvariantCulture));
            }
            sb.Append(']');
            return sb.ToString();
        }
    }

    internal sealed class ContainedJob
    {
        public string JobId;
        public string ScopeId;
        public int Pid;
        public IntPtr JobHandle;
        public IntPtr ProcessHandle;
        public IntPtr ThreadHandle;
        public IntPtr OutReadHandle;
        public IntPtr ErrReadHandle;
        public bool Suspended;
        public readonly object OutputLock = new object();
        public readonly MemoryStream StdoutBytes = new MemoryStream();
        public readonly MemoryStream StderrBytes = new MemoryStream();
        public int TotalOutputBytes;
        public bool OutputBudgetExceeded;
        public bool HandlesClosed;
    }

    internal sealed class Program
    {
        private const int MaxControlLineBytes = 4096;
        private const int MaxChildOutputBytes = 1024;
        private const int MaxConcurrentJobs = 2;
        private const uint MaxSingleWaitMs = 2000;
        private const uint EmergencyPollSliceMs = 10;
        private const double MaxHelloRttMs = 1000.0;
        private const double MaxCleanupMs = 5000.0;

        private const string HelperBinaryName = "timing-r2-win32-power-status-v2.exe";

        // Controlled self-test only fixtures (strictly rejected in --mode=power-status-v2).
        private const string TestMalformedOutputCommand = "[Console]::Out.Write(\"INVALID_TOKEN`n\"); [Console]::Error.Write(\"ERR_DIAG`n\"); exit 1";
        private const string TestOversizeOutputCommand = "[Console]::Out.Write(('A' * 1500) + \"`n\"); exit 0";
        private const string TestOfflineFixtureCommand = "[Console]::Out.Write(\"Offline`n\"); exit 0";
        private const string TestUnknownFixtureCommand = "[Console]::Out.Write(\"Unknown`n\"); exit 0";

        private const string TestGrandchildCommand =
            "$p = Start-Process -FilePath \"$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -ArgumentList '-NoProfile','-NonInteractive','-Command','Start-Sleep -Seconds 30' -WindowStyle Hidden -PassThru; Write-Output ('GRANDCHILD_PID=' + $p.Id)";

        private const string TestBreakawayCommand =
            "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; using System.Text; public static class BTest { [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct SI { public int cb; public string r1,r2,r3; public int a,b,c,d,e,f,g; public uint fl; public short sw,r4; public IntPtr r5,h1,h2,h3; } [StructLayout(LayoutKind.Sequential)] public struct PI { public IntPtr hp,ht; public uint pid,tid; } [DllImport(\"kernel32.dll\", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inh, uint fl, IntPtr env, string dir, ref SI si, out PI pi); [DllImport(\"kernel32.dll\")] public static extern bool CloseHandle(IntPtr h); public static string Run(string exe) { SI si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); PI pi; bool ok = CreateProcessW(exe, new StringBuilder(\"\\\"\" + exe + \"\\\" -NoProfile -NonInteractive -Command \\\"Start-Sleep -Seconds 30\\\"\"), IntPtr.Zero, IntPtr.Zero, false, 0x01000000u | 0x08000000u, IntPtr.Zero, null, ref si, out pi); int err = ok ? 0 : Marshal.GetLastWin32Error(); if (ok) { CloseHandle(pi.ht); CloseHandle(pi.hp); } PI pi2; bool ok2 = CreateProcessW(exe, new StringBuilder(\"\\\"\" + exe + \"\\\" -NoProfile -NonInteractive -Command \\\"Start-Sleep -Seconds 30\\\"\"), IntPtr.Zero, IntPtr.Zero, false, 0x08000000u, IntPtr.Zero, null, ref si, out pi2); uint cpid = ok2 ? pi2.pid : 0u; if (ok2) { CloseHandle(pi2.ht); CloseHandle(pi2.hp); } return \"BREAKAWAY_OK=\" + (ok ? \"1\" : \"0\") + \";BREAKAWAY_ERR=\" + err + \";CONTAINED_PID=\" + cpid; } }'; Write-Output ([BTest]::Run(\"$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\"))";

        private const string TestSlowExitCommand = "Start-Sleep -Seconds 10";

        private static readonly object WriteLock = new object();
        private static readonly object StateLock = new object();
        private static readonly Dictionary<string, ContainedJob> ActiveJobs = new Dictionary<string, ContainedJob>(StringComparer.Ordinal);
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false, true);

        private static string _mode = null;
        private static string _pinnedHelperSha256 = null;
        private static bool _helloDone = false;
        private static string _sessionId = null;
        private static long _helloTick = 0;
        private static long _freq = Stopwatch.Frequency;
        private static bool _cutoffLocked = false;
        private static bool _cutoffBoundByParent = false;
        private static long _cutoffTicks = 0;
        private static int _jobSeq = 0;
        private static Stream _stdoutStream;

        public static int Main(string[] args)
        {
            if (args == null || args.Length != 2)
            {
                return 2;
            }
            if (args[0] == "--mode=power-status-v2")
            {
                _mode = "power-status-v2";
            }
            else if (args[0] == "--mode=controlled-self-test-v2")
            {
                _mode = "controlled-self-test-v2";
            }
            else
            {
                return 2;
            }
            const string shaPrefix = "--helper-sha256=";
            if (args[1] == null || !args[1].StartsWith(shaPrefix, StringComparison.Ordinal))
            {
                return 2;
            }
            string shaCandidate = args[1].Substring(shaPrefix.Length);
            if (!IsValidSha256Hex(shaCandidate))
            {
                return 2;
            }
            _pinnedHelperSha256 = shaCandidate;

            _stdoutStream = Console.OpenStandardOutput();
            Stream stdinStream = Console.OpenStandardInput();

            try
            {
                while (true)
                {
                    bool lineTooLong;
                    bool invalidUtf8;
                    string line = ReadBoundedLineImmediate(stdinStream, MaxControlLineBytes, out lineTooLong, out invalidUtf8);
                    if (lineTooLong)
                    {
                        // Finding 4 + Broker V4: Reject immediately on byte 4097 without waiting for newline/EOF,
                        // perform bounded verified emergency cleanup and emit emergency-cleanup-proof BEFORE
                        // the fatal frame so the parent client captures the proof before tripping protocolFault.
                        EmergencyCleanupAllJobs("CONTROL_LINE_TOO_LARGE", true);
                        WriteLine("{\"ok\":false,\"reason\":\"CONTROL_LINE_TOO_LARGE\",\"fatal\":true}");
                        Environment.Exit(1);
                    }
                    if (invalidUtf8)
                    {
                        EmergencyCleanupAllJobs("INVALID_UTF8_CONTROL_FRAME", true);
                        WriteLine("{\"ok\":false,\"reason\":\"INVALID_UTF8_CONTROL_FRAME\",\"fatal\":true}");
                        Environment.Exit(1);
                    }
                    if (line == null)
                    {
                        // Parent closed stdin pipe (or parent died): run bounded verified emergency cleanup and emit proof on stdout before exiting.
                        EmergencyCleanupAllJobs("STDIN_EOF", true);
                        Environment.Exit(0);
                    }
                    if (line.Length == 0)
                    {
                        continue;
                    }

                    bool shouldExit = HandleCommandLine(line);
                    if (shouldExit)
                    {
                        EmergencyCleanupAllJobs("SHUTDOWN_TAIL", false);
                        Environment.Exit(0);
                    }
                }
            }
            catch
            {
                EmergencyCleanupAllJobs("UNHANDLED_EXCEPTION", true);
                Environment.Exit(1);
            }
            return 0;
        }

        private static string ReadBoundedLineImmediate(Stream stream, int maxBytes, out bool tooLong, out bool invalidUtf8)
        {
            tooLong = false;
            invalidUtf8 = false;
            byte[] buf = new byte[maxBytes];
            int count = 0;
            bool sawAny = false;
            bool pendingCr = false;

            while (true)
            {
                int b = stream.ReadByte();
                if (b < 0)
                {
                    if (!sawAny)
                    {
                        return null;
                    }
                    if (pendingCr)
                    {
                        if (count >= maxBytes)
                        {
                            tooLong = true;
                            return null;
                        }
                        buf[count++] = (byte)'\r';
                    }
                    break;
                }
                sawAny = true;
                if (b == '\n')
                {
                    break;
                }
                if (pendingCr)
                {
                    if (count >= maxBytes)
                    {
                        tooLong = true;
                        return null;
                    }
                    buf[count++] = (byte)'\r';
                    pendingCr = false;
                }
                if (b == '\r')
                {
                    pendingCr = true;
                    continue;
                }
                if (count >= maxBytes)
                {
                    // Byte 4097 without a terminating newline: reject immediately.
                    tooLong = true;
                    return null;
                }
                buf[count++] = (byte)b;
            }

            try
            {
                return Utf8NoBom.GetString(buf, 0, count);
            }
            catch (DecoderFallbackException)
            {
                invalidUtf8 = true;
                return null;
            }
        }

        private static void WriteLine(string json)
        {
            byte[] payload = Utf8NoBom.GetBytes(json + "\n");
            if (payload.Length > MaxControlLineBytes + 1)
            {
                payload = Utf8NoBom.GetBytes("{\"ok\":false,\"reason\":\"RESPONSE_LINE_TOO_LARGE\"}\n");
            }
            lock (WriteLock)
            {
                _stdoutStream.Write(payload, 0, payload.Length);
                _stdoutStream.Flush();
            }
        }

        private static bool TryGetString(Dictionary<string, object> obj, string key, out string val)
        {
            object raw;
            if (obj.TryGetValue(key, out raw) && raw is string)
            {
                val = (string)raw;
                return true;
            }
            val = null;
            return false;
        }

        private static bool TryGetLong(Dictionary<string, object> obj, string key, out long val)
        {
            object raw;
            if (obj.TryGetValue(key, out raw) && raw is long)
            {
                val = (long)raw;
                return true;
            }
            val = 0;
            return false;
        }

        private static bool TryGetDouble(Dictionary<string, object> obj, string key, out double val)
        {
            object raw;
            if (obj.TryGetValue(key, out raw))
            {
                if (raw is double)
                {
                    double d = (double)raw;
                    if (!double.IsNaN(d) && !double.IsInfinity(d))
                    {
                        val = d;
                        return true;
                    }
                }
                else if (raw is long)
                {
                    val = (double)(long)raw;
                    return true;
                }
            }
            val = 0;
            return false;
        }

        private static bool TryGetBool(Dictionary<string, object> obj, string key, out bool val)
        {
            object raw;
            if (obj.TryGetValue(key, out raw) && raw is bool)
            {
                val = (bool)raw;
                return true;
            }
            val = false;
            return false;
        }

        private static bool TryConvertMsToTicksConservative(double ms, long frequency, out long ticks)
        {
            ticks = 0;
            if (frequency <= 0 || double.IsNaN(ms) || double.IsInfinity(ms))
            {
                return false;
            }
            double raw = Math.Floor((ms * (double)frequency) / 1000.0);
            if (double.IsNaN(raw) || double.IsInfinity(raw) || raw < -1e15 || raw > 1e15)
            {
                return false;
            }
            try
            {
                ticks = checked((long)raw);
                return true;
            }
            catch (OverflowException)
            {
                ticks = 0;
                return false;
            }
        }

        private static bool IsCutoffExpiredLocked()
        {
            return _cutoffLocked && Stopwatch.GetTimestamp() >= _cutoffTicks;
        }

        // Finding 3: Clamp every native wait strictly to the remaining shared absolute cutoff budget.
        private static uint GetRemainingWaitMsLocked(uint capMs)
        {
            if (!_cutoffLocked)
            {
                return capMs;
            }
            long remTicks = _cutoffTicks - Stopwatch.GetTimestamp();
            if (remTicks <= 0)
            {
                return 0;
            }
            double remMs = Math.Floor(((double)remTicks * 1000.0) / (double)_freq);
            if (remMs <= 0.0)
            {
                return 0;
            }
            if (remMs > (double)capMs)
            {
                return capMs;
            }
            return (uint)remMs;
        }

        private static bool HandleCommandLine(string line)
        {
            Dictionary<string, object> msg;
            try
            {
                msg = StrictJsonParser.ParseFlatObject(line);
            }
            catch
            {
                WriteLine("{\"ok\":false,\"reason\":\"MALFORMED_JSON\"}");
                return false;
            }

            long reqId;
            bool hasReqId = TryGetLong(msg, "reqId", out reqId);
            string reqPrefix = hasReqId ? "\"reqId\":" + reqId.ToString(CultureInfo.InvariantCulture) + "," : string.Empty;

            string cmdType;
            if (!TryGetString(msg, "type", out cmdType))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"MISSING_COMMAND_TYPE\"}");
                return false;
            }

            if (cmdType == "hello")
            {
                HandleHello(msg, reqPrefix);
                return false;
            }
            if (cmdType == "set-cleanup-cutoff")
            {
                HandleSetCleanupCutoff(msg, reqPrefix);
                return false;
            }
            if (cmdType == "launch")
            {
                HandleLaunch(msg, reqPrefix);
                return false;
            }
            if (cmdType == "resume")
            {
                HandleResume(msg, reqPrefix);
                return false;
            }
            if (cmdType == "terminate")
            {
                HandleTerminate(msg, reqPrefix);
                return false;
            }
            if (cmdType == "verify")
            {
                HandleVerify(msg, reqPrefix);
                return false;
            }
            if (cmdType == "shutdown")
            {
                HandleShutdown(reqPrefix);
                return true;
            }

            WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"UNKNOWN_COMMAND\"}");
            return false;
        }

        private static void HandleHello(Dictionary<string, object> msg, string reqPrefix)
        {
            string sessionId;
            if (!TryGetString(msg, "sessionId", out sessionId) || sessionId.Length == 0 || sessionId.Length > 80)
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"INVALID_SESSION_ID\"}");
                return;
            }
            lock (StateLock)
            {
                if (_helloDone)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"HELLO_ALREADY_COMPLETED\"}");
                    return;
                }
                _sessionId = sessionId;
                _helloTick = Stopwatch.GetTimestamp();
                _freq = Stopwatch.Frequency;
                _helloDone = true;
            }
            int pid = Process.GetCurrentProcess().Id;
            WriteLine("{" + reqPrefix +
                "\"ok\":true,\"type\":\"hello-ack\",\"protocolVersion\":6,\"brokerVersion\":5,\"emergencyCleanupProofSupported\":true,\"helperDetachedNoConsoleLaunch\":true,\"remainingProcessImageTelemetrySupported\":true,\"pinnedHelperSha256\":" + JsonEmit.Escape(_pinnedHelperSha256) + ",\"sessionId\":" + JsonEmit.Escape(_sessionId) +
                ",\"brokerPid\":" + pid.ToString(CultureInfo.InvariantCulture) +
                ",\"mode\":" + JsonEmit.Escape(_mode) +
                ",\"brokerHelloTick\":" + _helloTick.ToString(CultureInfo.InvariantCulture) +
                ",\"brokerTickFrequency\":" + _freq.ToString(CultureInfo.InvariantCulture) + "}");
        }

        private static void HandleSetCleanupCutoff(Dictionary<string, object> msg, string reqPrefix)
        {
            lock (StateLock)
            {
                if (!_helloDone)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"HELLO_REQUIRED\"}");
                    return;
                }
                if (_cutoffLocked)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CUTOFF_ALREADY_LOCKED\",\"brokerCutoffTicks\":" + _cutoffTicks.ToString(CultureInfo.InvariantCulture) + "}");
                    return;
                }
                if (msg.ContainsKey("remainingMs") || msg.ContainsKey("remainingMsFromCutoffLock") || msg.ContainsKey("timeoutMs"))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"RELATIVE_REMAINING_FORBIDDEN\"}");
                    return;
                }

                string sessionId;
                long msgHelloTick;
                long msgFreq;
                double helloSentParentMs;
                double helloRecvParentMs;
                double cleanupDeadlineParentMs;
                double cutoffDeltaFromHelloRecvMs;

                if (!TryGetString(msg, "sessionId", out sessionId) || sessionId != _sessionId)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"SESSION_MISMATCH\"}");
                    return;
                }
                if (!TryGetLong(msg, "brokerHelloTick", out msgHelloTick) || msgHelloTick != _helloTick ||
                    !TryGetLong(msg, "brokerTickFrequency", out msgFreq) || msgFreq != _freq)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLOCK_MAPPING_INVALID\"}");
                    return;
                }
                if (!TryGetDouble(msg, "helloSentParentMs", out helloSentParentMs) ||
                    !TryGetDouble(msg, "helloRecvParentMs", out helloRecvParentMs) ||
                    !TryGetDouble(msg, "cleanupDeadlineParentMs", out cleanupDeadlineParentMs) ||
                    !TryGetDouble(msg, "cutoffDeltaFromHelloRecvMs", out cutoffDeltaFromHelloRecvMs))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLOCK_MAPPING_INVALID\"}");
                    return;
                }

                double rtt = helloRecvParentMs - helloSentParentMs;
                if (double.IsNaN(rtt) || double.IsInfinity(rtt) || rtt < 0.0 || rtt > MaxHelloRttMs)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLOCK_MAPPING_INVALID\"}");
                    return;
                }

                double deltaConservativeMs = cleanupDeadlineParentMs - helloRecvParentMs;
                if (double.IsNaN(deltaConservativeMs) || double.IsInfinity(deltaConservativeMs) ||
                    Math.Abs(cutoffDeltaFromHelloRecvMs - deltaConservativeMs) > 1e-6)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLOCK_MAPPING_INVALID\"}");
                    return;
                }

                long rawDeltaTicksLong;
                long maxAllowedDeltaTicks;
                if (!TryConvertMsToTicksConservative(deltaConservativeMs, _freq, out rawDeltaTicksLong) ||
                    !TryConvertMsToTicksConservative(MaxCleanupMs, _freq, out maxAllowedDeltaTicks))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"ARITHMETIC_UNREPRESENTABLE\"}");
                    return;
                }

                long nowTicks = Stopwatch.GetTimestamp();
                long mappedTicks;
                long maxAllowedTicks;
                try
                {
                    mappedTicks = checked(_helloTick + rawDeltaTicksLong);
                    maxAllowedTicks = checked(nowTicks + maxAllowedDeltaTicks);
                }
                catch (OverflowException)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"ARITHMETIC_UNREPRESENTABLE\"}");
                    return;
                }

                long candidateTicks = mappedTicks < maxAllowedTicks ? mappedTicks : maxAllowedTicks;
                _cutoffLocked = true;
                _cutoffTicks = candidateTicks;

                if (deltaConservativeMs <= 0.0 || nowTicks >= _cutoffTicks)
                {
                    _cutoffBoundByParent = true;
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"expiredBeforeReceipt\":true,\"cutoffBoundByParent\":true,\"reason\":\"CLEANUP_ALREADY_EXPIRED\",\"brokerCutoffTicks\":" + _cutoffTicks.ToString(CultureInfo.InvariantCulture) + ",\"brokerNowTicks\":" + nowTicks.ToString(CultureInfo.InvariantCulture) + "}");
                    return;
                }

                _cutoffBoundByParent = true;
                WriteLine("{" + reqPrefix + "\"ok\":true,\"expiredBeforeReceipt\":false,\"cutoffBoundByParent\":true,\"brokerCutoffTicks\":" + _cutoffTicks.ToString(CultureInfo.InvariantCulture) + ",\"brokerNowTicks\":" + nowTicks.ToString(CultureInfo.InvariantCulture) + "}");
            }
        }

        private static bool IsValidSha256Hex(string value)
        {
            if (value == null || value.Length != 64)
            {
                return false;
            }
            for (int i = 0; i < 64; i++)
            {
                char c = value[i];
                bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
                if (!ok)
                {
                    return false;
                }
            }
            return true;
        }

        private static string ComputeFileSha256Hex(string filePath)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                byte[] digest = sha.ComputeHash(fs);
                StringBuilder sb = new StringBuilder(64);
                for (int i = 0; i < digest.Length; i++)
                {
                    sb.Append(digest[i].ToString("x2", CultureInfo.InvariantCulture));
                }
                return sb.ToString();
            }
        }

        private static bool VerifyPinnedHelperBinary(out string helperPath, out string errorReason)
        {
            helperPath = null;
            errorReason = null;
            string brokerDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            if (string.IsNullOrEmpty(brokerDir))
            {
                errorReason = "HELPER_BINARY_PATH_INVALID";
                return false;
            }
            string candidate = Path.Combine(brokerDir, HelperBinaryName);
            if (!File.Exists(candidate))
            {
                errorReason = "HELPER_BINARY_MISSING";
                return false;
            }
            string actualSha;
            try
            {
                actualSha = ComputeFileSha256Hex(candidate);
            }
            catch
            {
                errorReason = "HELPER_BINARY_READ_FAILED";
                return false;
            }
            if (!string.Equals(actualSha, _pinnedHelperSha256, StringComparison.Ordinal))
            {
                errorReason = "HELPER_BINARY_SHA256_MISMATCH";
                return false;
            }
            helperPath = candidate;
            return true;
        }

        private static bool ResolveLaunchSpecForProfile(string profile, out string appPath, out string cmdLineStr, out bool isHelperLaunch, out string errorReason)
        {
            appPath = null;
            cmdLineStr = null;
            isHelperLaunch = false;
            errorReason = null;
            if (_mode == "power-status-v2")
            {
                if (profile != "power_status_v2_exact")
                {
                    errorReason = "WORKLOAD_NOT_ALLOWED";
                    return false;
                }
                string helperPath;
                if (!VerifyPinnedHelperBinary(out helperPath, out errorReason))
                {
                    return false;
                }
                appPath = helperPath;
                cmdLineStr = "\"" + helperPath + "\"";
                isHelperLaunch = true;
                return true;
            }
            if (_mode == "controlled-self-test-v2")
            {
                if (profile == "test_power_status_v2_exact")
                {
                    string helperPath;
                    if (!VerifyPinnedHelperBinary(out helperPath, out errorReason))
                    {
                        return false;
                    }
                    appPath = helperPath;
                    cmdLineStr = "\"" + helperPath + "\"";
                    isHelperLaunch = true;
                    return true;
                }
                if (profile == "test_helper_unexpected_args")
                {
                    string helperPath;
                    if (!VerifyPinnedHelperBinary(out helperPath, out errorReason))
                    {
                        return false;
                    }
                    appPath = helperPath;
                    cmdLineStr = "\"" + helperPath + "\" --unexpected-arg";
                    isHelperLaunch = true;
                    return true;
                }
                string sysRoot = Environment.GetEnvironmentVariable("SystemRoot");
                if (string.IsNullOrEmpty(sysRoot))
                {
                    sysRoot = "C:\\Windows";
                }
                string psExe = Path.Combine(sysRoot, "System32\\WindowsPowerShell\\v1.0\\powershell.exe");
                string psCmd = null;
                if (profile == "test_helper_nonzero_exit_and_malformed_output")
                {
                    psCmd = TestMalformedOutputCommand;
                }
                else if (profile == "test_helper_oversize_output")
                {
                    psCmd = TestOversizeOutputCommand;
                }
                else if (profile == "test_helper_offline_parsing_fixture")
                {
                    psCmd = TestOfflineFixtureCommand;
                }
                else if (profile == "test_helper_unknown_parsing_fixture")
                {
                    psCmd = TestUnknownFixtureCommand;
                }
                else if (profile == "test_spawn_grandchild_and_exit_root")
                {
                    psCmd = TestGrandchildCommand;
                }
                else if (profile == "test_breakaway_attempt")
                {
                    psCmd = TestBreakawayCommand;
                }
                else if (profile == "test_slow_exit_for_cutoff")
                {
                    psCmd = TestSlowExitCommand;
                }
                if (psCmd != null)
                {
                    string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(psCmd));
                    appPath = psExe;
                    cmdLineStr = "\"" + psExe + "\" -NoProfile -NonInteractive -EncodedCommand " + encoded;
                    return true;
                }
                errorReason = "WORKLOAD_NOT_ALLOWED";
                return false;
            }
            errorReason = "WORKLOAD_NOT_ALLOWED";
            return false;
        }

        private static IntPtr BuildScrubbedEnvBlock()
        {

            StringBuilder env = new StringBuilder();
            string[] allow = new string[] { "SystemRoot", "TEMP", "TMP" };
            for (int i = 0; i < allow.Length; i++)
            {
                string val = Environment.GetEnvironmentVariable(allow[i]);
                if (!string.IsNullOrEmpty(val))
                {
                    env.Append(allow[i]);
                    env.Append('=');
                    env.Append(val);
                    env.Append('\0');
                }
            }
            env.Append('\0');
            byte[] bytes = Encoding.Unicode.GetBytes(env.ToString());
            IntPtr block = Marshal.AllocHGlobal(bytes.Length);
            Marshal.Copy(bytes, 0, block, bytes.Length);
            return block;
        }

        private static void HandleLaunch(Dictionary<string, object> msg, string reqPrefix)
        {
            string scopeId;
            string profile;
            if (!TryGetString(msg, "scopeId", out scopeId) || scopeId.Length == 0 || scopeId.Length > 80 ||
                !TryGetString(msg, "profile", out profile))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"INVALID_LAUNCH_ARGS\"}");
                return;
            }
            if (msg.ContainsKey("executable") || msg.ContainsKey("command") || msg.ContainsKey("args"))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"ARBITRARY_COMMAND_FORBIDDEN\"}");
                return;
            }

            bool simulateAssignFailure = false;
            if (msg.ContainsKey("simulateAssignFailure"))
            {
                if (_mode != "controlled-self-test-v2")
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"FAULT_HOOK_FORBIDDEN_IN_MODE\"}");
                    return;
                }
                if (!TryGetBool(msg, "simulateAssignFailure", out simulateAssignFailure))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"INVALID_LAUNCH_ARGS\"}");
                    return;
                }
            }

            string targetAppPath;
            string targetCmdLineStr;
            bool isHelperLaunch;
            string profileError;
            if (!ResolveLaunchSpecForProfile(profile, out targetAppPath, out targetCmdLineStr, out isHelperLaunch, out profileError))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":" + JsonEmit.Escape(profileError ?? "WORKLOAD_NOT_ALLOWED") + "}");
                return;
            }

            string jobId;
            lock (StateLock)
            {
                if (!_helloDone)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"HELLO_REQUIRED\"}");
                    return;
                }
                if (IsCutoffExpiredLocked())
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                    return;
                }
                if (ActiveJobs.Count >= MaxConcurrentJobs)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"BROKER_INFLIGHT_JOB_CAP\"}");
                    return;
                }
                _jobSeq++;
                jobId = "job-" + _jobSeq.ToString(CultureInfo.InvariantCulture);
            }

            IntPtr jobHandle = IntPtr.Zero;
            IntPtr envBlock = IntPtr.Zero;
            IntPtr attrList = IntPtr.Zero;
            IntPtr handlesBuf = IntPtr.Zero;
            IntPtr nulIn = IntPtr.Zero;
            IntPtr outRead = IntPtr.Zero;
            IntPtr outWrite = IntPtr.Zero;
            IntPtr errRead = IntPtr.Zero;
            IntPtr errWrite = IntPtr.Zero;
            bool attrInitialized = false;
            NativeMethods.PROCESS_INFORMATION pi = new NativeMethods.PROCESS_INFORMATION();
            bool processCreated = false;

            try
            {
                // 1. Create Win32 Job Object with KILL_ON_JOB_CLOSE ONLY (omitting BREAKAWAY_OK & SILENT_BREAKAWAY_OK).
                jobHandle = NativeMethods.CreateJobObjectW(IntPtr.Zero, null);
                if (jobHandle == IntPtr.Zero)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CREATE_JOB_FAILED\"}");
                    return;
                }

                NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION limitInfo = new NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                limitInfo.BasicLimitInformation.LimitFlags = NativeMethods.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                int limitSize = Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                IntPtr limitPtr = Marshal.AllocHGlobal(limitSize);
                try
                {
                    Marshal.StructureToPtr(limitInfo, limitPtr, false);
                    if (!NativeMethods.SetInformationJobObject(jobHandle, NativeMethods.JobObjectExtendedLimitInformation, limitPtr, (uint)limitSize))
                    {
                        WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"SET_JOB_LIMITS_FAILED\"}");
                        return;
                    }
                }
                finally
                {
                    Marshal.FreeHGlobal(limitPtr);
                }

                // 2. Per-query NUL stdin + stdout/stderr pipes with strict PROC_THREAD_ATTRIBUTE_HANDLE_LIST isolation.
                NativeMethods.SECURITY_ATTRIBUTES saInherit = new NativeMethods.SECURITY_ATTRIBUTES();
                saInherit.nLength = Marshal.SizeOf(typeof(NativeMethods.SECURITY_ATTRIBUTES));
                saInherit.bInheritHandle = 1;
                saInherit.lpSecurityDescriptor = IntPtr.Zero;

                nulIn = NativeMethods.CreateFileW(
                    "NUL",
                    NativeMethods.GENERIC_READ,
                    NativeMethods.FILE_SHARE_READ | NativeMethods.FILE_SHARE_WRITE,
                    ref saInherit,
                    NativeMethods.OPEN_EXISTING,
                    0,
                    IntPtr.Zero);
                if (nulIn == IntPtr.Zero || nulIn == NativeMethods.INVALID_HANDLE_VALUE)
                {
                    nulIn = IntPtr.Zero;
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CREATE_NUL_STDIN_FAILED\"}");
                    return;
                }

                if (!NativeMethods.CreatePipe(out outRead, out outWrite, ref saInherit, 4096) ||
                    !NativeMethods.CreatePipe(out errRead, out errWrite, ref saInherit, 4096))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CREATE_PIPE_FAILED\"}");
                    return;
                }

                NativeMethods.SetHandleInformation(outRead, NativeMethods.HANDLE_FLAG_INHERIT, 0);
                NativeMethods.SetHandleInformation(errRead, NativeMethods.HANDLE_FLAG_INHERIT, 0);

                IntPtr attrSize = IntPtr.Zero;
                NativeMethods.InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attrSize);
                attrList = Marshal.AllocHGlobal(attrSize);
                if (!NativeMethods.InitializeProcThreadAttributeList(attrList, 1, 0, ref attrSize))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"INIT_ATTR_LIST_FAILED\"}");
                    return;
                }
                attrInitialized = true;

                IntPtr[] inheritHandles = new IntPtr[] { nulIn, outWrite, errWrite };
                handlesBuf = Marshal.AllocHGlobal(inheritHandles.Length * IntPtr.Size);
                for (int i = 0; i < inheritHandles.Length; i++)
                {
                    Marshal.WriteIntPtr(handlesBuf, i * IntPtr.Size, inheritHandles[i]);
                }

                if (!NativeMethods.UpdateProcThreadAttribute(
                    attrList,
                    0,
                    NativeMethods.PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                    handlesBuf,
                    new IntPtr(inheritHandles.Length * IntPtr.Size),
                    IntPtr.Zero,
                    IntPtr.Zero))
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"UPDATE_HANDLE_LIST_FAILED\"}");
                    return;
                }

                envBlock = BuildScrubbedEnvBlock();
                StringBuilder cmdLine = new StringBuilder(targetCmdLineStr);

                NativeMethods.STARTUPINFOEX siEx = new NativeMethods.STARTUPINFOEX();
                siEx.StartupInfo.cb = Marshal.SizeOf(typeof(NativeMethods.STARTUPINFOEX));
                siEx.StartupInfo.dwFlags = NativeMethods.STARTF_USESTDHANDLES | NativeMethods.STARTF_USESHOWWINDOW;
                siEx.StartupInfo.wShowWindow = NativeMethods.SW_HIDE;
                siEx.StartupInfo.hStdInput = nulIn;
                siEx.StartupInfo.hStdOutput = outWrite;
                siEx.StartupInfo.hStdError = errWrite;
                siEx.lpAttributeList = attrList;

                uint consoleFlag = isHelperLaunch ? NativeMethods.DETACHED_PROCESS : NativeMethods.CREATE_NO_WINDOW;
                uint flags = NativeMethods.CREATE_SUSPENDED |
                             consoleFlag |
                             NativeMethods.EXTENDED_STARTUPINFO_PRESENT |
                             NativeMethods.CREATE_UNICODE_ENVIRONMENT;

                // 3. Spawn child CREATE_SUSPENDED before any execution can occur.
                processCreated = NativeMethods.CreateProcessW(
                    targetAppPath,
                    cmdLine,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    true,
                    flags,
                    envBlock,
                    null,
                    ref siEx,
                    out pi);

                SafeClose(ref nulIn);
                SafeClose(ref outWrite);
                SafeClose(ref errWrite);

                if (!processCreated)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CREATE_PROCESS_FAILED\"}");
                    return;
                }

                // 4. Assign suspended child process to Job Object; roll back with bounded wait + verified proof on failure.
                bool assigned = !simulateAssignFailure && NativeMethods.AssignProcessToJobObject(jobHandle, pi.hProcess);
                if (!assigned)
                {
                    bool termOk = NativeMethods.TerminateProcess(pi.hProcess, 1);
                    uint waitMs;
                    lock (StateLock) { waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs); }
                    bool rootExited = false;
                    if (waitMs > 0)
                    {
                        rootExited = NativeMethods.WaitForSingleObject(pi.hProcess, waitMs) == NativeMethods.WAIT_OBJECT_0;
                    }
                    else
                    {
                        rootExited = NativeMethods.WaitForSingleObject(pi.hProcess, 0) == NativeMethods.WAIT_OBJECT_0;
                    }
                    bool inBudget;
                    lock (StateLock) { inBudget = !IsCutoffExpiredLocked(); }
                    bool verifiedRollback = termOk && rootExited && inBudget;
                    SafeClose(ref pi.hThread);
                    SafeClose(ref pi.hProcess);
                    SafeClose(ref jobHandle);
                    SafeClose(ref outRead);
                    SafeClose(ref errRead);
                    WriteLine("{" + reqPrefix +
                        "\"ok\":false,\"rolledBack\":" + (verifiedRollback ? "true" : "false") +
                        ",\"verified\":" + (verifiedRollback ? "true" : "false") +
                        ",\"rootExited\":" + (rootExited ? "true" : "false") +
                        ",\"remainingPids\":" + (verifiedRollback ? "[]" : "[" + pi.dwProcessId.ToString(CultureInfo.InvariantCulture) + "]") +
                        ",\"pid\":" + pi.dwProcessId.ToString(CultureInfo.InvariantCulture) +
                        ",\"reason\":\"ASSIGN_TO_JOB_FAILED_ROLLED_BACK\"}");
                    return;
                }

                // 5. Finding 1: Keep main thread CREATE_SUSPENDED until parent registers ownership and sends explicit 'resume'.
                ContainedJob job = new ContainedJob();
                job.JobId = jobId;
                job.ScopeId = scopeId;
                job.Pid = (int)pi.dwProcessId;
                job.JobHandle = jobHandle;
                job.ProcessHandle = pi.hProcess;
                job.ThreadHandle = pi.hThread;
                job.OutReadHandle = outRead;
                job.ErrReadHandle = errRead;
                job.Suspended = true;

                lock (StateLock)
                {
                    if (IsCutoffExpiredLocked())
                    {
                        NativeMethods.TerminateJobObject(jobHandle, 1);
                        bool rootExited = NativeMethods.WaitForSingleObject(pi.hProcess, 0) == NativeMethods.WAIT_OBJECT_0;
                        SafeClose(ref pi.hThread);
                        SafeClose(ref pi.hProcess);
                        SafeClose(ref jobHandle);
                        SafeClose(ref outRead);
                        SafeClose(ref errRead);
                        WriteLine("{" + reqPrefix + "\"ok\":false,\"rolledBack\":false,\"verified\":false,\"rootExited\":" + (rootExited ? "true" : "false") + ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) + ",\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                        return;
                    }
                    ActiveJobs[jobId] = job;
                }

                // Transfer ownership of all job handles to ActiveJobs[jobId] while still suspended.
                jobHandle = IntPtr.Zero;
                pi.hProcess = IntPtr.Zero;
                pi.hThread = IntPtr.Zero;
                outRead = IntPtr.Zero;
                errRead = IntPtr.Zero;

                WriteLine("{" + reqPrefix +
                    "\"ok\":true,\"state\":\"suspended\",\"jobId\":" + JsonEmit.Escape(jobId) +
                    ",\"scopeId\":" + JsonEmit.Escape(scopeId) +
                    ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) +
                    ",\"identityToken\":" + JsonEmit.Escape(_sessionId + ":" + jobId + ":" + job.Pid.ToString(CultureInfo.InvariantCulture)) +
                    ",\"preExecutionBound\":true,\"survivesWorkerTermination\":true}");
            }
            finally
            {
                if (attrInitialized && attrList != IntPtr.Zero)
                {
                    NativeMethods.DeleteProcThreadAttributeList(attrList);
                }
                if (attrList != IntPtr.Zero) Marshal.FreeHGlobal(attrList);
                if (handlesBuf != IntPtr.Zero) Marshal.FreeHGlobal(handlesBuf);
                if (envBlock != IntPtr.Zero) Marshal.FreeHGlobal(envBlock);
                SafeClose(ref nulIn);
                SafeClose(ref outWrite);
                SafeClose(ref errWrite);
                SafeClose(ref outRead);
                SafeClose(ref errRead);
                SafeClose(ref pi.hThread);
                SafeClose(ref pi.hProcess);
                SafeClose(ref jobHandle);
            }
        }

        // Finding 1: Explicit second-phase 'resume' command called ONLY after parent coordinator registration succeeds.
        private static void HandleResume(Dictionary<string, object> msg, string reqPrefix)
        {
            string jobId;
            if (!TryGetString(msg, "jobId", out jobId) || jobId.Length == 0)
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"MISSING_JOB_ID\"}");
                return;
            }

            ContainedJob job;
            IntPtr threadHandle = IntPtr.Zero;
            IntPtr outRead = IntPtr.Zero;
            IntPtr errRead = IntPtr.Zero;

            lock (StateLock)
            {
                if (!_helloDone)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"HELLO_REQUIRED\"}");
                    return;
                }
                if (IsCutoffExpiredLocked())
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                    return;
                }
                if (!ActiveJobs.TryGetValue(jobId, out job) || job.HandlesClosed)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"UNKNOWN_OR_CLOSED_JOB\"}");
                    return;
                }
                if (!job.Suspended || job.ThreadHandle == IntPtr.Zero)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"reason\":\"JOB_NOT_SUSPENDED\"}");
                    return;
                }

                job.Suspended = false;
                threadHandle = job.ThreadHandle;
                outRead = job.OutReadHandle;
                errRead = job.ErrReadHandle;
                job.ThreadHandle = IntPtr.Zero;
                job.OutReadHandle = IntPtr.Zero;
                job.ErrReadHandle = IntPtr.Zero;
            }

            uint prevSuspend = NativeMethods.ResumeThread(threadHandle);
            SafeClose(ref threadHandle);
            if (prevSuspend == 0xFFFFFFFFu)
            {
                bool killed = false;
                bool rootExited = false;
                bool inBudget = false;
                lock (StateLock)
                {
                    if (!job.HandlesClosed)
                    {
                        killed = NativeMethods.TerminateJobObject(job.JobHandle, 1);
                        uint waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);
                        if (waitMs > 0)
                        {
                            rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, waitMs) == NativeMethods.WAIT_OBJECT_0;
                        }
                        else
                        {
                            rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, 0) == NativeMethods.WAIT_OBJECT_0;
                        }
                        inBudget = !IsCutoffExpiredLocked();
                        CloseJobHandles(job);
                        ActiveJobs.Remove(jobId);
                    }
                }
                SafeClose(ref outRead);
                SafeClose(ref errRead);
                bool verifiedRollback = killed && rootExited && inBudget;
                WriteLine("{" + reqPrefix +
                    "\"ok\":false,\"jobId\":" + JsonEmit.Escape(jobId) +
                    ",\"rolledBack\":" + (verifiedRollback ? "true" : "false") +
                    ",\"verified\":" + (verifiedRollback ? "true" : "false") +
                    ",\"reason\":\"RESUME_THREAD_FAILED\"}");
                return;
            }

            StartJobMonitor(job, outRead, errRead);
            WriteLine("{" + reqPrefix +
                "\"ok\":true,\"state\":\"running\",\"jobId\":" + JsonEmit.Escape(jobId) +
                ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) + "}");
        }

        private static void StartJobMonitor(ContainedJob job, IntPtr outRead, IntPtr errRead)
        {
            Thread monitor = new Thread(delegate()
            {
                Thread tOut = new Thread(delegate() { DrainBoundedPipe(job, outRead, true); });
                Thread tErr = new Thread(delegate() { DrainBoundedPipe(job, errRead, false); });
                tOut.IsBackground = true;
                tErr.IsBackground = true;
                tOut.Start();
                tErr.Start();

                IntPtr procHandle;
                lock (StateLock)
                {
                    procHandle = job.HandlesClosed ? IntPtr.Zero : job.ProcessHandle;
                }
                uint exitCode = NativeMethods.STILL_ACTIVE;
                if (procHandle != IntPtr.Zero)
                {
                    NativeMethods.WaitForSingleObject(procHandle, 0xFFFFFFFFu);
                    NativeMethods.GetExitCodeProcess(procHandle, out exitCode);
                }

                tOut.Join(2000);
                tErr.Join(2000);

                string stdoutStr;
                string stderrStr;
                int totalBytes;
                bool exceeded;
                lock (job.OutputLock)
                {
                    stdoutStr = Utf8NoBom.GetString(job.StdoutBytes.ToArray());
                    stderrStr = Utf8NoBom.GetString(job.StderrBytes.ToArray());
                    totalBytes = job.TotalOutputBytes;
                    exceeded = job.OutputBudgetExceeded;
                }

                WriteLine("{\"type\":\"job-exited\",\"jobId\":" + JsonEmit.Escape(job.JobId) +
                    ",\"scopeId\":" + JsonEmit.Escape(job.ScopeId) +
                    ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) +
                    ",\"exitCode\":" + exitCode.ToString(CultureInfo.InvariantCulture) +
                    ",\"stdout\":" + JsonEmit.Escape(stdoutStr) +
                    ",\"stderr\":" + JsonEmit.Escape(stderrStr) +
                    ",\"outputBytes\":" + totalBytes.ToString(CultureInfo.InvariantCulture) +
                    ",\"outputBudgetExceeded\":" + (exceeded ? "true" : "false") + "}");
            });
            monitor.IsBackground = true;
            monitor.Start();
        }

        private static void DrainBoundedPipe(ContainedJob job, IntPtr readHandle, bool isStdout)
        {
            try
            {
                byte[] chunk = new byte[512];
                while (true)
                {
                    uint readCount;
                    bool ok = NativeMethods.ReadFile(readHandle, chunk, (uint)chunk.Length, out readCount, IntPtr.Zero);
                    if (!ok || readCount == 0)
                    {
                        break;
                    }
                    lock (job.OutputLock)
                    {
                        int remaining = MaxChildOutputBytes - job.TotalOutputBytes;
                        if (remaining <= 0)
                        {
                            job.OutputBudgetExceeded = true;
                        }
                        else if ((int)readCount > remaining)
                        {
                            if (isStdout) job.StdoutBytes.Write(chunk, 0, remaining);
                            else job.StderrBytes.Write(chunk, 0, remaining);
                            job.TotalOutputBytes = MaxChildOutputBytes;
                            job.OutputBudgetExceeded = true;
                        }
                        else
                        {
                            if (isStdout) job.StdoutBytes.Write(chunk, 0, (int)readCount);
                            else job.StderrBytes.Write(chunk, 0, (int)readCount);
                            job.TotalOutputBytes += (int)readCount;
                        }
                    }
                }
            }
            finally
            {
                SafeClose(ref readHandle);
            }
        }

        private static void HandleTerminate(Dictionary<string, object> msg, string reqPrefix)
        {
            string jobId;
            if (!TryGetString(msg, "jobId", out jobId))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"MISSING_JOB_ID\"}");
                return;
            }
            ContainedJob job;
            bool expiredAfter = false;
            lock (StateLock)
            {
                if (IsCutoffExpiredLocked())
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                    return;
                }
                if (!ActiveJobs.TryGetValue(jobId, out job) || job.HandlesClosed)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":true,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"alreadyClosed\":true}");
                    return;
                }
                bool killed = NativeMethods.TerminateJobObject(job.JobHandle, 1);
                if (!killed)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"reason\":\"TERMINATE_JOB_FAILED\"}");
                    return;
                }
                // Finding 3: Clamp WaitForSingleObject strictly to the remaining shared absolute budget.
                uint waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);
                if (waitMs > 0)
                {
                    NativeMethods.WaitForSingleObject(job.ProcessHandle, waitMs);
                }
                expiredAfter = IsCutoffExpiredLocked();
            }
            if (expiredAfter)
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"terminated\":true,\"inBudget\":false,\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                return;
            }
            WriteLine("{" + reqPrefix + "\"ok\":true,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"terminated\":true,\"inBudget\":true}");
        }

        private static bool QueryJobPids(IntPtr jobHandle, out uint assignedCount, out List<long> pids)
        {
            int unusedErr;
            return QueryJobPids(jobHandle, out assignedCount, out pids, out unusedErr);
        }

        private static bool QueryJobPids(IntPtr jobHandle, out uint assignedCount, out List<long> pids, out int lastWin32Error)
        {
            assignedCount = 0;
            pids = new List<long>();
            lastWin32Error = 0;
            int capacity = 64;
            for (int attempt = 0; attempt < 4; attempt++)
            {
                int bufSize = 8 + capacity * IntPtr.Size;
                IntPtr buf = Marshal.AllocHGlobal(bufSize);
                try
                {
                    uint retLen;
                    bool ok = NativeMethods.QueryInformationJobObject(
                        jobHandle,
                        NativeMethods.JobObjectBasicProcessIdList,
                        buf,
                        (uint)bufSize,
                        out retLen);
                    if (!ok)
                    {
                        int err = Marshal.GetLastWin32Error();
                        lastWin32Error = err;
                        if (err == NativeMethods.ERROR_MORE_DATA)
                        {
                            capacity *= 2;
                            continue;
                        }
                        return false;
                    }
                    assignedCount = (uint)Marshal.ReadInt32(buf, 0);
                    uint inList = (uint)Marshal.ReadInt32(buf, 4);
                    for (uint i = 0; i < inList; i++)
                    {
                        long p = Marshal.ReadIntPtr(buf, 8 + (int)i * IntPtr.Size).ToInt64();
                        if (p > 0)
                        {
                            pids.Add(p);
                        }
                    }
                    return true;
                }
                finally
                {
                    Marshal.FreeHGlobal(buf);
                }
            }
            return false;
        }

        // Strictly read-only bounded process-image telemetry for non-empty verify snapshots (max 8 PIDs, basename only).
        private static string BuildRemainingProcessImagesJson(List<long> pids)
        {
            if (pids == null || pids.Count == 0)
            {
                return "[]";
            }
            StringBuilder sb = new StringBuilder();
            sb.Append("[");
            int limit = pids.Count < 8 ? pids.Count : 8;
            for (int i = 0; i < limit; i++)
            {
                if (i > 0) sb.Append(",");
                long pid = pids[i];
                string imageName = null;
                int err = 0;
                if (pid > 0 && pid <= uint.MaxValue)
                {
                    IntPtr hProc = NativeMethods.OpenProcess(NativeMethods.PROCESS_QUERY_LIMITED_INFORMATION, false, (uint)pid);
                    if (hProc == IntPtr.Zero)
                    {
                        err = Marshal.GetLastWin32Error();
                    }
                    else
                    {
                        try
                        {
                            StringBuilder pathBuf = new StringBuilder(260);
                            uint size = (uint)pathBuf.Capacity;
                            if (NativeMethods.QueryFullProcessImageNameW(hProc, 0, pathBuf, ref size) && size > 0)
                            {
                                string full = pathBuf.ToString();
                                int slash = full.LastIndexOf('\\');
                                string leaf = slash >= 0 && slash + 1 < full.Length ? full.Substring(slash + 1) : full;
                                if (leaf.Length > 128) leaf = leaf.Substring(0, 128);
                                imageName = leaf;
                            }
                            else
                            {
                                err = Marshal.GetLastWin32Error();
                            }
                        }
                        finally
                        {
                            NativeMethods.CloseHandle(hProc);
                        }
                    }
                }
                sb.Append("{\"pid\":");
                sb.Append(pid.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"image\":");
                sb.Append(imageName == null ? "null" : JsonEmit.Escape(imageName));
                sb.Append(",\"win32Error\":");
                sb.Append(imageName == null && err > 0 ? err.ToString(CultureInfo.InvariantCulture) : "null");
                sb.Append("}");
            }
            sb.Append("]");
            return sb.ToString();
        }

        private static void HandleVerify(Dictionary<string, object> msg, string reqPrefix)
        {
            string jobId;
            if (!TryGetString(msg, "jobId", out jobId))
            {
                WriteLine("{" + reqPrefix + "\"ok\":false,\"reason\":\"MISSING_JOB_ID\"}");
                return;
            }
            lock (StateLock)
            {
                if (IsCutoffExpiredLocked())
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"exited\":false,\"verified\":false,\"descendantsChecked\":false,\"rootExited\":false,\"remainingPids\":[],\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                    return;
                }
                ContainedJob job;
                if (!ActiveJobs.TryGetValue(jobId, out job) || job.HandlesClosed)
                {
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"exited\":false,\"verified\":false,\"descendantsChecked\":false,\"rootExited\":false,\"remainingPids\":[],\"reason\":\"UNKNOWN_OR_CLOSED_JOB\"}");
                    return;
                }

                uint assignedCount;
                List<long> pids;
                int queryWin32Error;
                bool queried = QueryJobPids(job.JobHandle, out assignedCount, out pids, out queryWin32Error);
                if (!queried)
                {
                    List<long> fallback = new List<long>();
                    fallback.Add(job.Pid);
                    WriteLine("{" + reqPrefix + "\"ok\":true,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"exited\":false,\"verified\":false,\"descendantsChecked\":false,\"rootExited\":false,\"remainingPids\":" + JsonEmit.IntArray(fallback) + ",\"remainingProcessImages\":[],\"win32Error\":" + queryWin32Error.ToString(CultureInfo.InvariantCulture) + ",\"reason\":\"JOB_QUERY_FAILED\"}");
                    return;
                }

                bool rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, 0) == NativeMethods.WAIT_OBJECT_0;

                // Finding 3: Recheck cutoff BEFORE accepting proof; late proof is invalid.
                if (IsCutoffExpiredLocked())
                {
                    if (pids.Count == 0)
                    {
                        pids.Add(job.Pid);
                    }
                    WriteLine("{" + reqPrefix + "\"ok\":false,\"jobId\":" + JsonEmit.Escape(jobId) + ",\"exited\":false,\"verified\":false,\"descendantsChecked\":false,\"rootExited\":false,\"lateAfterCutoff\":true,\"remainingPids\":" + JsonEmit.IntArray(pids) + ",\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                    return;
                }

                bool exited = assignedCount == 0 && pids.Count == 0 && rootExited;
                if (exited)
                {
                    CloseJobHandles(job);
                    ActiveJobs.Remove(jobId);
                }
                else if (pids.Count == 0)
                {
                    pids.Add(job.Pid);
                }

                string imagesJson = exited ? "[]" : BuildRemainingProcessImagesJson(pids);
                string verifyFrame = "{" + reqPrefix +
                    "\"ok\":true,\"jobId\":" + JsonEmit.Escape(jobId) +
                    ",\"exited\":" + (exited ? "true" : "false") +
                    ",\"verified\":true,\"descendantsChecked\":true" +
                    ",\"rootExited\":" + (rootExited ? "true" : "false") +
                    ",\"assignedCount\":" + assignedCount.ToString(CultureInfo.InvariantCulture) +
                    ",\"remainingPids\":" + JsonEmit.IntArray(pids) +
                    ",\"remainingProcessImages\":" + imagesJson +
                    ",\"win32Error\":null" +
                    ",\"reason\":" + (exited ? "null" : "\"OWNED_TREE_REMAINS\"") + "}";
                if (Utf8NoBom.GetByteCount(verifyFrame) > MaxControlLineBytes)
                {
                    verifyFrame = "{" + reqPrefix +
                        "\"ok\":true,\"jobId\":" + JsonEmit.Escape(jobId) +
                        ",\"exited\":" + (exited ? "true" : "false") +
                        ",\"verified\":true,\"descendantsChecked\":true" +
                        ",\"rootExited\":" + (rootExited ? "true" : "false") +
                        ",\"assignedCount\":" + assignedCount.ToString(CultureInfo.InvariantCulture) +
                        ",\"remainingPids\":" + JsonEmit.IntArray(pids) +
                        ",\"remainingProcessImages\":[],\"remainingProcessImagesTruncated\":true" +
                        ",\"win32Error\":null" +
                        ",\"reason\":" + (exited ? "null" : "\"OWNED_TREE_REMAINS\"") + "}";
                }
                WriteLine(verifyFrame);
            }
        }

        private static void HandleShutdown(string reqPrefix)
        {
            List<string> remainingJobs = new List<string>();
            bool allVerifiedEmpty = true;
            bool expired = false;
            lock (StateLock)
            {
                List<ContainedJob> snapshot = new List<ContainedJob>(ActiveJobs.Values);
                for (int i = 0; i < snapshot.Count; i++)
                {
                    ContainedJob job = snapshot[i];
                    if (job.HandlesClosed) continue;

                    // Finding 3: Recheck remaining budget BEFORE EVERY subsequent job in the loop.
                    if (expired || IsCutoffExpiredLocked())
                    {
                        expired = true;
                        allVerifiedEmpty = false;
                        remainingJobs.Add(job.JobId);
                        // Preserve emergency handle-close cleanup without waiting or claiming in-budget proof.
                        try { NativeMethods.TerminateJobObject(job.JobHandle, 1); } catch { }
                        CloseJobHandles(job);
                        ActiveJobs.Remove(job.JobId);
                        continue;
                    }

                    NativeMethods.TerminateJobObject(job.JobHandle, 1);
                    uint waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);
                    if (waitMs > 0)
                    {
                        NativeMethods.WaitForSingleObject(job.ProcessHandle, waitMs);
                    }

                    // Recheck BEFORE collecting proof.
                    if (IsCutoffExpiredLocked())
                    {
                        expired = true;
                        allVerifiedEmpty = false;
                        remainingJobs.Add(job.JobId);
                        CloseJobHandles(job);
                        ActiveJobs.Remove(job.JobId);
                        continue;
                    }

                    uint assigned;
                    List<long> pids;
                    bool ok = QueryJobPids(job.JobHandle, out assigned, out pids);
                    bool rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, 0) == NativeMethods.WAIT_OBJECT_0;

                    // Recheck AFTER collecting proof before accepting it as in-budget verified.
                    if (IsCutoffExpiredLocked())
                    {
                        expired = true;
                        allVerifiedEmpty = false;
                        remainingJobs.Add(job.JobId);
                    }
                    else if (!ok || assigned != 0 || pids.Count != 0 || !rootExited)
                    {
                        allVerifiedEmpty = false;
                        remainingJobs.Add(job.JobId);
                    }

                    CloseJobHandles(job);
                    ActiveJobs.Remove(job.JobId);
                }
                if (IsCutoffExpiredLocked())
                {
                    expired = true;
                }
            }
            bool inBudgetVerified = !expired && allVerifiedEmpty;
            WriteLine("{" + reqPrefix +
                "\"ok\":true,\"shutdown\":true" +
                ",\"expiredBeforeOrDuringShutdown\":" + (expired ? "true" : "false") +
                ",\"inBudgetVerified\":" + (inBudgetVerified ? "true" : "false") +
                ",\"allVerifiedEmpty\":" + (inBudgetVerified ? "true" : "false") +
                ",\"unresolvedCount\":" + remainingJobs.Count.ToString(CultureInfo.InvariantCulture) + "}");
        }

        private static void EmergencyCleanupAllJobs(string trigger, bool emitProof)
        {
            List<string> jobEntries = new List<string>();
            bool allVerifiedEmpty = true;
            bool expired = false;
            int unresolvedCount = 0;
            bool cutoffBoundByParentSnapshot = false;
            long cutoffTicksSnapshot = 0;
            string sessionIdSnapshot = string.Empty;

            lock (StateLock)
            {
                sessionIdSnapshot = _sessionId != null ? _sessionId : string.Empty;
                if (!_cutoffLocked)
                {
                    // Best-effort local 5000ms fallback for unexpected emergencies without prior parent cutoff binding.
                    // Never sets _cutoffBoundByParent=true so controlled checks reject unbound proofs.
                    long nowTicks = Stopwatch.GetTimestamp();
                    long fallbackDeltaTicks;
                    if (TryConvertMsToTicksConservative(MaxCleanupMs, _freq, out fallbackDeltaTicks))
                    {
                        try
                        {
                            _cutoffTicks = checked(nowTicks + fallbackDeltaTicks);
                            _cutoffLocked = true;
                        }
                        catch (OverflowException)
                        {
                            _cutoffTicks = nowTicks;
                            _cutoffLocked = true;
                            expired = true;
                        }
                    }
                    else
                    {
                        _cutoffTicks = nowTicks;
                        _cutoffLocked = true;
                        expired = true;
                    }
                }
                cutoffBoundByParentSnapshot = _cutoffBoundByParent;
                cutoffTicksSnapshot = _cutoffTicks;

                List<ContainedJob> snapshot = new List<ContainedJob>(ActiveJobs.Values);
                for (int i = 0; i < snapshot.Count; i++)
                {
                    ContainedJob job = snapshot[i];
                    if (job.HandlesClosed) continue;

                    string identityToken = sessionIdSnapshot + ":" + job.JobId + ":" + job.Pid.ToString(CultureInfo.InvariantCulture);

                    if (expired || IsCutoffExpiredLocked())
                    {
                        expired = true;
                        allVerifiedEmpty = false;
                        unresolvedCount++;
                        try { NativeMethods.TerminateJobObject(job.JobHandle, 1); } catch { }
                        CloseJobHandles(job);
                        ActiveJobs.Remove(job.JobId);

                        List<long> expPids = new List<long>();
                        expPids.Add(job.Pid);
                        jobEntries.Add("{\"jobId\":" + JsonEmit.Escape(job.JobId) +
                            ",\"scopeId\":" + JsonEmit.Escape(job.ScopeId) +
                            ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) +
                            ",\"identityToken\":" + JsonEmit.Escape(identityToken) +
                            ",\"exited\":false,\"verified\":false,\"rootExited\":false,\"descendantsChecked\":false,\"assignedCount\":1" +
                            ",\"remainingPids\":" + JsonEmit.IntArray(expPids) +
                            ",\"lateAfterCutoff\":true,\"reason\":\"CLEANUP_ALREADY_EXPIRED\"}");
                        continue;
                    }

                    try { NativeMethods.TerminateJobObject(job.JobHandle, 1); } catch { }

                    uint rootWaitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);
                    if (rootWaitMs > 0)
                    {
                        NativeMethods.WaitForSingleObject(job.ProcessHandle, rootWaitMs);
                    }

                    // Broker V4 versioned bounded descendant-drain polling loop under one immutable cutoff.
                    bool jobExited = false;
                    bool jobVerified = false;
                    bool rootExited = false;
                    bool descendantsChecked = false;
                    bool lateAfterCutoff = false;
                    uint assignedCount = 1;
                    List<long> remainingPids = new List<long>();
                    string jobReason = "OWNED_TREE_REMAINS";

                    while (true)
                    {
                        if (IsCutoffExpiredLocked())
                        {
                            expired = true;
                            lateAfterCutoff = true;
                            jobReason = "CLEANUP_ALREADY_EXPIRED";
                            break;
                        }

                        uint qAssigned;
                        List<long> qPids;
                        bool queried = QueryJobPids(job.JobHandle, out qAssigned, out qPids);
                        if (!queried)
                        {
                            descendantsChecked = false;
                            jobVerified = false;
                            assignedCount = 1;
                            remainingPids = new List<long>();
                            remainingPids.Add(job.Pid);
                            jobReason = "JOB_QUERY_FAILED";
                            break;
                        }

                        rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, 0) == NativeMethods.WAIT_OBJECT_0;

                        if (IsCutoffExpiredLocked())
                        {
                            expired = true;
                            lateAfterCutoff = true;
                            descendantsChecked = false;
                            jobVerified = false;
                            assignedCount = qAssigned;
                            remainingPids = qPids;
                            jobReason = "CLEANUP_ALREADY_EXPIRED";
                            break;
                        }

                        descendantsChecked = true;
                        assignedCount = qAssigned;
                        remainingPids = qPids;

                        if (assignedCount == 0 && remainingPids.Count == 0 && rootExited)
                        {
                            jobExited = true;
                            jobVerified = true;
                            jobReason = null;
                            break;
                        }

                        uint remSleep = GetRemainingWaitMsLocked(EmergencyPollSliceMs);
                        if (remSleep == 0)
                        {
                            if (IsCutoffExpiredLocked())
                            {
                                expired = true;
                                lateAfterCutoff = true;
                                jobReason = "CLEANUP_ALREADY_EXPIRED";
                            }
                            else
                            {
                                jobReason = "OWNED_TREE_REMAINS";
                            }
                            break;
                        }
                        Thread.Sleep((int)remSleep);
                    }

                    if (!jobExited || !jobVerified || !rootExited || !descendantsChecked || lateAfterCutoff)
                    {
                        allVerifiedEmpty = false;
                        unresolvedCount++;
                        if (remainingPids.Count == 0)
                        {
                            remainingPids.Add(job.Pid);
                        }
                    }

                    CloseJobHandles(job);
                    ActiveJobs.Remove(job.JobId);

                    jobEntries.Add("{\"jobId\":" + JsonEmit.Escape(job.JobId) +
                        ",\"scopeId\":" + JsonEmit.Escape(job.ScopeId) +
                        ",\"pid\":" + job.Pid.ToString(CultureInfo.InvariantCulture) +
                        ",\"identityToken\":" + JsonEmit.Escape(identityToken) +
                        ",\"exited\":" + (jobExited ? "true" : "false") +
                        ",\"verified\":" + (jobVerified ? "true" : "false") +
                        ",\"rootExited\":" + (rootExited ? "true" : "false") +
                        ",\"descendantsChecked\":" + (descendantsChecked ? "true" : "false") +
                        ",\"assignedCount\":" + assignedCount.ToString(CultureInfo.InvariantCulture) +
                        ",\"remainingPids\":" + JsonEmit.IntArray(remainingPids) +
                        ",\"lateAfterCutoff\":" + (lateAfterCutoff ? "true" : "false") +
                        ",\"reason\":" + (jobReason == null ? "null" : JsonEmit.Escape(jobReason)) + "}");
                }

                if (IsCutoffExpiredLocked())
                {
                    expired = true;
                }
                ActiveJobs.Clear();
            }

            if (!emitProof)
            {
                return;
            }

            bool inBudgetVerified = !expired && allVerifiedEmpty && unresolvedCount == 0;
            StringBuilder jobsJson = new StringBuilder();
            jobsJson.Append('[');
            for (int i = 0; i < jobEntries.Count; i++)
            {
                if (i > 0) jobsJson.Append(',');
                jobsJson.Append(jobEntries[i]);
            }
            jobsJson.Append(']');

            string proofJson = "{\"type\":\"emergency-cleanup-proof\"" +
                ",\"trigger\":" + JsonEmit.Escape(trigger) +
                ",\"sessionId\":" + JsonEmit.Escape(sessionIdSnapshot) +
                ",\"cutoffBoundByParent\":" + (cutoffBoundByParentSnapshot ? "true" : "false") +
                ",\"brokerCutoffTicks\":" + cutoffTicksSnapshot.ToString(CultureInfo.InvariantCulture) +
                ",\"expiredBeforeOrDuringCleanup\":" + (expired ? "true" : "false") +
                ",\"inBudgetVerified\":" + (inBudgetVerified ? "true" : "false") +
                ",\"allVerifiedEmpty\":" + (inBudgetVerified ? "true" : "false") +
                ",\"unresolvedCount\":" + unresolvedCount.ToString(CultureInfo.InvariantCulture) +
                ",\"jobs\":" + jobsJson.ToString() + "}";

            // Bound UTF-8 byte length BEFORE emitting; oversized proof stays strictly negative and never clears debt.
            if (Utf8NoBom.GetByteCount(proofJson) > MaxControlLineBytes)
            {
                int compactUnresolved = unresolvedCount > 0 ? unresolvedCount : (jobEntries.Count > 0 ? jobEntries.Count : 1);
                proofJson = "{\"type\":\"emergency-cleanup-proof\"" +
                    ",\"trigger\":" + JsonEmit.Escape(trigger) +
                    ",\"sessionId\":" + JsonEmit.Escape(sessionIdSnapshot) +
                    ",\"cutoffBoundByParent\":" + (cutoffBoundByParentSnapshot ? "true" : "false") +
                    ",\"brokerCutoffTicks\":" + cutoffTicksSnapshot.ToString(CultureInfo.InvariantCulture) +
                    ",\"expiredBeforeOrDuringCleanup\":true" +
                    ",\"inBudgetVerified\":false" +
                    ",\"allVerifiedEmpty\":false" +
                    ",\"unresolvedCount\":" + compactUnresolved.ToString(CultureInfo.InvariantCulture) +
                    ",\"reason\":\"PROOF_FRAME_TOO_LARGE\",\"jobs\":[]}";
            }

            WriteLine(proofJson);
        }

        private static void CloseJobHandles(ContainedJob job)
        {
            if (job.HandlesClosed) return;
            job.HandlesClosed = true;
            SafeClose(ref job.ThreadHandle);
            SafeClose(ref job.OutReadHandle);
            SafeClose(ref job.ErrReadHandle);
            SafeClose(ref job.JobHandle);
            SafeClose(ref job.ProcessHandle);
        }

        private static void SafeClose(ref IntPtr handle)
        {
            if (handle != IntPtr.Zero && handle != NativeMethods.INVALID_HANDLE_VALUE)
            {
                NativeMethods.CloseHandle(handle);
                handle = IntPtr.Zero;
            }
        }
    }
}
