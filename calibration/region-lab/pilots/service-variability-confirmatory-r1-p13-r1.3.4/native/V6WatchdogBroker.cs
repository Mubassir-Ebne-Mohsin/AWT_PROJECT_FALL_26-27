// SOURCE-ONLY CANDIDATE (Stage 2A, Design R10 d84e6ad1...) — NOT COMPILED, NOT LOADED, NOT EXECUTED.
// Target compiler (for separate Stage 2B authorization only):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe (SHA-256 eca02e6b...)
// Target C# dialect: C# 5 / .NET Framework 4.0 x64 (no string interpolation, no out var, no nameof).
// Wraps unchanged qualified V6 DLL (dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a)
// exposing NDJSON stdin/stdout commands to the Node.js parent watchdog.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace StressForge.RegionPilot.ConfirmatoryBrokerR13
{
    internal static class BrokerConstants
    {
        public const string ContractVersion = "RL-SV-CONFIRMATORY-V6-BROKER-R1.3.1";
        public const string QualifiedV6DllSha256 = "dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a";
        public const string PinnedNodeSha256 = "58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f";
        public const string PinnedPowerHelperSha256 = "78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91";

        public const uint ExpectedFlags = 0x2308U;
        public const ulong ExpectedJobCommitBytes = 268435456UL;
        public const ulong ExpectedProcessCommitBytes = 268435456UL;
        public const uint ExpectedActiveProcessLimit = 2U;
        public const ulong MaxObservedPeakJobCommitBytes = 201326592UL; // 192 MiB
        public const int ChildMaxOldSpaceMiB = 128;
        public const int MaxResultFrameBytes = 2097152;
        public const int WorkTimeoutMs = 45000;
        public const int CleanupTimeoutMs = 30000;
        public const int PollIntervalMs = 10;
        public const int MaxCommandLineChars = 32766;
        public const int MaxNdjsonLineChars = 65536;
    }

    internal static class MiniJson
    {
        public static string Escape(string value)
        {
            if (value == null) return "null";
            StringBuilder sb = new StringBuilder(value.Length + 2);
            sb.Append('"');
            for (int i = 0; i < value.Length; i++)
            {
                char ch = value[i];
                switch (ch)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (ch < 0x20)
                        {
                            sb.Append("\\u");
                            sb.Append(((int)ch).ToString("x4", CultureInfo.InvariantCulture));
                        }
                        else
                        {
                            sb.Append(ch);
                        }
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static Dictionary<string, object> ParseObject(string json)
        {
            if (String.IsNullOrEmpty(json)) throw new FormatException("EMPTY_JSON");
            int pos = 0;
            SkipWs(json, ref pos);
            object root = ParseValue(json, ref pos);
            SkipWs(json, ref pos);
            if (pos != json.Length) throw new FormatException("TRAILING_JSON");
            Dictionary<string, object> dict = root as Dictionary<string, object>;
            if (dict == null) throw new FormatException("JSON_OBJECT_REQUIRED");
            return dict;
        }

        private static void SkipWs(string s, ref int pos)
        {
            while (pos < s.Length && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\r' || s[pos] == '\n'))
            {
                pos++;
            }
        }

        private static object ParseValue(string s, ref int pos)
        {
            SkipWs(s, ref pos);
            if (pos >= s.Length) throw new FormatException("UNEXPECTED_EOF");
            char ch = s[pos];
            if (ch == '{') return ParseObj(s, ref pos);
            if (ch == '[') return ParseArr(s, ref pos);
            if (ch == '"') return ParseStr(s, ref pos);
            if (ch == 't') { Expect(s, ref pos, "true"); return true; }
            if (ch == 'f') { Expect(s, ref pos, "false"); return false; }
            if (ch == 'n') { Expect(s, ref pos, "null"); return null; }
            return ParseNum(s, ref pos);
        }

        private static void Expect(string s, ref int pos, string literal)
        {
            if (pos + literal.Length > s.Length || String.Compare(s, pos, literal, 0, literal.Length, StringComparison.Ordinal) != 0)
            {
                throw new FormatException("BAD_LITERAL");
            }
            pos += literal.Length;
        }

        private static Dictionary<string, object> ParseObj(string s, ref int pos)
        {
            Dictionary<string, object> map = new Dictionary<string, object>(StringComparer.Ordinal);
            pos++; // '{'
            SkipWs(s, ref pos);
            if (pos < s.Length && s[pos] == '}') { pos++; return map; }
            while (true)
            {
                SkipWs(s, ref pos);
                string key = ParseStr(s, ref pos);
                if (map.ContainsKey(key)) throw new FormatException("DUPLICATE_KEY");
                SkipWs(s, ref pos);
                if (pos >= s.Length || s[pos] != ':') throw new FormatException("EXPECTED_COLON");
                pos++;
                object val = ParseValue(s, ref pos);
                map[key] = val;
                SkipWs(s, ref pos);
                if (pos >= s.Length) throw new FormatException("UNTERMINATED_OBJECT");
                if (s[pos] == '}') { pos++; return map; }
                if (s[pos] != ',') throw new FormatException("EXPECTED_COMMA");
                pos++;
            }
        }

        private static List<object> ParseArr(string s, ref int pos)
        {
            List<object> list = new List<object>();
            pos++; // '['
            SkipWs(s, ref pos);
            if (pos < s.Length && s[pos] == ']') { pos++; return list; }
            while (true)
            {
                list.Add(ParseValue(s, ref pos));
                SkipWs(s, ref pos);
                if (pos >= s.Length) throw new FormatException("UNTERMINATED_ARRAY");
                if (s[pos] == ']') { pos++; return list; }
                if (s[pos] != ',') throw new FormatException("EXPECTED_COMMA");
                pos++;
            }
        }

        private static string ParseStr(string s, ref int pos)
        {
            if (pos >= s.Length || s[pos] != '"') throw new FormatException("EXPECTED_STRING");
            pos++;
            StringBuilder sb = new StringBuilder();
            while (pos < s.Length)
            {
                char ch = s[pos++];
                if (ch == '"') return sb.ToString();
                if (ch == '\\')
                {
                    if (pos >= s.Length) throw new FormatException("BAD_ESCAPE");
                    char esc = s[pos++];
                    switch (esc)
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
                            if (pos + 4 > s.Length) throw new FormatException("BAD_UNICODE");
                            int code = Int32.Parse(s.Substring(pos, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
                            sb.Append((char)code);
                            pos += 4;
                            break;
                        default: throw new FormatException("BAD_ESCAPE");
                    }
                }
                else
                {
                    sb.Append(ch);
                }
            }
            throw new FormatException("UNTERMINATED_STRING");
        }

        private static object ParseNum(string s, ref int pos)
        {
            int start = pos;
            if (pos < s.Length && s[pos] == '-') pos++;
            while (pos < s.Length && Char.IsDigit(s[pos])) pos++;
            bool isFloat = false;
            if (pos < s.Length && s[pos] == '.') { isFloat = true; pos++; while (pos < s.Length && Char.IsDigit(s[pos])) pos++; }
            if (pos < s.Length && (s[pos] == 'e' || s[pos] == 'E'))
            {
                isFloat = true;
                pos++;
                if (pos < s.Length && (s[pos] == '+' || s[pos] == '-')) pos++;
                while (pos < s.Length && Char.IsDigit(s[pos])) pos++;
            }
            string raw = s.Substring(start, pos - start);
            if (raw.Length == 0) throw new FormatException("BAD_NUMBER");
            if (isFloat) return Double.Parse(raw, CultureInfo.InvariantCulture);
            return Int64.Parse(raw, CultureInfo.InvariantCulture);
        }
    }

    internal sealed class BrokerSession
    {
        private readonly object gate = new object();
        private readonly object stdoutGate = new object();
        private readonly string v6DllPath;
        private readonly string nodeExePath;
        private readonly string powerHelperPath;
        private readonly Type ownedTreeType;

        private object activeTree;
        private string activeToken;
        private string ownedDirectory;
        private string stdoutPath;
        private string stderrPath;
        private bool handlesClosed;
        private bool tempRemoved;
        private bool exitEmitted;
        private bool stdioClosed;
        private bool peakCommitOk;
        private ulong peakJobCommitBytes;
        private Timer pollTimer;
        private bool sessionReleased;
        private bool shutdownRequested;
        private bool terminated;

        public bool ShutdownRequested
        {
            get { lock (gate) { return shutdownRequested; } }
        }

        public BrokerSession(string v6DllPath, string nodeExePath, string powerHelperPath)
        {
            this.v6DllPath = v6DllPath;
            this.nodeExePath = nodeExePath;
            this.powerHelperPath = powerHelperPath;

            // Verify unchanged qualified V6 DLL SHA-256 on disk BEFORE loading assembly (GAP-1, GAP-5, GAP-18).
            VerifyFileSha256(v6DllPath, BrokerConstants.QualifiedV6DllSha256, "QUALIFIED_V6_DLL_HASH_MISMATCH");
            VerifyFileSha256(nodeExePath, BrokerConstants.PinnedNodeSha256, "PINNED_NODE_HASH_MISMATCH");
            VerifyFileSha256(powerHelperPath, BrokerConstants.PinnedPowerHelperSha256, "PINNED_POWER_HELPER_HASH_MISMATCH");

            Assembly asm = Assembly.LoadFrom(v6DllPath);
            ownedTreeType = asm.GetType("StressForge.RegionPilot.HostV6.OwnedTree", true);
        }

        private static string ComputeSha256(string filePath)
        {
            if (String.IsNullOrEmpty(filePath) || !File.Exists(filePath))
            {
                throw new FileNotFoundException("PINNED_FILE_MISSING", filePath);
            }
            using (FileStream fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(fs);
                return BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant();
            }
        }

        private static void VerifyFileSha256(string filePath, string expected, string errCode)
        {
            string actual = ComputeSha256(filePath);
            if (!String.Equals(actual, expected, StringComparison.Ordinal))
            {
                throw new InvalidOperationException(errCode);
            }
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

        private static void AssertAllowedEnvironment(string[] envEntries, string dir)
        {
            if (envEntries == null || envEntries.Length != 4)
            {
                throw new ArgumentException("EXACT_FOUR_ENV_VARS_REQUIRED");
            }
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string normDir = Path.GetFullPath(dir).TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
            for (int i = 0; i < envEntries.Length; i++)
            {
                string entry = envEntries[i];
                int eq = entry == null ? -1 : entry.IndexOf('=');
                if (eq <= 0 || eq == entry.Length - 1) throw new ArgumentException("ENV_ENTRY_INVALID");
                string k = entry.Substring(0, eq);
                string v = entry.Substring(eq + 1);
                if (!(String.Equals(k, "SystemRoot", StringComparison.OrdinalIgnoreCase) ||
                      String.Equals(k, "WINDIR", StringComparison.OrdinalIgnoreCase) ||
                      String.Equals(k, "TEMP", StringComparison.OrdinalIgnoreCase) ||
                      String.Equals(k, "TMP", StringComparison.OrdinalIgnoreCase)) ||
                    !seen.Add(k))
                {
                    throw new ArgumentException("ENV_NAME_FORBIDDEN_OR_DUPLICATE");
                }
                if (String.Equals(k, "TEMP", StringComparison.OrdinalIgnoreCase) ||
                    String.Equals(k, "TMP", StringComparison.OrdinalIgnoreCase))
                {
                    string normVal = Path.GetFullPath(v);
                    string normDirNoSlash = normDir.TrimEnd('\\', '/');
                    if (!(String.Equals(normVal, normDirNoSlash, StringComparison.OrdinalIgnoreCase) ||
                          normVal.StartsWith(normDir, StringComparison.OrdinalIgnoreCase)))
                    {
                        throw new ArgumentException("TEMP_OUTSIDE_OWNED_DIRECTORY");
                    }
                }
            }
        }

        private static string GetString(Dictionary<string, object> obj, string key)
        {
            object val;
            if (!obj.TryGetValue(key, out val)) throw new ArgumentException("MISSING_FIELD:" + key);
            string s = val as string;
            if (String.IsNullOrEmpty(s)) throw new ArgumentException("INVALID_STRING:" + key);
            return s;
        }

        private static string[] GetStringArray(Dictionary<string, object> obj, string key)
        {
            object val;
            if (!obj.TryGetValue(key, out val)) throw new ArgumentException("MISSING_FIELD:" + key);
            List<object> list = val as List<object>;
            if (list == null) throw new ArgumentException("INVALID_ARRAY:" + key);
            string[] arr = new string[list.Count];
            for (int i = 0; i < list.Count; i++)
            {
                string s = list[i] as string;
                if (s == null) throw new ArgumentException("INVALID_ARRAY_ITEM:" + key);
                arr[i] = s;
            }
            return arr;
        }

        private void Emit(string jsonLine)
        {
            lock (stdoutGate)
            {
                Console.Out.WriteLine(jsonLine);
                Console.Out.Flush();
            }
        }

        private void EmitError(string token, string code)
        {
            Emit("{\"event\":\"broker_error\",\"token\":" + MiniJson.Escape(token ?? "") +
                 ",\"code\":" + MiniJson.Escape(code ?? "BROKER_ERROR") + "}");
        }

        private static bool HasExactHeapFlag(string[] args)
        {
            string expected = "--max-old-space-size=" + BrokerConstants.ChildMaxOldSpaceMiB.ToString(CultureInfo.InvariantCulture);
            for (int i = 0; i < args.Length; i++)
            {
                if (String.Equals(args[i], expected, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        private void VerifyCommandLength(string[] args)
        {
            int approx = nodeExePath.Length + 2;
            for (int i = 0; i < args.Length; i++) approx += args[i].Length + 3;
            if (approx > BrokerConstants.MaxCommandLineChars)
            {
                throw new ArgumentException("COMMAND_LINE_TOO_LARGE");
            }
        }

        // Reads stdout bounded to MaxResultFrameBytes + 1 sentinel byte with strict UTF-8 validation (GAP-2, C2).
        private string ReadBoundedStdoutFrame(out bool oversize, out bool badUtf8)
        {
            oversize = false;
            badUtf8 = false;
            if (String.IsNullOrEmpty(stdoutPath) || !File.Exists(stdoutPath))
            {
                return "";
            }
            int sentinelSize = BrokerConstants.MaxResultFrameBytes + 1;
            using (FileStream fs = new FileStream(stdoutPath, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                byte[] buffer = new byte[Math.Min(sentinelSize, (int)Math.Min(fs.Length, sentinelSize))];
                int offset = 0;
                while (offset < sentinelSize)
                {
                    int toRead = sentinelSize - offset;
                    if (offset == buffer.Length)
                    {
                        byte[] probe = new byte[1];
                        int extra = fs.Read(probe, 0, 1);
                        if (extra > 0) { oversize = true; return null; }
                        break;
                    }
                    int read = fs.Read(buffer, offset, toRead);
                    if (read == 0) break;
                    offset += read;
                }
                if (offset > BrokerConstants.MaxResultFrameBytes)
                {
                    oversize = true;
                    return null;
                }
                try
                {
                    UTF8Encoding strictUtf8 = new UTF8Encoding(false, true);
                    return strictUtf8.GetString(buffer, 0, offset);
                }
                catch (DecoderFallbackException)
                {
                    badUtf8 = true;
                    return null;
                }
            }
        }

        private bool VerifyAndRemoveOwnedDirectory(string dir)
        {
            if (String.IsNullOrEmpty(dir)) return false;
            string full = Path.GetFullPath(dir);
            if (!Directory.Exists(full)) return true;
            AssertNoReparseAncestors(full);
            Directory.Delete(full, true);
            if (Directory.Exists(full)) return false;
            DirectoryInfo parent = Directory.GetParent(full);
            if (parent != null && Directory.Exists(parent.FullName))
            {
                string leaf = Path.GetFileName(full.TrimEnd('\\', '/'));
                string[] dirs = Directory.GetDirectories(parent.FullName);
                for (int i = 0; i < dirs.Length; i++)
                {
                    if (String.Equals(Path.GetFileName(dirs[i]), leaf, StringComparison.OrdinalIgnoreCase))
                    {
                        return false;
                    }
                }
            }
            return true;
        }

        private T GetProp<T>(string name)
        {
            PropertyInfo p = ownedTreeType.GetProperty(name);
            return (T)p.GetValue(activeTree, null);
        }

        private void CheckLimitsSnapshot(out uint flags, out ulong jobCommit, out ulong procCommit, out uint activeLimit, out ulong peakJobCommit)
        {
            MethodInfo mi = ownedTreeType.GetMethod("GetLimits");
            object lim = mi.Invoke(activeTree, null);
            Type lt = lim.GetType();
            flags = (uint)lt.GetProperty("Flags").GetValue(lim, null);
            jobCommit = (ulong)lt.GetProperty("JobCommitBytes").GetValue(lim, null);
            procCommit = (ulong)lt.GetProperty("ProcessCommitBytes").GetValue(lim, null);
            activeLimit = (uint)lt.GetProperty("ActiveProcessLimit").GetValue(lim, null);
            peakJobCommit = (ulong)lt.GetProperty("PeakJobCommitBytes").GetValue(lim, null);
            if (flags != BrokerConstants.ExpectedFlags ||
                jobCommit != BrokerConstants.ExpectedJobCommitBytes ||
                procCommit != BrokerConstants.ExpectedProcessCommitBytes ||
                activeLimit != BrokerConstants.ExpectedActiveProcessLimit)
            {
                throw new InvalidOperationException("JOB_LIMITS_READBACK_MISMATCH");
            }
        }

        public void HandleLine(string line)
        {
            if (line == null || line.Length > BrokerConstants.MaxNdjsonLineChars)
            {
                EmitError("", "COMMAND_LINE_INVALID");
                return;
            }
            Dictionary<string, object> msg;
            string token = "";
            try
            {
                msg = MiniJson.ParseObject(line);
                string cmd = GetString(msg, "cmd");
                token = GetString(msg, "token");

                if (String.Equals(cmd, "verify_bindings", StringComparison.Ordinal))
                {
                    string actualDll = "";
                    string actualNode = "";
                    string actualPower = "";
                    bool dllOk = false;
                    bool nodeOk = false;
                    bool powerOk = false;
                    try { actualDll = ComputeSha256(v6DllPath); dllOk = String.Equals(actualDll, BrokerConstants.QualifiedV6DllSha256, StringComparison.Ordinal); } catch { actualDll = ""; }
                    try { actualNode = ComputeSha256(nodeExePath); nodeOk = String.Equals(actualNode, BrokerConstants.PinnedNodeSha256, StringComparison.Ordinal); } catch { actualNode = ""; }
                    try { actualPower = ComputeSha256(powerHelperPath); powerOk = String.Equals(actualPower, BrokerConstants.PinnedPowerHelperSha256, StringComparison.Ordinal); } catch { actualPower = ""; }
                    bool ok = dllOk && nodeOk && powerOk;
                    Emit("{\"event\":\"verify_bindings_result\",\"token\":" + MiniJson.Escape(token) +
                         ",\"verified\":" + (ok ? "true" : "false") +
                         ",\"dllSha256\":" + MiniJson.Escape(actualDll) +
                         ",\"nodeSha256\":" + MiniJson.Escape(actualNode) +
                         ",\"powerHelperSha256\":" + MiniJson.Escape(actualPower) + "}");
                    return;
                }

                if (String.Equals(cmd, "open_suspended", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        if (sessionReleased || shutdownRequested) throw new InvalidOperationException("SESSION_ALREADY_RELEASED");
                        if (activeTree != null) throw new InvalidOperationException("JOB_ALREADY_ACTIVE");
                        string cwd = GetString(msg, "cwd");
                        ownedDirectory = GetString(msg, "ownedDirectory");
                        stdoutPath = GetString(msg, "stdoutPath");
                        stderrPath = GetString(msg, "stderrPath");
                        string[] args = GetStringArray(msg, "args");
                        string[] env = GetStringArray(msg, "env");

                        AssertNoReparseAncestors(ownedDirectory);
                        AssertAllowedEnvironment(env, ownedDirectory);
                        if (!HasExactHeapFlag(args)) throw new ArgumentException("CHILD_MAX_OLD_SPACE_128_REQUIRED");
                        VerifyCommandLength(args);

                        MethodInfo createMi = ownedTreeType.GetMethod("CreateSuspended");
                        activeTree = createMi.Invoke(null, new object[] {
                            nodeExePath, args, cwd, ownedDirectory, stdoutPath, stderrPath, env,
                            BrokerConstants.PinnedNodeSha256, BrokerConstants.WorkTimeoutMs, BrokerConstants.CleanupTimeoutMs
                        });
                        activeToken = token;
                        uint flags, activeLimit;
                        ulong jobCommit, procCommit, peakCommit;
                        CheckLimitsSnapshot(out flags, out jobCommit, out procCommit, out activeLimit, out peakCommit);
                        peakJobCommitBytes = peakCommit;
                        peakCommitOk = peakCommit <= BrokerConstants.MaxObservedPeakJobCommitBytes;

                        Emit("{\"event\":\"suspended_ready\",\"token\":" + MiniJson.Escape(token) +
                             ",\"assignedBeforeResume\":true,\"killOnClose\":true" +
                             ",\"dllSha256\":" + MiniJson.Escape(BrokerConstants.QualifiedV6DllSha256) +
                             ",\"limits\":{\"flags\":" + flags.ToString(CultureInfo.InvariantCulture) +
                             ",\"killOnJobClose\":true" +
                             ",\"jobCommitBytes\":" + jobCommit.ToString(CultureInfo.InvariantCulture) +
                             ",\"processCommitBytes\":" + procCommit.ToString(CultureInfo.InvariantCulture) +
                             ",\"activeProcessLimit\":" + activeLimit.ToString(CultureInfo.InvariantCulture) + "}}");
                    }
                    return;
                }

                if (String.Equals(cmd, "resume", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        RequireToken(token);
                        MethodInfo resumeMi = ownedTreeType.GetMethod("Resume");
                        resumeMi.Invoke(activeTree, null);
                        StartPollTimer();
                        Emit("{\"event\":\"resume_ack\",\"token\":" + MiniJson.Escape(token) + ",\"resumed\":true}");
                    }
                    return;
                }

                if (String.Equals(cmd, "terminate_tree", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        RequireToken(token);
                        if (!terminated && activeTree != null && !handlesClosed)
                        {
                            terminated = true;
                            MethodInfo killMi = ownedTreeType.GetMethod("Kill");
                            killMi.Invoke(activeTree, null);
                        }
                        Emit("{\"event\":\"terminate_ack\",\"token\":" + MiniJson.Escape(token) + ",\"requested\":true}");
                    }
                    return;
                }

                if (String.Equals(cmd, "snapshot", StringComparison.Ordinal))
                {
                    EmitSnapshot(token);
                    return;
                }

                if (String.Equals(cmd, "release", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        RequireToken(token);
                        // C5: release finalizes broker session correlation ONLY.
                        // It MUST NOT close native handles (done in C3) or delete ownedDirectory (done in C4).
                        sessionReleased = true;
                        StopPollTimer();
                        Emit("{\"event\":\"release_ack\",\"token\":" + MiniJson.Escape(token) +
                             ",\"released\":true,\"closedNativeHandles\":false,\"deletedTempDir\":false}");
                    }
                    return;
                }

                if (String.Equals(cmd, "shutdown", StringComparison.Ordinal))
                {
                    lock (gate)
                    {
                        if (!String.IsNullOrEmpty(activeToken) &&
                            !String.Equals(token, activeToken, StringComparison.Ordinal))
                        {
                            throw new InvalidOperationException("TOKEN_MISMATCH");
                        }
                        StopPollTimer();
                        shutdownRequested = true;
                        Emit("{\"event\":\"shutdown_ack\",\"token\":" + MiniJson.Escape(token) + ",\"exiting\":true}");
                    }
                    return;
                }

                EmitError(token, "UNKNOWN_COMMAND");
            }
            catch (Exception ex)
            {
                EmitError(token, ex.GetType().Name);
            }
        }

        private void RequireToken(string token)
        {
            if (activeTree == null && !handlesClosed) throw new InvalidOperationException("NO_ACTIVE_JOB");
            if (!String.Equals(token, activeToken, StringComparison.Ordinal)) throw new InvalidOperationException("TOKEN_MISMATCH");
        }

        private void StartPollTimer()
        {
            StopPollTimer();
            pollTimer = new Timer(PollTick, null, BrokerConstants.PollIntervalMs, BrokerConstants.PollIntervalMs);
        }

        private void StopPollTimer()
        {
            Timer t = pollTimer;
            pollTimer = null;
            if (t != null) t.Dispose();
        }

        private void PollTick(object state)
        {
            lock (gate)
            {
                if (activeTree == null || exitEmitted || handlesClosed) return;
                try
                {
                    // C1: Check OwnedTree.HasExited == true BEFORE reading ExitCode (GAP-3).
                    bool hasExited = GetProp<bool>("HasExited");
                    if (!hasExited) return;
                    exitEmitted = true;
                    StopPollTimer();
                    int exitCode = GetProp<int>("ExitCode");
                    bool timedOut = GetProp<bool>("TimedOut");
                    int termErr = GetProp<int>("TerminationError");

                    // C2: Read bounded stdout (<= 2 MiB + 1 sentinel byte), validate UTF-8, close file handles.
                    bool oversize;
                    bool badUtf8;
                    string frame = ReadBoundedStdoutFrame(out oversize, out badUtf8);
                    stdioClosed = true;

                    if (oversize)
                    {
                        Emit("{\"event\":\"exit\",\"token\":" + MiniJson.Escape(activeToken) +
                             ",\"exitCode\":" + exitCode.ToString(CultureInfo.InvariantCulture) +
                             ",\"signal\":null,\"timedOut\":" + (timedOut ? "true" : "false") +
                             ",\"terminationError\":" + termErr.ToString(CultureInfo.InvariantCulture) +
                             ",\"frame\":null,\"frameError\":\"FRAME_OVERSIZE\"}");
                        return;
                    }
                    if (badUtf8)
                    {
                        Emit("{\"event\":\"exit\",\"token\":" + MiniJson.Escape(activeToken) +
                             ",\"exitCode\":" + exitCode.ToString(CultureInfo.InvariantCulture) +
                             ",\"signal\":null,\"timedOut\":" + (timedOut ? "true" : "false") +
                             ",\"terminationError\":" + termErr.ToString(CultureInfo.InvariantCulture) +
                             ",\"frame\":null,\"frameError\":\"FRAME_INVALID_UTF8\"}");
                        return;
                    }
                    Emit("{\"event\":\"exit\",\"token\":" + MiniJson.Escape(activeToken) +
                         ",\"exitCode\":" + exitCode.ToString(CultureInfo.InvariantCulture) +
                         ",\"signal\":null,\"timedOut\":" + (timedOut ? "true" : "false") +
                         ",\"terminationError\":" + termErr.ToString(CultureInfo.InvariantCulture) +
                         ",\"frame\":" + MiniJson.Escape(frame) + "}");
                }
                catch (Exception ex)
                {
                    StopPollTimer();
                    EmitError(activeToken, ex.GetType().Name);
                }
            }
        }

        private void EmitSnapshot(string token)
        {
            lock (gate)
            {
                RequireToken(token);
                bool hasExited = handlesClosed ? true : GetProp<bool>("HasExited");
                uint active = handlesClosed ? 0U : GetProp<uint>("ActiveProcesses");
                uint[] pids = handlesClosed ? new uint[0] : GetProp<uint[]>("ProcessIds");
                bool jobEmptyVerified = hasExited && active == 0 && pids.Length == 0;

                // C3: Close native handles via OwnedTree.CloseVerified() ONLY when exited & empty.
                if (hasExited && stdioClosed && !handlesClosed && jobEmptyVerified)
                {
                    uint flags, activeLimit;
                    ulong jobCommit, procCommit, peakCommit;
                    CheckLimitsSnapshot(out flags, out jobCommit, out procCommit, out activeLimit, out peakCommit);
                    peakJobCommitBytes = peakCommit;
                    peakCommitOk = peakCommit <= BrokerConstants.MaxObservedPeakJobCommitBytes;
                    MethodInfo closeMi = ownedTreeType.GetMethod("CloseVerified");
                    closeMi.Invoke(activeTree, null);
                    handlesClosed = true;
                }

                // C4: Delete exclusive per-role ownedDirectory ONLY AFTER C3 CloseVerified() succeeds (GAP-11).
                if (handlesClosed && !tempRemoved)
                {
                    tempRemoved = VerifyAndRemoveOwnedDirectory(ownedDirectory);
                }

                StringBuilder pidsJson = new StringBuilder("[");
                for (int i = 0; i < pids.Length; i++)
                {
                    if (i > 0) pidsJson.Append(',');
                    pidsJson.Append(pids[i].ToString(CultureInfo.InvariantCulture));
                }
                pidsJson.Append(']');

                Emit("{\"event\":\"snapshot_result\",\"token\":" + MiniJson.Escape(token) +
                     ",\"hasExited\":" + (hasExited ? "true" : "false") +
                     ",\"stdioClosed\":" + (stdioClosed ? "true" : "false") +
                     ",\"nativeHandlesClosed\":" + (handlesClosed ? "true" : "false") +
                     ",\"active\":" + active.ToString(CultureInfo.InvariantCulture) +
                     ",\"pids\":" + pidsJson.ToString() +
                     ",\"jobEmptyVerified\":" + (jobEmptyVerified ? "true" : "false") +
                     ",\"peakJobCommitBytes\":" + peakJobCommitBytes.ToString(CultureInfo.InvariantCulture) +
                     ",\"peakCommitOk\":" + (peakCommitOk ? "true" : "false") +
                     ",\"tempRemoved\":" + (tempRemoved ? "true" : "false") +
                     ",\"sessionReleased\":" + (sessionReleased ? "true" : "false") + "}");
            }
        }
    }

    internal static class Program
    {
        public static int Main(string[] args)
        {
            if (args == null || args.Length != 3)
            {
                Console.Error.WriteLine("USAGE: V6WatchdogBroker.exe <v6DllPath> <nodeExePath> <powerHelperPath>");
                return 2;
            }
            try
            {
                BrokerSession session = new BrokerSession(args[0], args[1], args[2]);
                string line;
                while (!session.ShutdownRequested && (line = Console.In.ReadLine()) != null)
                {
                    session.HandleLine(line);
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("BROKER_INIT_FAILED:" + ex.GetType().Name);
                return 1;
            }
        }
    }
}
