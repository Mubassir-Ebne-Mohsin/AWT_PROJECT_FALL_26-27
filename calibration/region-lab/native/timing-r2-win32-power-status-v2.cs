using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace StressForge.TimingR2
{
    /// <summary>
    /// Minimal single-purpose Win32 AC power-status query helper V2 for timing-feasibility-r2 Stage B V8.
    /// Strict C# 5 (compatible with Framework64 csc.exe 14.8.10001.0, /target:winexe /warnaserror+).
    /// Compiled as non-console Windows subsystem (/target:winexe) and writes directly to inherited
    /// stdout/stderr pipe handles via kernel32.dll!GetStdHandle + WriteFile with ZERO System.Console
    /// initialization, ZERO console host (conhost.exe) allocation, ZERO child processes,
    /// ZERO filesystem writes, and ZERO network I/O.
    /// </summary>
    internal static class PowerStatusProgramV2
    {
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false, true);

        private const int STD_OUTPUT_HANDLE = -11;
        private const int STD_ERROR_HANDLE = -12;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);

        [StructLayout(LayoutKind.Sequential)]
        private struct SYSTEM_POWER_STATUS
        {
            public byte ACLineStatus;
            public byte BatteryFlag;
            public byte BatteryLifePercent;
            public byte SystemStatusFlag;
            public uint BatteryLifeTime;
            public uint BatteryFullLifeTime;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS lpSystemPowerStatus);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int nStdHandle);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool WriteFile(
            IntPtr hFile,
            byte[] lpBuffer,
            uint nNumberOfBytesToWrite,
            out uint lpNumberOfBytesWritten,
            IntPtr lpOverlapped);

        private static bool WriteUtf8ToStdHandle(int stdHandleId, string text)
        {
            IntPtr handle = GetStdHandle(stdHandleId);
            if (handle == IntPtr.Zero || handle == INVALID_HANDLE_VALUE)
            {
                return false;
            }
            byte[] data = Utf8NoBom.GetBytes(text);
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
            return true;
        }

        public static int Main(string[] args)
        {
            try
            {
                if (args != null && args.Length != 0)
                {
                    WriteUtf8ToStdHandle(STD_ERROR_HANDLE, "ERROR:UNEXPECTED_ARGS\n");
                    return 2;
                }

                SYSTEM_POWER_STATUS status;
                if (!GetSystemPowerStatus(out status))
                {
                    int lastError = Marshal.GetLastWin32Error();
                    WriteUtf8ToStdHandle(
                        STD_ERROR_HANDLE,
                        "ERROR:GET_SYSTEM_POWER_STATUS:" + lastError.ToString(CultureInfo.InvariantCulture) + "\n");
                    return 1;
                }

                string token;
                if (status.ACLineStatus == 1)
                {
                    token = "Online\n";
                }
                else if (status.ACLineStatus == 0)
                {
                    token = "Offline\n";
                }
                else
                {
                    // ACLineStatus == 255 (unknown) or any undocumented byte maps conservatively to Unknown.
                    token = "Unknown\n";
                }

                if (!WriteUtf8ToStdHandle(STD_OUTPUT_HANDLE, token))
                {
                    return 3;
                }
                return 0;
            }
            catch
            {
                try
                {
                    WriteUtf8ToStdHandle(STD_ERROR_HANDLE, "ERROR:UNEXPECTED_EXCEPTION\n");
                }
                catch
                {
                }
                return 3;
            }
        }
    }
}
