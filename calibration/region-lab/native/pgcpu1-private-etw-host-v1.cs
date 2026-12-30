using System;using System.Collections.Generic;using System.Diagnostics;using System.Globalization;using System.IO;using System.Runtime.InteropServices;using System.Security.Cryptography;using System.Text;using System.Web.Script.Serialization;
namespace StressForge.PgCpu1 {
 public static class PrivateEtwHost {
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=32768,RecursionLimit=12};
  static Dictionary<string,object> binding;static long last;static EtwAcquisitionV2 source;static long fallbackCutoff;static bool sealedOnce;static IntPtr job;
  static string S(Dictionary<string,object>d,string k){object v;if(!d.TryGetValue(k,out v)||!(v is string)||((string)v).Length>4096)throw new Exception("STRING");return (string)v;}
  static long L(Dictionary<string,object>d,string k){long n;if(!Int64.TryParse(S(d,k),NumberStyles.None,CultureInfo.InvariantCulture,out n))throw new Exception("INTEGER");return n;}
  static string T(long v){return v.ToString(CultureInfo.InvariantCulture);}
  static Dictionary<string,object> Obj(params object[] p){var d=new Dictionary<string,object>();for(int i=0;i<p.Length;i+=2)d.Add((string)p[i],p[i+1]);return d;}
  static string ReadLine(){var b=new StringBuilder();for(;;){int c=Console.In.Read();if(c<0){if(b.Length!=0)throw new Exception("TRUNCATED");return null;}if(c==10)return b.ToString();if(c==13)continue;if(b.Length>=16384)throw new Exception("INPUT_CAP");b.Append((char)c);}}
  static string HashFile(string path){using(var f=File.OpenRead(path))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
  static Dictionary<string,object> Envelope(long id,string op,string type,object data){return Obj("type",type,"id",id,"op",op,"nonce",binding["nonce"],"runId",binding["runId"],"cellId",binding["cellId"],"generation",binding["generation"],"scopeToken",binding["scopeToken"],"sessionId",binding["sessionId"],"data",data);}
  static byte[] Emit(Dictionary<string,object> value){string text=Json.Serialize(value);byte[] b=Encoding.UTF8.GetBytes(text+"\n");if(b.Length>32768)throw new Exception("OUTPUT_CAP");Console.Out.Write(text);Console.Out.Write('\n');Console.Out.Flush();return b;}
  static void Validate(Dictionary<string,object> m){foreach(string k in new string[]{"nonce","runId","cellId","generation","scopeToken","sessionId"})if(S(m,k)!=S(binding,k))throw new Exception("CONTEXT");}
  static string Birth(int pid){using(Process p=Process.GetProcessById(pid))return T(p.StartTime.ToUniversalTime().ToFileTimeUtc());}
  static int ParentPid(){BasicInfo b;int length;if(NtQueryInformationProcess(GetCurrentProcess(),0,out b,Marshal.SizeOf(typeof(BasicInfo)),out length)!=0)throw new Exception("PARENT_QUERY");return checked((int)b.Parent.ToInt64());}
  static object OwnJob(Guid guid){job=CreateJobObjectW(IntPtr.Zero,"sf-pgcpu1-observer-"+guid.ToString("N"));int error=Marshal.GetLastWin32Error();if(job==IntPtr.Zero||error==183)throw new Exception("JOB_CREATE");var limit=new ExtendedLimits();limit.Basic.Flags=0x2000|0x8;limit.Basic.ActiveProcessLimit=1;int size=Marshal.SizeOf(typeof(ExtendedLimits));IntPtr buffer=Marshal.AllocHGlobal(size);try{Marshal.StructureToPtr(limit,buffer,false);if(!SetInformationJobObject(job,9,buffer,(uint)size)||!AssignProcessToJobObject(job,GetCurrentProcess()))throw new Exception("JOB_ASSIGN");}finally{Marshal.FreeHGlobal(buffer);}buffer=Marshal.AllocHGlobal(40);try{uint length;if(!QueryInformationJobObject(job,3,buffer,40,out length)||Marshal.ReadInt32(buffer,0)!=1||Marshal.ReadInt32(buffer,4)!=1||Marshal.ReadInt64(buffer,8)!=Process.GetCurrentProcess().Id)throw new Exception("JOB_VERIFY");}finally{Marshal.FreeHGlobal(buffer);}return Obj("name","sf-pgcpu1-observer-"+guid.ToString("N"),"pid",Process.GetCurrentProcess().Id,"assignedCount",1,"activeProcessLimit",1,"killOnClose",true);}
  public static int Main(string[] args){
   Console.InputEncoding=new UTF8Encoding(false,true);Console.OutputEncoding=new UTF8Encoding(false,true);
   try{
    if(args.Length!=0||Environment.OSVersion.Platform!=PlatformID.Win32NT||IntPtr.Size!=8||GetFileType(GetStdHandle(-10))!=3||GetFileType(GetStdHandle(-11))!=3)throw new Exception("PRIVATE_PIPES_REQUIRED");
    string line=ReadLine();if(line==null)throw new Exception("BOOTSTRAP_REQUIRED");binding=Json.Deserialize<Dictionary<string,object>>(line);
    if(S(binding,"type")!="bootstrap"||S(binding,"nonce").Length!=64||S(binding,"scopeToken").Length!=32||S(binding,"runId").Length>128||S(binding,"cellId")!=S(binding,"generation"))throw new Exception("BOOTSTRAP");
    int owner=checked((int)L(binding,"ownerPid"));if(owner!=ParentPid())throw new Exception("OWNER_PARENT");Guid guid;if(!Guid.TryParseExact(S(binding,"sessionId"),"D",out guid))throw new Exception("SESSION");
    string ownPath=Process.GetCurrentProcess().MainModule.FileName;if(HashFile(ownPath)!=S(binding,"binarySha256"))throw new Exception("BINARY_PIN");
    var ownedJob=OwnJob(guid);string ownerBirth=Birth(owner),ownBirth=Birth(Process.GetCurrentProcess().Id);
    Emit(Envelope(0,"hello","hello",Obj("pid",Process.GetCurrentProcess().Id,"ownerPid",owner,"ownerBirth",ownerBirth,"birth",ownBirth,"qpc",T(Stopwatch.GetTimestamp()),"frequency",T(Stopwatch.Frequency),"job",ownedJob)));
    while((line=ReadLine())!=null){var m=Json.Deserialize<Dictionary<string,object>>(line);Validate(m);long id=L(m,"id");if(id!=last+1||id>1024)throw new Exception("REQUEST_ORDER");last=id;string op=S(m,"op");var payload=(Dictionary<string,object>)m["payload"];object result;
     if(op=="clock"){result=Obj("qpc",T(Stopwatch.GetTimestamp()),"frequency",T(Stopwatch.Frequency));}
     else if(op=="start"){
      if(source!=null||!payload.ContainsKey("systemScopeApproved")||!Object.Equals(payload["systemScopeApproved"],true)||Birth(owner)!=ownerBirth)throw new Exception("START_AUTHORITY");
      fallbackCutoff=L(payload,"cutoffQpc");source=new EtwAcquisitionV2("sf-pgcpu1-"+guid.ToString("N"),guid,fallbackCutoff,true);source.RegisterRoot((uint)owner,ownerBirth);source.RegisterRoot((uint)Process.GetCurrentProcess().Id,ownBirth);source.Start();result=Obj("armedQpc",T(source.ArmedQpc),"sessionId",guid.ToString("D"));
     }else if(op=="intent"){
      if(source==null||sealedOnce)throw new Exception("NOT_STARTED");source.RegisterIntent(checked((uint)L(payload,"parentPid")),S(payload,"nativeImagePath"),S(payload,"key"));result=Obj("registered",true);
     }else if(op=="baseline"){
      if(source==null||sealedOnce)throw new Exception("NOT_STARTED");var b=source.CaptureBaseline(checked((uint)L(payload,"pid")));foreach(string p in b.Paths)Emit(Envelope(id,op,"baseline-path",Obj("path",p)));result=Obj("pid",b.Pid,"creationToken",b.CreationToken,"beforeQpc",T(b.BeforeQpc),"throughQpc",T(b.ThroughQpc),"pathCount",b.Paths.Length,"historyComplete",false);
     }else if(op=="seal"){
      if(source==null||sealedOnce)throw new Exception("SEAL_ONCE");sealedOnce=true;fallbackCutoff=L(payload,"cutoffQpc");NativeSeal seal=source.StopAndSeal(fallbackCutoff);using(var digest=SHA256.Create()){
       foreach(var r in seal.Records){byte[] frame=Emit(Envelope(id,op,"event",Obj("sequence",r.Sequence,"qpc",T(r.Qpc),"pid",r.Pid,"osThreadId",r.OsThreadId,"kind",r.Kind,"creationToken",r.CreationToken,"path",r.ImagePath,"intentKey",r.IntentKey)));digest.TransformBlock(frame,0,frame.Length,null,0);}
       digest.TransformFinalBlock(new byte[0],0,0);result=Obj("sessionId",seal.SessionId,"sourceComplete",seal.Complete,"sourceFaults",seal.Faults,"controllerStopped",seal.Stopped,"consumerEof",seal.ConsumerEof,"consumerClosed",seal.ConsumerClosed,"consumerStatus",seal.ConsumerStatus,"eventsLost",seal.EventsLost,"logBuffersLost",seal.LogBuffersLost,"realtimeBuffersLost",seal.RealtimeBuffersLost,"bufferEventsLost",seal.BufferEventsLost,"completedQpc",T(seal.CompletedQpc),"pendingStartup",seal.PendingStartup,"pendingStop",seal.PendingStop,"pendingConsumer",seal.PendingConsumer,"eventCount",seal.Records.Length,"rawTranscriptSha256",BitConverter.ToString(digest.Hash).Replace("-","").ToLowerInvariant());}
     }else throw new Exception("OPERATION");
     Emit(Envelope(id,op,"response",result));if(op=="seal"){source.JoinOwnedFailureTail();return 0;}
    }
    return source==null?0:2;
   }catch{return 2;}
   finally{if(source!=null){if(!sealedOnce){try{sealedOnce=true;source.StopAndSeal(fallbackCutoff);}catch{}}try{source.JoinOwnedFailureTail();}catch{}}// The process owns its unique Job handle. OS process teardown closes it; no explicit self-termination before stdout completion.
   }
  }
  [StructLayout(LayoutKind.Sequential)]struct BasicInfo{public IntPtr Reserved,Peb,Reserved2,Reserved3,Pid,Parent;}
  [StructLayout(LayoutKind.Sequential)]struct BasicLimits{public long ProcessTime,JobTime;public uint Flags;public UIntPtr MinWorking,MaxWorking;public uint ActiveProcessLimit;public UIntPtr Affinity;public uint Priority,Scheduling;}
  [StructLayout(LayoutKind.Sequential)]struct Counters{public ulong A,B,C,D,E,F;}
  [StructLayout(LayoutKind.Sequential)]struct ExtendedLimits{public BasicLimits Basic;public Counters Io;public UIntPtr ProcessMemory,JobMemory,PeakProcess,PeakJob;}
  [DllImport("ntdll.dll",ExactSpelling=true)]static extern int NtQueryInformationProcess(IntPtr process,int cls,out BasicInfo info,int size,out int length);
  [DllImport("kernel32.dll",ExactSpelling=true)]static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll",ExactSpelling=true)]static extern IntPtr GetStdHandle(int kind);
  [DllImport("kernel32.dll",ExactSpelling=true)]static extern uint GetFileType(IntPtr handle);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)]static extern IntPtr CreateJobObjectW(IntPtr security,string name);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]static extern bool SetInformationJobObject(IntPtr job,int cls,IntPtr info,uint size);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]static extern bool QueryInformationJobObject(IntPtr job,int cls,IntPtr info,uint size,out uint length);
 }
}
