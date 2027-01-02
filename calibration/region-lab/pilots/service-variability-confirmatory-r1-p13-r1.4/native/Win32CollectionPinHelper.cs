// SOURCE-ONLY CANDIDATE (Stage 2A, Design R10 d84e6ad1...) — NOT COMPILED, NOT LOADED, NOT EXECUTED.
// Target compiler (for separate Stage 2B authorization only):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe (SHA-256 eca02e6b...)
// Target C# dialect: C# 5 / .NET Framework 4.0 x64 (no string interpolation, no out var, no nameof).
// Holds a non-deletable, non-writable Win32 read handle (GENERIC_READ, FILE_SHARE_READ) and duplicates
// it into the parent Node.js process as hParentPin so EBUSY protection survives helper death (GAP-7, GAP-14).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace StressForge.RegionPilot.CollectionPinHelperR13
{
    internal static class PinConstants
    {
        public const string ContractVersion = "RL_SV_CONFIRMATORY_COLLECTION_PIN_V1";
        public const string OkToken = "PIN_INTACT_CONFIRMED";
        public const int SelfDestructWatchdogMs = 30000;
        public const int MaxNdjsonLineChars = 16384;

        public const uint GENERIC_READ = 0x80000000U;
        public const uint FILE_SHARE_READ = 0x00000001U; // Strictly NO FILE_SHARE_WRITE and NO FILE_SHARE_DELETE.
        public const uint OPEN_EXISTING = 3U;
        public const uint FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000U;
        public const uint FILE_ATTRIBUTE_NORMAL = 0x00000080U;
        public const uint FILE_ATTRIBUTE_DIRECTORY = 0x00000010U;
        public const uint FILE_ATTRIBUTE_REPARSE_POINT = 0x00000400U;
        public const uint PROCESS_DUP_HANDLE = 0x0040U;
        public const uint DUPLICATE_CLOSE_SOURCE = 0x00000001U;
        public const uint DUPLICATE_SAME_ACCESS = 0x00000002U;
        public const uint VOLUME_NAME_DOS = 0x0U;
        public static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);
    }

    internal static class PinNative
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct FILETIME
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct BY_HANDLE_FILE_INFORMATION
        {
            public uint dwFileAttributes;
            public FILETIME ftCreationTime;
            public FILETIME ftLastAccessTime;
            public FILETIME ftLastWriteTime;
            public uint dwVolumeSerialNumber;
            public uint nFileSizeHigh;
            public uint nFileSizeLow;
            public uint nNumberOfLinks;
            public uint nFileIndexHigh;
            public uint nFileIndexLow;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr CreateFileW(
            string lpFileName,
            uint dwDesiredAccess,
            uint dwShareMode,
            IntPtr lpSecurityAttributes,
            uint dwCreationDisposition,
            uint dwFlagsAndAttributes,
            IntPtr hTemplateFile);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetFileInformationByHandle(
            IntPtr hFile,
            out BY_HANDLE_FILE_INFORMATION lpFileInformation);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern uint GetFinalPathNameByHandleW(
            IntPtr hFile,
            StringBuilder lpszFilePath,
            uint cchFilePath,
            uint dwFlags);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr OpenProcess(
            uint dwDesiredAccess,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle,
            uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool DuplicateHandle(
            IntPtr hSourceProcessHandle,
            IntPtr hSourceHandle,
            IntPtr hTargetProcessHandle,
            out IntPtr lpTargetHandle,
            uint dwDesiredAccess,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle,
            uint dwOptions);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CloseHandle(IntPtr hObject);
    }

    internal sealed class PinSession : IDisposable
    {
        private readonly object gate = new object();
        private IntPtr hPin = IntPtr.Zero;
        private IntPtr hParent = IntPtr.Zero;
        private IntPtr hParentPin = IntPtr.Zero;
        private string pinId;
        private string canonicalPath;
        private uint dev;
        private ulong ino;
        private ulong size;
        private bool released;
        private bool lastParentHandleClosed;
        private bool lastHelperHandleClosed;
        private bool shouldExit;
        private Timer selfDestructTimer;

        public bool ShouldExit
        {
            get { lock (gate) { return shouldExit; } }
        }

        private static string Escape(string s)
        {
            if (s == null) return "null";
            StringBuilder sb = new StringBuilder(s.Length + 2);
            sb.Append('"');
            for (int i = 0; i < s.Length; i++)
            {
                char ch = s[i];
                if (ch == '"' || ch == '\\') { sb.Append('\\'); sb.Append(ch); }
                else if (ch == '\r') sb.Append("\\r");
                else if (ch == '\n') sb.Append("\\n");
                else if (ch == '\t') sb.Append("\\t");
                else sb.Append(ch);
            }
            sb.Append('"');
            return sb.ToString();
        }

        private static string NormalizeFinalPath(string raw)
        {
            if (raw != null && raw.StartsWith("\\\\?\\", StringComparison.Ordinal))
            {
                return raw.Substring(4);
            }
            return raw;
        }

        private static void AssertNoReparseAncestors(string targetPath)
        {
            string current = Path.GetFullPath(targetPath);
            while (!String.IsNullOrEmpty(current))
            {
                if ((Directory.Exists(current) || File.Exists(current)) &&
                    (File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0)
                {
                    throw new InvalidOperationException("REPARSE_POINT_FORBIDDEN");
                }
                DirectoryInfo parent = Directory.GetParent(current);
                current = parent == null ? null : parent.FullName;
            }
        }

        private static string ReadField(string line, string key)
        {
            string needle = "\"" + key + "\":";
            int idx = line.IndexOf(needle, StringComparison.Ordinal);
            if (idx < 0) return null;
            int pos = idx + needle.Length;
            while (pos < line.Length && (line[pos] == ' ' || line[pos] == '\t')) pos++;
            if (pos >= line.Length) return null;
            if (line[pos] == '"')
            {
                pos++;
                StringBuilder sb = new StringBuilder();
                while (pos < line.Length)
                {
                    char ch = line[pos++];
                    if (ch == '"') return sb.ToString();
                    if (ch == '\\' && pos < line.Length)
                    {
                        char esc = line[pos++];
                        if (esc == '"' || esc == '\\') sb.Append(esc);
                        else if (esc == 'n') sb.Append('\n');
                        else if (esc == 'r') sb.Append('\r');
                        else if (esc == 't') sb.Append('\t');
                        else sb.Append(esc);
                    }
                    else sb.Append(ch);
                }
                throw new FormatException("UNTERMINATED_STRING");
            }
            int start = pos;
            while (pos < line.Length && line[pos] != ',' && line[pos] != '}' && !Char.IsWhiteSpace(line[pos])) pos++;
            string raw = line.Substring(start, pos - start);
            return String.Equals(raw, "null", StringComparison.Ordinal) ? null : raw;
        }

        private static ulong CombineU64(uint high, uint low)
        {
            return (((ulong)high) << 32) | low;
        }

        private string QueryFinalPath(IntPtr handle)
        {
            StringBuilder buf = new StringBuilder(1024);
            uint len = PinNative.GetFinalPathNameByHandleW(handle, buf, (uint)buf.Capacity, PinConstants.VOLUME_NAME_DOS);
            if (len == 0 || len >= buf.Capacity)
            {
                throw new InvalidOperationException("FINAL_PATH_UNAVAILABLE");
            }
            return NormalizeFinalPath(buf.ToString());
        }

        private void StartWatchdog()
        {
            StopWatchdog();
            selfDestructTimer = new Timer(delegate(object unused)
            {
                lock (gate)
                {
                    // Helper self-destruct watchdog (GAP-9); parent retains hParentPin until clean release.
                    CloseHelperHandlesOnly();
                }
                Environment.Exit(124);
            }, null, PinConstants.SelfDestructWatchdogMs, Timeout.Infinite);
        }

        private void StopWatchdog()
        {
            Timer t = selfDestructTimer;
            selfDestructTimer = null;
            if (t != null) t.Dispose();
        }

        private void CloseHelperHandlesOnly()
        {
            if (hPin != IntPtr.Zero && hPin != PinConstants.INVALID_HANDLE_VALUE)
            {
                PinNative.CloseHandle(hPin);
                hPin = IntPtr.Zero;
            }
            if (hParent != IntPtr.Zero && hParent != PinConstants.INVALID_HANDLE_VALUE)
            {
                PinNative.CloseHandle(hParent);
                hParent = IntPtr.Zero;
            }
        }

        public string HandleCommand(string line)
        {
            if (String.IsNullOrEmpty(line) || line.Length > PinConstants.MaxNdjsonLineChars)
            {
                return "{\"ok\":false,\"error\":\"COMMAND_LINE_INVALID\"}";
            }
            try
            {
                string cmd = ReadField(line, "cmd");
                if (String.Equals(cmd, "acquire", StringComparison.Ordinal))
                {
                    return Acquire(ReadField(line, "path"), ReadField(line, "parentPid"), ReadField(line, "pinId"));
                }
                if (String.Equals(cmd, "check", StringComparison.Ordinal))
                {
                    return Check(ReadField(line, "pinId"));
                }
                if (String.Equals(cmd, "release", StringComparison.Ordinal))
                {
                    return Release(ReadField(line, "pinId"));
                }
                return "{\"ok\":false,\"error\":\"UNKNOWN_COMMAND\"}";
            }
            catch (Exception ex)
            {
                return "{\"ok\":false,\"error\":" + Escape(ex.GetType().Name + ":" + ex.Message) + ",\"handleStateUncertain\":true}";
            }
        }

        private string Acquire(string targetPath, string parentPidStr, string requestedPinId)
        {
            lock (gate)
            {
                if (hPin != IntPtr.Zero)
                {
                    return "{\"ok\":false,\"error\":\"InvalidOperationException:PIN_ALREADY_ACTIVE\",\"duplicatedIntoParent\":true,\"hParentPin\":0,\"parentHandleClosed\":false,\"helperHandleClosed\":false,\"handleStateUncertain\":true}";
                }
                IntPtr opened = IntPtr.Zero;
                IntPtr parentHandle = IntPtr.Zero;
                IntPtr duplicated = IntPtr.Zero;
                bool duplicatedIntoParent = false;
                try
                {
                    if (String.IsNullOrEmpty(targetPath)) throw new ArgumentException("PATH_REQUIRED");
                    uint parentPid;
                    if (!UInt32.TryParse(parentPidStr, NumberStyles.None, CultureInfo.InvariantCulture, out parentPid) || parentPid == 0)
                    {
                        throw new ArgumentException("PARENT_PID_INVALID");
                    }
                    string fullCanonical = Path.GetFullPath(targetPath);
                    AssertNoReparseAncestors(fullCanonical);

                    uint flags = PinConstants.FILE_FLAG_OPEN_REPARSE_POINT | PinConstants.FILE_ATTRIBUTE_NORMAL;
                    opened = PinNative.CreateFileW(
                        fullCanonical,
                        PinConstants.GENERIC_READ,
                        PinConstants.FILE_SHARE_READ,
                        IntPtr.Zero,
                        PinConstants.OPEN_EXISTING,
                        flags,
                        IntPtr.Zero);
                    if (opened == IntPtr.Zero || opened == PinConstants.INVALID_HANDLE_VALUE)
                    {
                        opened = IntPtr.Zero;
                        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "CREATE_FILE_FAILED");
                    }

                    PinNative.BY_HANDLE_FILE_INFORMATION info;
                    if (!PinNative.GetFileInformationByHandle(opened, out info))
                    {
                        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "GET_FILE_INFO_FAILED");
                    }
                    if ((info.dwFileAttributes & PinConstants.FILE_ATTRIBUTE_REPARSE_POINT) != 0)
                    {
                        throw new InvalidOperationException("TARGET_IS_REPARSE_POINT");
                    }
                    if ((info.dwFileAttributes & PinConstants.FILE_ATTRIBUTE_DIRECTORY) != 0)
                    {
                        throw new InvalidOperationException("TARGET_IS_DIRECTORY");
                    }
                    string finalPath = QueryFinalPath(opened);
                    if (!String.Equals(Path.GetFullPath(finalPath), fullCanonical, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("FINAL_PATH_MISMATCH");
                    }

                    // Duplicate FILE_SHARE_READ handle into parent Node process so EBUSY survives helper death (GAP-14).
                    parentHandle = PinNative.OpenProcess(PinConstants.PROCESS_DUP_HANDLE, false, parentPid);
                    if (parentHandle == IntPtr.Zero || parentHandle == PinConstants.INVALID_HANDLE_VALUE)
                    {
                        parentHandle = IntPtr.Zero;
                        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "OPEN_PARENT_PROCESS_FAILED");
                    }
                    if (!PinNative.DuplicateHandle(
                            PinNative.GetCurrentProcess(),
                            opened,
                            parentHandle,
                            out duplicated,
                            0,
                            false,
                            PinConstants.DUPLICATE_SAME_ACCESS) ||
                        duplicated == IntPtr.Zero)
                    {
                        int dupErr = Marshal.GetLastWin32Error();
                        duplicated = IntPtr.Zero;
                        throw new System.ComponentModel.Win32Exception(dupErr, "DUPLICATE_HANDLE_FAILED");
                    }
                    duplicatedIntoParent = true;

                    hPin = opened;
                    hParent = parentHandle;
                    hParentPin = duplicated;
                    canonicalPath = fullCanonical;
                    pinId = String.IsNullOrEmpty(requestedPinId) ? Guid.NewGuid().ToString("N") : requestedPinId;
                    dev = info.dwVolumeSerialNumber;
                    ino = CombineU64(info.nFileIndexHigh, info.nFileIndexLow);
                    size = CombineU64(info.nFileSizeHigh, info.nFileSizeLow);
                    released = false;
                    StartWatchdog();

                    return "{\"ok\":true,\"intact\":true,\"status\":" + Escape(PinConstants.OkToken) +
                           ",\"contractVersion\":" + Escape(PinConstants.ContractVersion) +
                           ",\"pinId\":" + Escape(pinId) +
                           ",\"canonicalPath\":" + Escape(canonicalPath) +
                           ",\"hParentPin\":" + hParentPin.ToInt64().ToString(CultureInfo.InvariantCulture) +
                           ",\"dev\":" + Escape(dev.ToString(CultureInfo.InvariantCulture)) +
                           ",\"ino\":" + Escape(ino.ToString(CultureInfo.InvariantCulture)) +
                           ",\"size\":" + Escape(size.ToString(CultureInfo.InvariantCulture)) +
                           ",\"released\":false,\"nonDeletable\":true,\"nonWritable\":true,\"duplicatesHandleIntoParent\":true,\"duplicatedIntoParent\":true,\"handleStateUncertain\":false}";
                }
                catch (Exception ex)
                {
                    bool parentClosed = !duplicatedIntoParent;
                    if (duplicatedIntoParent && parentHandle != IntPtr.Zero && duplicated != IntPtr.Zero)
                    {
                        IntPtr unused;
                        parentClosed = PinNative.DuplicateHandle(
                            parentHandle,
                            duplicated,
                            IntPtr.Zero,
                            out unused,
                            0,
                            false,
                            PinConstants.DUPLICATE_CLOSE_SOURCE);
                        duplicated = IntPtr.Zero;
                    }
                    bool helperClosed = true;
                    if (opened != IntPtr.Zero && opened != PinConstants.INVALID_HANDLE_VALUE)
                    {
                        helperClosed = PinNative.CloseHandle(opened);
                        opened = IntPtr.Zero;
                    }
                    if (parentHandle != IntPtr.Zero && parentHandle != PinConstants.INVALID_HANDLE_VALUE)
                    {
                        PinNative.CloseHandle(parentHandle);
                        parentHandle = IntPtr.Zero;
                    }
                    hPin = IntPtr.Zero;
                    hParent = IntPtr.Zero;
                    hParentPin = IntPtr.Zero;
                    return "{\"ok\":false,\"error\":" + Escape(ex.GetType().Name + ":" + ex.Message) +
                           ",\"duplicatedIntoParent\":" + (duplicatedIntoParent ? "true" : "false") +
                           ",\"hParentPin\":0" +
                           ",\"parentHandleClosed\":" + (parentClosed ? "true" : "false") +
                           ",\"helperHandleClosed\":" + (helperClosed ? "true" : "false") +
                           ",\"handleStateUncertain\":" + ((!parentClosed || !helperClosed) ? "true" : "false") + "}";
                }
            }
        }

        private string Check(string requestedPinId)
        {
            lock (gate)
            {
                if (String.IsNullOrEmpty(requestedPinId) || String.IsNullOrEmpty(pinId) ||
                    !String.Equals(requestedPinId, pinId, StringComparison.Ordinal))
                {
                    return "{\"ok\":false,\"intact\":false,\"status\":\"PIN_ID_MISMATCH\",\"pinId\":" +
                           Escape(pinId ?? "") + ",\"released\":" + (released ? "true" : "false") + "}";
                }
                if (released || hPin == IntPtr.Zero || hPin == PinConstants.INVALID_HANDLE_VALUE)
                {
                    return "{\"ok\":false,\"intact\":false,\"status\":\"PIN_RELEASED\",\"pinId\":" +
                           Escape(pinId) + ",\"released\":true}";
                }
                PinNative.BY_HANDLE_FILE_INFORMATION info;
                if (!PinNative.GetFileInformationByHandle(hPin, out info))
                {
                    return "{\"ok\":false,\"intact\":false,\"status\":\"PIN_LOST\",\"pinId\":" +
                           Escape(pinId) + ",\"released\":false}";
                }
                if ((info.dwFileAttributes & PinConstants.FILE_ATTRIBUTE_REPARSE_POINT) != 0)
                {
                    return "{\"ok\":false,\"intact\":false,\"status\":\"PIN_REPARSE_BREACH\",\"pinId\":" +
                           Escape(pinId) + ",\"released\":false}";
                }
                string finalPath = QueryFinalPath(hPin);
                uint curDev = info.dwVolumeSerialNumber;
                ulong curIno = CombineU64(info.nFileIndexHigh, info.nFileIndexLow);
                ulong curSize = CombineU64(info.nFileSizeHigh, info.nFileSizeLow);
                bool match =
                    String.Equals(Path.GetFullPath(finalPath), canonicalPath, StringComparison.OrdinalIgnoreCase) &&
                    curDev == dev && curIno == ino && curSize == size;
                if (!match)
                {
                    return "{\"ok\":false,\"intact\":false,\"status\":\"PIN_IDENTITY_CHANGED\",\"pinId\":" +
                           Escape(pinId) + ",\"released\":false}";
                }
                return "{\"ok\":true,\"intact\":true,\"status\":" + Escape(PinConstants.OkToken) +
                       ",\"pinId\":" + Escape(pinId) +
                       ",\"canonicalPath\":" + Escape(canonicalPath) +
                       ",\"dev\":" + Escape(dev.ToString(CultureInfo.InvariantCulture)) +
                       ",\"ino\":" + Escape(ino.ToString(CultureInfo.InvariantCulture)) +
                       ",\"size\":" + Escape(size.ToString(CultureInfo.InvariantCulture)) +
                       ",\"released\":false,\"nonDeletable\":true,\"nonWritable\":true,\"duplicatesHandleIntoParent\":true,\"duplicatedIntoParent\":true,\"handleStateUncertain\":false}";
            }
        }

        private string Release(string requestedPinId)
        {
            lock (gate)
            {
                if (String.IsNullOrEmpty(requestedPinId) || String.IsNullOrEmpty(pinId) ||
                    !String.Equals(requestedPinId, pinId, StringComparison.Ordinal))
                {
                    return "{\"ok\":false,\"released\":false,\"pinId\":" + Escape(pinId ?? "") +
                           ",\"parentHandleClosed\":false,\"helperHandleClosed\":false,\"handleStateUncertain\":true,\"error\":\"PIN_ID_MISMATCH\"}";
                }
                StopWatchdog();
                if (released)
                {
                    if (lastParentHandleClosed && lastHelperHandleClosed)
                    {
                        return "{\"ok\":true,\"released\":true,\"pinId\":" + Escape(pinId) +
                               ",\"parentHandleClosed\":true,\"helperHandleClosed\":true,\"handleStateUncertain\":false}";
                    }
                    return "{\"ok\":false,\"released\":false,\"pinId\":" + Escape(pinId) +
                           ",\"parentHandleClosed\":false,\"helperHandleClosed\":false,\"handleStateUncertain\":true,\"error\":\"PRIOR_RELEASE_INCOMPLETE\"}";
                }
                bool dupClosed = false;
                if (hParent != IntPtr.Zero && hParentPin != IntPtr.Zero)
                {
                    IntPtr unused;
                    dupClosed = PinNative.DuplicateHandle(
                        hParent,
                        hParentPin,
                        IntPtr.Zero,
                        out unused,
                        0,
                        false,
                        PinConstants.DUPLICATE_CLOSE_SOURCE);
                    hParentPin = IntPtr.Zero;
                }
                bool pinClosed = false;
                if (hPin != IntPtr.Zero && hPin != PinConstants.INVALID_HANDLE_VALUE)
                {
                    pinClosed = PinNative.CloseHandle(hPin);
                    hPin = IntPtr.Zero;
                }
                if (hParent != IntPtr.Zero && hParent != PinConstants.INVALID_HANDLE_VALUE)
                {
                    PinNative.CloseHandle(hParent);
                    hParent = IntPtr.Zero;
                }
                lastParentHandleClosed = dupClosed;
                lastHelperHandleClosed = pinClosed;
                released = true;
                if (!dupClosed || !pinClosed)
                {
                    return "{\"ok\":false,\"released\":false,\"pinId\":" + Escape(pinId) +
                           ",\"parentHandleClosed\":" + (dupClosed ? "true" : "false") +
                           ",\"helperHandleClosed\":" + (pinClosed ? "true" : "false") +
                           ",\"handleStateUncertain\":true" +
                           ",\"error\":\"CLOSE_HANDLE_FAILED\"}";
                }
                shouldExit = true;
                return "{\"ok\":true,\"released\":true,\"pinId\":" + Escape(pinId) +
                       ",\"parentHandleClosed\":true,\"helperHandleClosed\":true,\"handleStateUncertain\":false}";
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                StopWatchdog();
                CloseHelperHandlesOnly();
            }
        }
    }

    internal static class Program
    {
        public static int Main(string[] args)
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT || IntPtr.Size != 8)
            {
                Console.Error.WriteLine("X64_WINDOWS_REQUIRED");
                return 2;
            }
            using (PinSession session = new PinSession())
            {
                string line;
                while (!session.ShouldExit && (line = Console.In.ReadLine()) != null)
                {
                    string reply = session.HandleCommand(line);
                    Console.Out.WriteLine(reply);
                    Console.Out.Flush();
                }
            }
            return 0;
        }
    }
}
