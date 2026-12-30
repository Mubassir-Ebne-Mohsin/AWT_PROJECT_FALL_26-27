// STRESSFORGE Region Lab S8-M3 — Read-Only Timer Resolution & Process-Scoped High-Res Waitable Timer Micro-Diagnostic (V1)
// Strictly C# 5 compatible with Framework64 csc.exe (14.8.10001.0).
// SAFETY CONTRACT:
// - NEVER modifies global Windows timer or power settings (no timeBeginPeriod, no NtSetTimerResolution, no powercfg).
// - Uses ONLY read-only NtQueryTimerResolution / GetSystemTimeAdjustment and process-scoped CREATE_WAITABLE_TIMER_HIGH_RESOLUTION.
// - Accepts ONLY exact modes:
//     --query-and-self-test   : reads OS timer resolution, runs 200-sample in-process high-res waitable timer self-test, re-reads OS timer resolution, emits one JSON line.
//     --pipe-ticks            : reads schedule lines ("S,<index>,<offsetMs>") terminated by "GO" on stdin, sleeps via process-scoped high-res waitable timer, emits "T,<index>,<targetMs>,<actualMs>\n" per tick and "DONE,<beforeCur100ns>,<afterCur100ns>\n".
// - Any unexpected arguments exit with code 2 and empty stdout.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace StressforgeTimerDiagV1
{
    internal static class Program
    {
        private const uint CREATE_WAITABLE_TIMER_HIGH_RESOLUTION = 0x00000002;
        private const uint TIMER_ALL_ACCESS = 0x001F0003;
        private const uint WAIT_OBJECT_0 = 0x00000000;
        private const int MAX_TICKS = 512;
        private const double MAX_SCHEDULE_SPAN_MS = 10000.0;

        [DllImport("ntdll.dll", ExactSpelling = true)]
        private static extern int NtQueryTimerResolution(
            out uint minimumResolution100ns,
            out uint maximumResolution100ns,
            out uint currentResolution100ns);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetSystemTimeAdjustment(
            out uint lpTimeAdjustment,
            out uint lpTimeIncrement,
            [MarshalAs(UnmanagedType.Bool)] out bool lpTimeAdjustmentDisabled);

        [DllImport("kernel32.dll", EntryPoint = "CreateWaitableTimerExW", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
        private static extern IntPtr CreateWaitableTimerEx(
            IntPtr lpTimerAttributes,
            string lpTimerName,
            uint dwFlags,
            uint dwDesiredAccess);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetWaitableTimer(
            IntPtr hTimer,
            ref long pDueTime,
            int lPeriod,
            IntPtr pfnCompletionRoutine,
            IntPtr lpArgToCompletionRoutine,
            [MarshalAs(UnmanagedType.Bool)] bool fResume);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        private struct OsTimerInfo
        {
            public int NtStatus;
            public uint MinRes100ns;
            public uint MaxRes100ns;
            public uint CurRes100ns;
            public bool TimeAdjOk;
            public uint TimeAdjustment;
            public uint TimeIncrement;
            public bool TimeAdjustmentDisabled;
        }

        private static OsTimerInfo QueryOsTimer()
        {
            OsTimerInfo info = new OsTimerInfo();
            uint minR, maxR, curR;
            info.NtStatus = NtQueryTimerResolution(out minR, out maxR, out curR);
            info.MinRes100ns = minR;
            info.MaxRes100ns = maxR;
            info.CurRes100ns = curR;
            uint adj, inc;
            bool disabled;
            info.TimeAdjOk = GetSystemTimeAdjustment(out adj, out inc, out disabled);
            info.TimeAdjustment = adj;
            info.TimeIncrement = inc;
            info.TimeAdjustmentDisabled = disabled;
            return info;
        }

        private static string Fmt(double v)
        {
            return v.ToString("0.######", CultureInfo.InvariantCulture);
        }

        private static double TicksToMs(long ticks)
        {
            return (ticks * 1000.0) / (double)Stopwatch.Frequency;
        }

        private static bool SleepHighResUntil(IntPtr hTimer, Stopwatch sw, double targetMs, out int win32Err)
        {
            win32Err = 0;
            while (true)
            {
                double nowMs = TicksToMs(sw.ElapsedTicks);
                double remMs = targetMs - nowMs;
                if (remMs <= 0.0) return true;
                long rel100ns = -(long)Math.Ceiling(remMs * 10000.0);
                if (rel100ns >= 0) rel100ns = -1;
                if (!SetWaitableTimer(hTimer, ref rel100ns, 0, IntPtr.Zero, IntPtr.Zero, false))
                {
                    win32Err = Marshal.GetLastWin32Error();
                    return false;
                }
                uint waitRes = WaitForSingleObject(hTimer, 5000);
                if (waitRes != WAIT_OBJECT_0)
                {
                    win32Err = Marshal.GetLastWin32Error();
                    return false;
                }
            }
        }

        private static int RunQueryAndSelfTest()
        {
            OsTimerInfo before = QueryOsTimer();
            IntPtr hTimer = CreateWaitableTimerEx(IntPtr.Zero, null, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
            int createErr = hTimer == IntPtr.Zero ? Marshal.GetLastWin32Error() : 0;

            List<double> offsets = new List<double>();
            List<double> lateness = new List<double>();
            bool runOk = false;
            int waitErr = 0;

            if (hTimer != IntPtr.Zero)
            {
                try
                {
                    // Deterministic 200-sample non-integer schedule (~2.2 s total, 4.0 to 18.0 ms spacings).
                    double t = 0.0;
                    uint state = 9209u;
                    for (int i = 0; i < 200; i++)
                    {
                        state = unchecked(state * 1664525u + 1013904223u);
                        double u = (double)(state & 0x00FFFFFFu) / 16777216.0;
                        double gap = 4.0 + u * 14.0;
                        t += gap;
                        offsets.Add(t);
                    }

                    Stopwatch sw = Stopwatch.StartNew();
                    runOk = true;
                    for (int i = 0; i < offsets.Count; i++)
                    {
                        if (!SleepHighResUntil(hTimer, sw, offsets[i], out waitErr))
                        {
                            runOk = false;
                            break;
                        }
                        double actualMs = TicksToMs(sw.ElapsedTicks);
                        lateness.Add(actualMs - offsets[i]);
                    }
                }
                finally
                {
                    CloseHandle(hTimer);
                }
            }

            OsTimerInfo after = QueryOsTimer();

            StringBuilder sb = new StringBuilder();
            sb.Append("{\"kind\":\"win32-timer-diag-v1-self-test\"");
            sb.Append(",\"stopwatchFrequency\":").Append(Stopwatch.Frequency);
            sb.Append(",\"stopwatchHighRes\":").Append(Stopwatch.IsHighResolution ? "true" : "false");
            sb.Append(",\"before\":{");
            sb.Append("\"ntStatus\":").Append(before.NtStatus);
            sb.Append(",\"minRes100ns\":").Append(before.MinRes100ns);
            sb.Append(",\"maxRes100ns\":").Append(before.MaxRes100ns);
            sb.Append(",\"curRes100ns\":").Append(before.CurRes100ns);
            sb.Append(",\"curResMs\":").Append(Fmt(before.CurRes100ns / 10000.0));
            sb.Append(",\"timeAdjOk\":").Append(before.TimeAdjOk ? "true" : "false");
            sb.Append(",\"timeAdjustment\":").Append(before.TimeAdjustment);
            sb.Append(",\"timeIncrement\":").Append(before.TimeIncrement);
            sb.Append(",\"timeAdjustmentDisabled\":").Append(before.TimeAdjustmentDisabled ? "true" : "false");
            sb.Append("}");
            sb.Append(",\"after\":{");
            sb.Append("\"ntStatus\":").Append(after.NtStatus);
            sb.Append(",\"curRes100ns\":").Append(after.CurRes100ns);
            sb.Append(",\"curResMs\":").Append(Fmt(after.CurRes100ns / 10000.0));
            sb.Append(",\"unchanged\":").Append(after.CurRes100ns == before.CurRes100ns ? "true" : "false");
            sb.Append("}");
            sb.Append(",\"highResTimerSupported\":").Append(hTimer != IntPtr.Zero ? "true" : "false");
            sb.Append(",\"createWin32Error\":").Append(createErr);
            sb.Append(",\"selfTestOk\":").Append(runOk ? "true" : "false");
            sb.Append(",\"waitWin32Error\":").Append(waitErr);
            sb.Append(",\"sampleCount\":").Append(lateness.Count);
            sb.Append(",\"latenessMs\":[");
            for (int i = 0; i < lateness.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(Fmt(lateness[i]));
            }
            sb.Append("]}");
            Console.Out.WriteLine(sb.ToString());
            Console.Out.Flush();
            return (hTimer != IntPtr.Zero && runOk) ? 0 : 1;
        }

        private static int RunPipeTicks()
        {
            OsTimerInfo before = QueryOsTimer();
            List<int> ids = new List<int>();
            List<double> targets = new List<double>();
            double prevTarget = -1.0;

            string line;
            bool sawGo = false;
            while ((line = Console.In.ReadLine()) != null)
            {
                line = line.Trim();
                if (line.Length == 0) continue;
                if (line == "GO") { sawGo = true; break; }
                string[] parts = line.Split(',');
                if (parts.Length != 3 || parts[0] != "S") return 3;
                int idx;
                double off;
                if (!int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out idx)) return 3;
                if (!double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out off)) return 3;
                if (double.IsNaN(off) || double.IsInfinity(off) || ids.Count >= MAX_TICKS || off < 0.0 || off > MAX_SCHEDULE_SPAN_MS || off < prevTarget) return 3;
                ids.Add(idx);
                targets.Add(off);
                prevTarget = off;
            }

            if (!sawGo || ids.Count == 0) return 3;

            IntPtr hTimer = CreateWaitableTimerEx(IntPtr.Zero, null, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
            if (hTimer == IntPtr.Zero)
            {
                Console.Out.WriteLine("ERR,CREATE_FAILED," + Marshal.GetLastWin32Error());
                Console.Out.Flush();
                return 4;
            }

            try
            {
                // Warm up Console.Out / pipe path before starting anchor clock to eliminate cold-start ANCHOR skew.
                Console.Out.WriteLine("READY");
                Console.Out.Flush();
                Stopwatch sw = Stopwatch.StartNew();
                Console.Out.WriteLine("ANCHOR," + Fmt(TicksToMs(sw.ElapsedTicks)));
                Console.Out.Flush();
                for (int i = 0; i < ids.Count; i++)
                {
                    int waitErr;
                    if (!SleepHighResUntil(hTimer, sw, targets[i], out waitErr))
                    {
                        Console.Out.WriteLine("ERR,WAIT_FAILED," + waitErr);
                        Console.Out.Flush();
                        return 5;
                    }
                    double actualMs = TicksToMs(sw.ElapsedTicks);
                    Console.Out.WriteLine("T," + ids[i].ToString(CultureInfo.InvariantCulture) + "," + Fmt(targets[i]) + "," + Fmt(actualMs));
                    Console.Out.Flush();
                }
            }
            finally
            {
                CloseHandle(hTimer);
            }

            OsTimerInfo after = QueryOsTimer();
            Console.Out.WriteLine(
                "DONE," +
                before.CurRes100ns.ToString(CultureInfo.InvariantCulture) + "," +
                after.CurRes100ns.ToString(CultureInfo.InvariantCulture) + "," +
                (before.CurRes100ns == after.CurRes100ns ? "1" : "0"));
            Console.Out.Flush();
            return 0;
        }

        private static int Main(string[] args)
        {
            if (args == null || args.Length != 1) return 2;
            if (args[0] == "--query-and-self-test") return RunQueryAndSelfTest();
            if (args[0] == "--pipe-ticks") return RunPipeTicks();
            return 2;
        }
    }
}
