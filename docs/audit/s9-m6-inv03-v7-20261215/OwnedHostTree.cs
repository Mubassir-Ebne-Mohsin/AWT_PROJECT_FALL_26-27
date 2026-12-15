using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace StressForge.Inv03.HostV5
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
    }

    // Source-only V5 engineering candidate. Build/freeze and native loading require separate approval.
    // No BREAKAWAY flags; job handle is never inherited. Parent death closes it and kills the tree.
    public sealed class OwnedTree : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct Accounting { public long User, Kernel, PeriodUser, PeriodKernel; public uint Faults, Total, Active, Terminated; }
        private readonly object gate = new object();
        private IntPtr job, process, thread;
        private Timer timer;
        private long cutoff;
        private bool resumed, disposed, timedOut;
        public uint Id { get; private set; }
        public bool TimedOut { get { lock(gate) { return timedOut; } } }
        private static Exception Error(string what) { return new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),what); }
        private static void Close(ref IntPtr h) { if(h!=IntPtr.Zero && h!=new IntPtr(-1)){NativeMethods.CloseHandle(h);} h=IntPtr.Zero; }
        private static void Attribute(IntPtr list,int key,IntPtr value,int bytes) { if(!NativeMethods.UpdateProcThreadAttribute(list,0,new IntPtr(key),value,new IntPtr(bytes),IntPtr.Zero,IntPtr.Zero))throw Error("UpdateProcThreadAttribute"); }
        private static bool ValidRooted(string s) { return !string.IsNullOrEmpty(s) && s.IndexOf('\0')<0 && Path.IsPathRooted(s); }
        public static OwnedTree CreateSuspended(string image,string commandLine,string cwd,string output,string error,long cutoffUtcTicks)
        {
            int durationMs=checked((int)Math.Floor((new DateTime(cutoffUtcTicks,DateTimeKind.Utc)-DateTime.UtcNow).TotalMilliseconds));
            if(durationMs<1 || durationMs>900000 || !ValidRooted(image) || !ValidRooted(cwd) || !ValidRooted(output) || !ValidRooted(error) || string.IsNullOrEmpty(commandLine) || commandLine.Length>32766 || commandLine.IndexOf('\0')>=0)throw new ArgumentException("Invalid owned launch");
            OwnedTree tree=new OwnedTree();
            IntPtr attrs=IntPtr.Zero,handles=IntPtr.Zero,jobs=IntPtr.Zero,stdin=IntPtr.Zero,stdout=IntPtr.Zero,stderr=IntPtr.Zero,limits=IntPtr.Zero;
            bool initialized=false,transferred=false;
            try
            {
                tree.cutoff=checked(Stopwatch.GetTimestamp()+(long)Math.Floor(durationMs*(double)Stopwatch.Frequency/1000.0));
                tree.job=NativeMethods.CreateJobObjectW(IntPtr.Zero,null);if(tree.job==IntPtr.Zero)throw Error("CreateJobObject");
                var lim=new NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();lim.BasicLimitInformation.LimitFlags=0x2000;
                int size=Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));limits=Marshal.AllocHGlobal(size);Marshal.StructureToPtr(lim,limits,false);
                if(!NativeMethods.SetInformationJobObject(tree.job,9,limits,(uint)size))throw Error("Set kill-on-close");
                var sa=new NativeMethods.SECURITY_ATTRIBUTES();sa.nLength=Marshal.SizeOf(typeof(NativeMethods.SECURITY_ATTRIBUTES));sa.bInheritHandle=1;
                stdin=NativeMethods.CreateFileW("NUL",0x80000000,1|2,ref sa,3,0,IntPtr.Zero);
                stdout=NativeMethods.CreateFileW(output,0x40000000,1,ref sa,1,0,IntPtr.Zero);
                stderr=NativeMethods.CreateFileW(error,0x40000000,1,ref sa,1,0,IntPtr.Zero);
                if(stdin==new IntPtr(-1)||stdout==new IntPtr(-1)||stderr==new IntPtr(-1))throw Error("Create exclusive stdio files");
                IntPtr bytes=IntPtr.Zero;NativeMethods.InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref bytes);
                if(bytes.ToInt64()<=0)throw Error("InitializeProcThreadAttributeList size");
                attrs=Marshal.AllocHGlobal(bytes);
                if(!NativeMethods.InitializeProcThreadAttributeList(attrs,2,0,ref bytes))throw Error("Initialize attributes");initialized=true;
                handles=Marshal.AllocHGlobal(3*IntPtr.Size);Marshal.WriteIntPtr(handles,0,stdin);Marshal.WriteIntPtr(handles,IntPtr.Size,stdout);Marshal.WriteIntPtr(handles,2*IntPtr.Size,stderr);
                Attribute(attrs,0x20002,handles,3*IntPtr.Size);
                jobs=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobs,tree.job);
                // Windows 10+ JOB_LIST makes membership atomic at CreateProcess, before any execution.
                Attribute(attrs,0x2000D,jobs,IntPtr.Size);
                var si=new NativeMethods.STARTUPINFOEX();si.StartupInfo.cb=Marshal.SizeOf(typeof(NativeMethods.STARTUPINFOEX));si.StartupInfo.dwFlags=0x101;si.StartupInfo.wShowWindow=0;si.StartupInfo.hStdInput=stdin;si.StartupInfo.hStdOutput=stdout;si.StartupInfo.hStdError=stderr;si.lpAttributeList=attrs;
                NativeMethods.PROCESS_INFORMATION pi;
                if(Stopwatch.GetTimestamp()>=tree.cutoff)throw new TimeoutException("Expired before create");
                if(!NativeMethods.CreateProcessW(image,new StringBuilder(commandLine),IntPtr.Zero,IntPtr.Zero,true,0x00000004|0x00080000|0x08000000|0x00000400,IntPtr.Zero,cwd,ref si,out pi))throw Error("Create suspended in job");
                tree.process=pi.hProcess;tree.thread=pi.hThread;tree.Id=pi.dwProcessId;
                int remaining=(int)Math.Max(1,Math.Floor((tree.cutoff-Stopwatch.GetTimestamp())*1000.0/Stopwatch.Frequency));
                tree.timer=new Timer(delegate(object unused){lock(tree.gate){if(!tree.disposed){tree.timedOut=true;NativeMethods.TerminateJobObject(tree.job,124);}}},null,remaining,Timeout.Infinite);
                transferred=true;return tree;
            }
            finally
            {
                if(initialized)NativeMethods.DeleteProcThreadAttributeList(attrs);
                if(attrs!=IntPtr.Zero)Marshal.FreeHGlobal(attrs);if(handles!=IntPtr.Zero)Marshal.FreeHGlobal(handles);if(jobs!=IntPtr.Zero)Marshal.FreeHGlobal(jobs);if(limits!=IntPtr.Zero)Marshal.FreeHGlobal(limits);
                Close(ref stdin);Close(ref stdout);Close(ref stderr);
                if(!transferred){tree.EmergencyClose();}
            }
        }
        public void Resume() { lock(gate) { if(disposed||resumed||timedOut||Stopwatch.GetTimestamp()>=cutoff)throw new InvalidOperationException("Resume refused");if(NativeMethods.ResumeThread(thread)==UInt32.MaxValue)throw Error("Resume");resumed=true;Close(ref thread); } }
        public uint ActiveProcesses { get { lock(gate) { if(disposed)throw new ObjectDisposedException("OwnedTree");int size=Marshal.SizeOf(typeof(Accounting));IntPtr b=Marshal.AllocHGlobal(size);try{uint returned;if(!NativeMethods.QueryInformationJobObject(job,1,b,(uint)size,out returned)||returned<(uint)size)throw Error("Job accounting unavailable");return ((Accounting)Marshal.PtrToStructure(b,typeof(Accounting))).Active;}finally{Marshal.FreeHGlobal(b);} } } }
        public bool RootExited { get { lock(gate) { if(disposed)throw new ObjectDisposedException("OwnedTree");uint value=NativeMethods.WaitForSingleObject(process,0);if(value==0xFFFFFFFF)throw Error("Root wait unavailable");return value==0; } } }
        public bool HasExited { get { return RootExited && ActiveProcesses==0; } }
        public int ExitCode { get { lock(gate) { if(!HasExited)throw new InvalidOperationException("Tree still active");uint code;if(!NativeMethods.GetExitCodeProcess(process,out code))throw Error("Exit code unavailable");return unchecked((int)code); } } }
        public bool WaitForExit(int ms) { if(ms<0)throw new ArgumentException("Bounded wait required");long end=checked(Stopwatch.GetTimestamp()+(long)Math.Floor(ms*(double)Stopwatch.Frequency/1000.0));do{if(HasExited)return true;if(Stopwatch.GetTimestamp()>=end)return false;Thread.Sleep(1);}while(true); }
        public void Kill() { lock(gate) { if(disposed)throw new ObjectDisposedException("OwnedTree");if(!NativeMethods.TerminateJobObject(job,125))throw Error("Terminate entire job"); } }
        public void CloseVerified() { lock(gate) { if(!HasExited)throw new InvalidOperationException("Cannot close unverified tree");if(timer!=null){timer.Dispose();timer=null;}disposed=true;Close(ref thread);Close(ref process);Close(ref job);GC.SuppressFinalize(this); } }
        private void EmergencyClose() { lock(gate) { if(timer!=null){timer.Dispose();timer=null;}if(job!=IntPtr.Zero)NativeMethods.TerminateJobObject(job,126);disposed=true;Close(ref job);Close(ref thread);Close(ref process); } }
        public void Dispose() { EmergencyClose();GC.SuppressFinalize(this); }
        ~OwnedTree() { EmergencyClose(); }
    }
}
