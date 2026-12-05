using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace StressForge.TimingR2
{
    /// <summary>
    /// Minimal single-purpose Win32 AC power-status query helper for timing-feasibility-r2.
    /// Strict C# 5 (compatible with Framework csc.exe 4.8.9221.0, /warnaserror+).
    /// Invokes kernel32.dll!GetSystemPowerStatus directly with zero PowerShell,
    /// zero System.Windows.Forms, zero child processes, zero filesystem writes, and zero network I/O.
    /// </summary>
    internal static class PowerStatusProgram
    {
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false, true);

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

        private static void WriteUtf8(Stream stream, string text)
        {
            byte[] data = Utf8NoBom.GetBytes(text);
            stream.Write(data, 0, data.Length);
            stream.Flush();
        }

        public static int Main(string[] args)
        {
            try
            {
                if (args != null && args.Length != 0)
                {
                    using (Stream stderr = Console.OpenStandardError())
                    {
                        WriteUtf8(stderr, "ERROR:UNEXPECTED_ARGS\n");
                    }
                    return 2;
                }

                SYSTEM_POWER_STATUS status;
                if (!GetSystemPowerStatus(out status))
                {
                    int lastError = Marshal.GetLastWin32Error();
                    using (Stream stderr = Console.OpenStandardError())
                    {
                        WriteUtf8(stderr, "ERROR:GET_SYSTEM_POWER_STATUS:" + lastError.ToString(CultureInfo.InvariantCulture) + "\n");
                    }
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

                using (Stream stdout = Console.OpenStandardOutput())
                {
                    WriteUtf8(stdout, token);
                }
                return 0;
            }
            catch
            {
                try
                {
                    using (Stream stderr = Console.OpenStandardError())
                    {
                        WriteUtf8(stderr, "ERROR:UNEXPECTED_EXCEPTION\n");
                    }
                }
                catch
                {
                }
                return 3;
            }
        }
    }
}
