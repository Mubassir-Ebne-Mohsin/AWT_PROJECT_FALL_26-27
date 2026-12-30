using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace StressForge.TimingR2
{
    /// <summary>
    /// Minimal single-purpose process-scoped high-resolution waitable-timer pipe pacer V1 for M3 V3.
    /// Strict C# 5 (compatible with Framework64 csc.exe 14.8.10001.0, /target:winexe /warnaserror+).
    /// - Compiled as /target:winexe using direct GetStdHandle/ReadFile/WriteFile (zero conhost.exe).
    /// - Uses CREATE_WAITABLE_TIMER_HIGH_RESOLUTION (process-scoped; ZERO global OS timer/power changes).
    /// - Verifies NtQueryTimerResolution before and after execution (must remain unchanged).
    /// - Exits cleanly on Q command or stdin EOF (fail-safe anti-orphan self-exit).
    /// </summary>
    internal static class HighResPacerProgramV1
    {
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false, true);

        private const int STD_INPUT_HANDLE = -10;
        private const int STD_OUTPUT_HANDLE = -11;
        private const int STD_ERROR_HANDLE = -12;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

        private const uint CREATE_WAITABLE_TIMER_HIGH_RESOLUTION = 0x00000002u;
        private const uint TIMER_ALL_ACCESS = 0x001F0003u;
        private const uint INFINITE_WAIT = 0xFFFFFFFFu;
        private const uint WAIT_FAILED = 0xFFFFFFFFu;

        private const int MAX_ACTIVE_TIMERS = 8192;
        private const int MAX_HEAP_NODES = 32768;
        private const int MAX_TOTAL_ARMS = 65536;
        private const int MAX_LINE_BYTES = 128;
        private const double MAX_TARGET_OFFSET_MS = 300000.0;

        private struct TimerNode
        {
            public long DueTicks;
            public long Id;
        }

        [DllImport("ntdll.dll", ExactSpelling = true)]
        private static extern int NtQueryTimerResolution(
            out uint minimumResolution,
            out uint maximumResolution,
            out uint currentResolution);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern IntPtr CreateWaitableTimerExW(
            IntPtr lpTimerAttributes,
            IntPtr lpTimerName,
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
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CancelWaitableTimer(IntPtr hTimer);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern IntPtr CreateEventW(
            IntPtr lpEventAttributes,
            [MarshalAs(UnmanagedType.Bool)] bool bManualReset,
            [MarshalAs(UnmanagedType.Bool)] bool bInitialState,
            IntPtr lpName);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetEvent(IntPtr hEvent);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern uint WaitForMultipleObjects(
            uint nCount,
            [In] IntPtr[] lpHandles,
            [MarshalAs(UnmanagedType.Bool)] bool bWaitAll,
            uint dwMilliseconds);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        private static extern IntPtr GetStdHandle(int nStdHandle);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool ReadFile(
            IntPtr hFile,
            [Out] byte[] lpBuffer,
            uint nNumberOfBytesToRead,
            out uint lpNumberOfBytesRead,
            IntPtr lpOverlapped);

        [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool WriteFile(
            IntPtr hFile,
            [In] byte[] lpBuffer,
            uint nNumberOfBytesToWrite,
            out uint lpNumberOfBytesWritten,
            IntPtr lpOverlapped);

        private static readonly object StateLock = new object();
        private static readonly object WriteLock = new object();

        private static IntPtr _hStdin = IntPtr.Zero;
        private static IntPtr _hStdout = IntPtr.Zero;
        private static IntPtr _hStderr = IntPtr.Zero;
        private static IntPtr _hWakeEvent = IntPtr.Zero;

        private static Stopwatch _sw;
        private static double _ticksPerMs;
        private static long _anchorTicks;

        private static TimerNode[] _heap = new TimerNode[1024];
        private static int _heapCount;
        private static readonly HashSet<long> _activeIds = new HashSet<long>();

        private static bool _timerArmed;
        private static long _armedDueTicks;
        private static long _armedTopId;

        private static long _totalArms;
        private static long _firedCount;
        private static long _cancelledCount;

        private static volatile bool _shutdownRequested;
        private static volatile int _protocolExitCode;

        private static bool IsValidHandle(IntPtr h)
        {
            return h != IntPtr.Zero && h != INVALID_HANDLE_VALUE;
        }

        private static bool WriteUtf8(IntPtr handle, string text)
        {
            if (!IsValidHandle(handle))
            {
                return false;
            }
            byte[] data = Utf8NoBom.GetBytes(text);
            lock (WriteLock)
            {
                int offset = 0;
                while (offset < data.Length)
                {
                    int remaining = data.Length - offset;
                    byte[] chunk;
                    if (offset == 0)
                    {
                        chunk = data;
                    }
                    else
                    {
                        chunk = new byte[remaining];
                        Buffer.BlockCopy(data, offset, chunk, 0, remaining);
                    }
                    uint written;
                    if (!WriteFile(handle, chunk, (uint)chunk.Length, out written, IntPtr.Zero) || written == 0)
                    {
                        return false;
                    }
                    offset += (int)written;
                }
            }
            return true;
        }

        private static void WriteError(string code)
        {
            WriteUtf8(_hStderr, "ERR," + code + "\n");
        }

        private static void HeapPush(TimerNode node)
        {
            if (_heapCount >= _heap.Length)
            {
                if (_heapCount >= MAX_HEAP_NODES)
                {
                    CompactHeap();
                }
                if (_heapCount >= _heap.Length)
                {
                    int nextCap = _heap.Length * 2;
                    if (nextCap > MAX_HEAP_NODES)
                    {
                        nextCap = MAX_HEAP_NODES;
                    }
                    TimerNode[] grown = new TimerNode[nextCap];
                    Array.Copy(_heap, 0, grown, 0, _heapCount);
                    _heap = grown;
                }
            }
            int i = _heapCount++;
            _heap[i] = node;
            while (i > 0)
            {
                int parent = (i - 1) >> 1;
                if (_heap[parent].DueTicks <= _heap[i].DueTicks)
                {
                    break;
                }
                TimerNode tmp = _heap[parent];
                _heap[parent] = _heap[i];
                _heap[i] = tmp;
                i = parent;
            }
        }

        private static TimerNode HeapPop()
        {
            TimerNode top = _heap[0];
            _heapCount--;
            if (_heapCount > 0)
            {
                _heap[0] = _heap[_heapCount];
                SiftDown(0);
            }
            return top;
        }

        private static void SiftDown(int i)
        {
            while (true)
            {
                int left = (i << 1) + 1;
                if (left >= _heapCount)
                {
                    break;
                }
                int right = left + 1;
                int smallest = left;
                if (right < _heapCount && _heap[right].DueTicks < _heap[left].DueTicks)
                {
                    smallest = right;
                }
                if (_heap[i].DueTicks <= _heap[smallest].DueTicks)
                {
                    break;
                }
                TimerNode tmp = _heap[i];
                _heap[i] = _heap[smallest];
                _heap[smallest] = tmp;
                i = smallest;
            }
        }

        private static void CompactHeap()
        {
            int write = 0;
            for (int read = 0; read < _heapCount; read++)
            {
                if (_activeIds.Contains(_heap[read].Id))
                {
                    _heap[write++] = _heap[read];
                }
            }
            _heapCount = write;
            for (int i = (_heapCount >> 1) - 1; i >= 0; i--)
            {
                SiftDown(i);
            }
        }

        private static void PruneCancelledTop()
        {
            while (_heapCount > 0 && !_activeIds.Contains(_heap[0].Id))
            {
                HeapPop();
            }
        }

        private static bool ProcessCommandLine(string line, ref bool needWake, ref bool sendPong)
        {
            if (line.Length == 0)
            {
                return true;
            }
            if (line == "Q")
            {
                _shutdownRequested = true;
                needWake = true;
                return false;
            }
            if (line == "P")
            {
                _anchorTicks = _sw.ElapsedTicks;
                sendPong = true;
                return true;
            }
            if (line.Length >= 3 && line[0] == 'C' && line[1] == ',')
            {
                long cancelId;
                if (!long.TryParse(line.Substring(2), NumberStyles.Integer, CultureInfo.InvariantCulture, out cancelId) || cancelId <= 0)
                {
                    WriteError("BAD_CANCEL_ID");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                if (_activeIds.Remove(cancelId))
                {
                    _cancelledCount++;
                    if (_timerArmed && cancelId == _armedTopId)
                    {
                        needWake = true;
                    }
                }
                return true;
            }
            if (line.Length >= 5 && line[0] == 'D' && line[1] == ',')
            {
                int secondComma = line.IndexOf(',', 2);
                if (secondComma <= 2 || secondComma >= line.Length - 1)
                {
                    WriteError("BAD_ARM_FORMAT");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                long id;
                double offsetMs;
                if (!long.TryParse(line.Substring(2, secondComma - 2), NumberStyles.Integer, CultureInfo.InvariantCulture, out id) || id <= 0)
                {
                    WriteError("BAD_ARM_ID");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                if (!double.TryParse(line.Substring(secondComma + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out offsetMs)
                    || double.IsNaN(offsetMs) || double.IsInfinity(offsetMs) || offsetMs < 0.0 || offsetMs > MAX_TARGET_OFFSET_MS)
                {
                    WriteError("BAD_ARM_OFFSET");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                if (_activeIds.Contains(id))
                {
                    WriteError("DUPLICATE_ID");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                if (_activeIds.Count >= MAX_ACTIVE_TIMERS || _totalArms >= MAX_TOTAL_ARMS)
                {
                    WriteError("TIMER_CAPACITY_EXCEEDED");
                    _protocolExitCode = 7;
                    _shutdownRequested = true;
                    needWake = true;
                    return false;
                }
                if (_heapCount >= MAX_HEAP_NODES)
                {
                    CompactHeap();
                    if (_heapCount >= MAX_HEAP_NODES)
                    {
                        WriteError("HEAP_CAPACITY_EXCEEDED");
                        _protocolExitCode = 7;
                        _shutdownRequested = true;
                        needWake = true;
                        return false;
                    }
                }
                long deltaTicks = offsetMs <= 0.0 ? 0L : (long)Math.Ceiling(offsetMs * _ticksPerMs);
                long dueTicks = _anchorTicks + deltaTicks;
                _activeIds.Add(id);
                _totalArms++;
                TimerNode node;
                node.DueTicks = dueTicks;
                node.Id = id;
                HeapPush(node);
                if (!_timerArmed || dueTicks < _armedDueTicks)
                {
                    needWake = true;
                }
                return true;
            }
            WriteError("UNKNOWN_COMMAND");
            _protocolExitCode = 7;
            _shutdownRequested = true;
            needWake = true;
            return false;
        }

        private static void StdinReaderLoop()
        {
            byte[] readBuf = new byte[8192];
            byte[] lineBuf = new byte[MAX_LINE_BYTES + 1];
            int lineLen = 0;
            List<string> batch = new List<string>(64);

            try
            {
                while (!_shutdownRequested)
                {
                    uint bytesRead;
                    if (!ReadFile(_hStdin, readBuf, (uint)readBuf.Length, out bytesRead, IntPtr.Zero) || bytesRead == 0)
                    {
                        _shutdownRequested = true;
                        SetEvent(_hWakeEvent);
                        return;
                    }

                    batch.Clear();
                    bool lineTooLong = false;
                    for (int i = 0; i < (int)bytesRead; i++)
                    {
                        byte b = readBuf[i];
                        if (b == (byte)'\n')
                        {
                            int len = lineLen;
                            if (len > 0 && lineBuf[len - 1] == (byte)'\r')
                            {
                                len--;
                            }
                            batch.Add(Utf8NoBom.GetString(lineBuf, 0, len));
                            lineLen = 0;
                        }
                        else
                        {
                            if (lineLen >= MAX_LINE_BYTES)
                            {
                                lineTooLong = true;
                                break;
                            }
                            lineBuf[lineLen++] = b;
                        }
                    }

                    if (lineTooLong)
                    {
                        WriteError("LINE_TOO_LONG");
                        _protocolExitCode = 7;
                        _shutdownRequested = true;
                        SetEvent(_hWakeEvent);
                        return;
                    }

                    if (batch.Count == 0)
                    {
                        continue;
                    }

                    bool needWake = false;
                    bool sendPong = false;
                    bool keepReading = true;
                    lock (StateLock)
                    {
                        for (int j = 0; j < batch.Count; j++)
                        {
                            if (!ProcessCommandLine(batch[j], ref needWake, ref sendPong))
                            {
                                keepReading = false;
                                break;
                            }
                        }
                    }
                    if (sendPong)
                    {
                        if (!WriteUtf8(_hStdout, "P\n"))
                        {
                            _shutdownRequested = true;
                            SetEvent(_hWakeEvent);
                            return;
                        }
                    }
                    if (needWake)
                    {
                        SetEvent(_hWakeEvent);
                    }
                    if (!keepReading)
                    {
                        return;
                    }
                }
            }
            catch
            {
                WriteError("STDIN_READER_EXCEPTION");
                _protocolExitCode = 7;
                _shutdownRequested = true;
                SetEvent(_hWakeEvent);
            }
        }

        public static int Main(string[] args)
        {
            _hStdin = GetStdHandle(STD_INPUT_HANDLE);
            _hStdout = GetStdHandle(STD_OUTPUT_HANDLE);
            _hStderr = GetStdHandle(STD_ERROR_HANDLE);

            if (args == null || args.Length != 1 || args[0] != "--pacer-v1")
            {
                WriteError("UNEXPECTED_ARGS");
                return 2;
            }
            if (!IsValidHandle(_hStdin) || !IsValidHandle(_hStdout))
            {
                WriteError("INVALID_STD_HANDLES");
                return 3;
            }

            uint beforeMin, beforeMax, beforeCur;
            int ntBefore = NtQueryTimerResolution(out beforeMin, out beforeMax, out beforeCur);
            if (ntBefore != 0)
            {
                WriteError("NT_QUERY_BEFORE:" + ntBefore.ToString(CultureInfo.InvariantCulture));
                return 4;
            }

            IntPtr hTimer = CreateWaitableTimerExW(
                IntPtr.Zero,
                IntPtr.Zero,
                CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                TIMER_ALL_ACCESS);
            if (!IsValidHandle(hTimer))
            {
                WriteError("HIGH_RES_TIMER_UNSUPPORTED:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
                return 4;
            }

            _hWakeEvent = CreateEventW(IntPtr.Zero, false, false, IntPtr.Zero);
            if (!IsValidHandle(_hWakeEvent))
            {
                CloseHandle(hTimer);
                WriteError("CREATE_EVENT_FAILED:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
                return 4;
            }

            int exitCode = 0;
            Thread reader = null;
            try
            {
                _sw = Stopwatch.StartNew();
                _ticksPerMs = (double)Stopwatch.Frequency / 1000.0;
                _anchorTicks = _sw.ElapsedTicks;

                string readyLine = string.Format(
                    CultureInfo.InvariantCulture,
                    "READY,{0},{1},{2}\n",
                    beforeCur,
                    beforeMin,
                    beforeMax);
                if (!WriteUtf8(_hStdout, readyLine))
                {
                    return 3;
                }

                reader = new Thread(StdinReaderLoop);
                reader.IsBackground = true;
                reader.Start();

                IntPtr[] oneHandle = new IntPtr[1];
                oneHandle[0] = _hWakeEvent;
                IntPtr[] twoHandles = new IntPtr[2];
                twoHandles[0] = _hWakeEvent;
                twoHandles[1] = hTimer;

                List<long> dueIds = new List<long>(64);
                StringBuilder fireBuf = new StringBuilder(1024);

                while (!_shutdownRequested)
                {
                    dueIds.Clear();
                    bool hasNext = false;
                    long nextDueTicks = 0;
                    long nowTicks = _sw.ElapsedTicks;

                    lock (StateLock)
                    {
                        PruneCancelledTop();
                        while (_heapCount > 0 && _heap[0].DueTicks <= nowTicks)
                        {
                            TimerNode popped = HeapPop();
                            if (_activeIds.Remove(popped.Id))
                            {
                                dueIds.Add(popped.Id);
                                _firedCount++;
                            }
                            PruneCancelledTop();
                        }
                        if (_heapCount > 0)
                        {
                            hasNext = true;
                            nextDueTicks = _heap[0].DueTicks;
                            _timerArmed = true;
                            _armedDueTicks = nextDueTicks;
                            _armedTopId = _heap[0].Id;
                        }
                        else
                        {
                            _timerArmed = false;
                            _armedDueTicks = 0;
                            _armedTopId = 0;
                        }
                    }

                    if (dueIds.Count > 0)
                    {
                        fireBuf.Length = 0;
                        for (int i = 0; i < dueIds.Count; i++)
                        {
                            fireBuf.Append("F,");
                            fireBuf.Append(dueIds[i].ToString(CultureInfo.InvariantCulture));
                            fireBuf.Append('\n');
                        }
                        if (!WriteUtf8(_hStdout, fireBuf.ToString()))
                        {
                            _shutdownRequested = true;
                            break;
                        }
                    }

                    if (_shutdownRequested)
                    {
                        break;
                    }

                    if (hasNext)
                    {
                        long remainingTicks = nextDueTicks - _sw.ElapsedTicks;
                        if (remainingTicks <= 0)
                        {
                            continue;
                        }
                        long remaining100ns = (long)Math.Ceiling((double)remainingTicks * 10000000.0 / (double)Stopwatch.Frequency);
                        if (remaining100ns < 1L)
                        {
                            remaining100ns = 1L;
                        }
                        long negDueTime = -remaining100ns;
                        if (!SetWaitableTimer(hTimer, ref negDueTime, 0, IntPtr.Zero, IntPtr.Zero, false))
                        {
                            WriteError("SET_WAITABLE_TIMER_FAILED:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
                            exitCode = 5;
                            break;
                        }
                        uint waitRes = WaitForMultipleObjects(2u, twoHandles, false, INFINITE_WAIT);
                        if (waitRes == WAIT_FAILED)
                        {
                            WriteError("WAIT_FAILED:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
                            exitCode = 5;
                            break;
                        }
                    }
                    else
                    {
                        CancelWaitableTimer(hTimer);
                        uint waitRes = WaitForMultipleObjects(1u, oneHandle, false, INFINITE_WAIT);
                        if (waitRes == WAIT_FAILED)
                        {
                            WriteError("WAIT_WAKE_FAILED:" + Marshal.GetLastWin32Error().ToString(CultureInfo.InvariantCulture));
                            exitCode = 5;
                            break;
                        }
                    }
                }

                CancelWaitableTimer(hTimer);
                if (reader != null)
                {
                    reader.Join(250);
                }

                uint afterMin, afterMax, afterCur;
                int ntAfter = NtQueryTimerResolution(out afterMin, out afterMax, out afterCur);
                bool unchanged = ntAfter == 0 && afterCur == beforeCur;

                long finalFired;
                long finalCancelled;
                int finalActive;
                lock (StateLock)
                {
                    finalFired = _firedCount;
                    finalCancelled = _cancelledCount;
                    finalActive = _activeIds.Count;
                }

                string doneLine = string.Format(
                    CultureInfo.InvariantCulture,
                    "DONE,{0},{1},{2},{3},{4},{5}\n",
                    beforeCur,
                    ntAfter == 0 ? afterCur : 0u,
                    unchanged ? 1 : 0,
                    finalFired,
                    finalCancelled,
                    finalActive);
                WriteUtf8(_hStdout, doneLine);

                if (exitCode == 0 && _protocolExitCode != 0)
                {
                    exitCode = _protocolExitCode;
                }
                if (exitCode == 0 && !unchanged)
                {
                    WriteError("GLOBAL_TIMER_RES_CHANGED");
                    exitCode = 6;
                }
                return exitCode;
            }
            catch
            {
                WriteError("UNEXPECTED_EXCEPTION");
                return 8;
            }
            finally
            {
                CancelWaitableTimer(hTimer);
                CloseHandle(hTimer);
                CloseHandle(_hWakeEvent);
            }
        }
    }
}
