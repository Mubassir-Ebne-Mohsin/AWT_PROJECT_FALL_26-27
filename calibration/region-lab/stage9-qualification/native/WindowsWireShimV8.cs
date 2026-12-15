// SOURCE CANDIDATE ONLY. C# 5 / .NET Framework 4.8 / x64.
// Compile only with WindowsJobKernelV8.cs and System.Web.Extensions.dll in a separately approved build.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Kernel=StressForge.Stage9.V7.WindowsJobKernel;

namespace StressForge.Stage9.WireV8 {
 // The executable is private stdio tooling, not a network service or an untrusted-code sandbox.
 public static class Program {
  static readonly Stopwatch Clock=Stopwatch.StartNew();
  static readonly object StateGate=new object(),OutputGate=new object();
  static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
  static string Serialize(object value){return new JavaScriptSerializer{MaxJsonLength=16384,RecursionLimit=12}.Serialize(value);}
  static readonly Dictionary<string,object> Policy=Obj("memoryBytes",268435456L,"activeProcessLimit",32L,"killOnClose",true,"breakawayAllowed",false,"jobHandleInheritable",false);
  static Kernel kernel;static Timer watchdog;static long inputSeq,outputSeq,lastRequest,pending,eventOffset,stderrOffset;
  static string state="AWAIT_HELLO",runId,nonce,profileHash,jobKey,jobId,nodePath,entryPath,nodeHash,entryHash;
  static IList<string> arguments;static IDictionary<string,string> environment;
  static volatile bool configured,armed,creating,assigned,resumed,acquired,sealedLaunch,channelsClosed,released,exiting;
  static int faults,probes;static double setupCutoff,runCutoff,absoluteCutoff=60000;
  static Dictionary<string,object> root;static Stream output;
  static double Now {get{return Clock.Elapsed.TotalMilliseconds;}}
  static Dictionary<string,object> Obj(params object[] items){var d=new Dictionary<string,object>(StringComparer.Ordinal);for(int i=0;i<items.Length;i+=2)d.Add((string)items[i],items[i+1]);return d;}
  static Dictionary<string,object> Map(object value){var d=value as Dictionary<string,object>;if(d==null)throw new InvalidDataException("OBJECT_REQUIRED");return d;}
  static void Exact(Dictionary<string,object> d,params string[] keys){if(d.Count!=keys.Length||keys.Any(k=>!d.ContainsKey(k)))throw new InvalidDataException("EXACT_FIELDS_REQUIRED");}
  static string Str(Dictionary<string,object> d,string key){object v;if(!d.TryGetValue(key,out v)||!(v is string))throw new InvalidDataException("STRING:"+key);return(string)v;}
  static double Num(Dictionary<string,object> d,string key){object v;if(!d.TryGetValue(key,out v)||!(v is double))throw new InvalidDataException("NUMBER:"+key);double n=(double)v;if(Double.IsInfinity(n)||Double.IsNaN(n))throw new InvalidDataException("FINITE:"+key);return n;}
  static long Int(Dictionary<string,object> d,string key){double n=Num(d,key);if(n!=Math.Truncate(n)||Math.Abs(n)>9007199254740991d)throw new InvalidDataException("INTEGER:"+key);return(long)n;}
  static void Require(bool condition,string why){if(!condition)throw new InvalidOperationException(why);}
  static bool SameRoot(object a,object b){if(a==null||b==null)return a==null&&b==null;var x=Map(a);var y=Map(b);return x.Count==2&&y.Count==2&&IdentityPid(x)==IdentityPid(y)&&Str(x,"creationFileTime")==Str(y,"creationFileTime");}
  static long IdentityPid(Dictionary<string,object> d){object v=d["pid"];Require(v is double||v is long,"ROOT_PID_TYPE");double n=Convert.ToDouble(v,CultureInfo.InvariantCulture);Require(n>0&&n<=9007199254740991d&&n==Math.Truncate(n),"ROOT_PID");return(long)n;}
  static string Hash(byte[] bytes){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
  static string FileHash(string file){using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(stream)).Replace("-","").ToLowerInvariant();}
  static bool Hex(string text){return Regex.IsMatch(text??"",@"\A[a-f0-9]{64}\z");}
  static void Ascii(string value,int max){Require(value!=null&&value.Length<=max&&value.All(c=>c>=32&&c<=126),"PROFILE_ASCII");}
  static string LocalPath(object value){var d=Map(value);Exact(d,"path");string p=Str(d,"path");Ascii(p,253);Require(Regex.IsMatch(p,@"\A[A-Za-z]:\\")&&!p.Substring(2).Contains(":")&&!p.Contains("..")&&!p.Substring(2).Contains(@"\\")&&p.IndexOfAny(new char[]{'<','>','"','|','?','*'})<0,"PROFILE_LOCAL_PATH");return Path.GetFullPath(p);}
  static string LengthHash(IEnumerable<string> strings){using(var memory=new MemoryStream()){foreach(string text in strings){byte[] b=Utf8.GetBytes(text);int n=b.Length;memory.WriteByte((byte)(n>>24));memory.WriteByte((byte)(n>>16));memory.WriteByte((byte)(n>>8));memory.WriteByte((byte)n);memory.Write(b,0,n);}return Hash(memory.ToArray());}}
  static void Send(string channel,string kind,Dictionary<string,object> fields){lock(OutputGate){if(exiting)return;var f=Obj("v",8,"ch",channel,"seq",outputSeq++,"nativeMs",Now,"kind",kind);foreach(var p in fields)f.Add(p.Key,p.Value);byte[] bytes=Utf8.GetBytes(Serialize(f)+"\n");Require(bytes.Length<=16385,"OUTPUT_FRAME_LIMIT");output.Write(bytes,0,bytes.Length);output.Flush();}}
  static void AbortJob(){sealedLaunch=true;Kernel owned=kernel;if(owned!=null)owned.ParentLost();}
  static void Fatal(int code,string reason){Interlocked.Increment(ref faults);try{AbortJob();}catch{}// No optimistic cleanup proof on fatal paths.
   try{Send("shim","fault",Obj("code",reason.Substring(0,Math.Min(64,reason.Length)),"raw",reason.Substring(0,Math.Min(256,reason.Length))));}catch{}exiting=true;Environment.Exit(code);
  }
  static byte[] ReadLine(Stream input){using(var m=new MemoryStream()){for(;;){int b=input.ReadByte();if(b<0){if(m.Length!=0)throw new InvalidDataException("PARTIAL_FRAME_AT_EOF");return null;}if(b==10)return m.ToArray();if(b==13)throw new InvalidDataException("FRAME_CR");if(m.Length>=16384)throw new InvalidDataException("FRAME_TOO_LARGE");m.WriteByte((byte)b);}}}
  static void Bind(Dictionary<string,object> b){
   Exact(b,"node","entry","arguments","environment","profile");nodePath=LocalPath(b["node"]);entryPath=LocalPath(b["entry"]);var p=Map(b["profile"]);
   string[] hashKeys={"argumentsSha256","entrySha256","environmentSha256","nodeExecutableSha256","protocolSha256"};Exact(p,hashKeys);foreach(string key in hashKeys)Require(Hex(Str(p,key)),"PROFILE_HASH");
   string canonical="{"+String.Join(",",hashKeys.Select(k=>"\""+k+"\":\""+Str(p,k)+"\""))+"}";Require(Hash(Utf8.GetBytes(canonical))==profileHash,"PROFILE_DIGEST");
   var list=b["arguments"] as List<object>;Require(list!=null&&list.Count<=16,"ARGUMENTS");arguments=new List<string>();foreach(object item in list){Require(item is string,"ARGUMENT_TYPE");Ascii((string)item,256);arguments.Add((string)item);}
   var argsHash=LengthHash(new[]{arguments.Count.ToString(CultureInfo.InvariantCulture)}.Concat(arguments));
   var e=Map(b["environment"]);Require(e.Count<=32,"ENVIRONMENT_LIMIT");environment=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);var flat=new List<string>{e.Count.ToString(CultureInfo.InvariantCulture)};
   foreach(string key in e.Keys.OrderBy(k=>k,StringComparer.Ordinal)){Require(Regex.IsMatch(key,@"\A[A-Za-z_][A-Za-z0-9_]{0,63}\z")&&!key.StartsWith("NODE_",StringComparison.OrdinalIgnoreCase)&&e[key] is string&&!environment.ContainsKey(key),"ENVIRONMENT_KEY");Ascii((string)e[key],512);environment.Add(key,(string)e[key]);flat.Add(key);flat.Add((string)e[key]);}
   string envHash=LengthHash(flat);Require(argsHash==Str(p,"argumentsSha256")&&envHash==Str(p,"environmentSha256"),"PROFILE_ARGUMENT_ENV_DIGEST");nodeHash=Str(p,"nodeExecutableSha256");entryHash=Str(p,"entrySha256");
   state="BOUND";Send("shim","bound",Obj("argumentsSha256",argsHash,"environmentSha256",envHash,"profileSha256",profileHash));
  }
  static void WorkloadBytes(byte[] bytes,bool error){string ch=error?"stderr":"event";lock(OutputGate){long offset=error?stderrOffset:eventOffset;Require(offset+bytes.Length<=(error?65536:1048576),"WORKLOAD_BYTE_LIMIT");for(int i=0;i<bytes.Length;i+=3072){int n=Math.Min(3072,bytes.Length-i);Send(ch,"data",Obj("offset",offset,"bytes",n,"b64",Convert.ToBase64String(bytes,i,n)));offset+=n;}if(error)stderrOffset=offset;else eventOffset=offset;}}
  static Dictionary<string,object> Snapshot(){Require(kernel!=null,"JOB_REQUIRED");var p=kernel.Snapshot();Require((bool)p["verified"]&&(bool)p["kernelMembership"],"KERNEL_SNAPSHOT_UNVERIFIED");p["pendingCommands"]=Math.Max(0,Interlocked.Read(ref pending)-1);p["pendingLaunches"]=Math.Max(Convert.ToInt64(p["pendingLaunches"]),creating?1:0);return p;}
  static void Empty(){var p=Snapshot();Require(Convert.ToInt64(p["activeProcesses"])==0&&(bool)p["rootExited"]&&Convert.ToInt64(p["pendingLaunches"])==0&&Convert.ToInt64(p["pendingCommands"])==0,"JOB_NOT_EMPTY");}
  static Dictionary<string,object> Dispatch(Dictionary<string,object> q){
   Exact(q,"v","kind","runId","nonce","jobKey","profileSha256","requestId","method","requestedMs","deadlineMs","jobId","root","payload");string method=Str(q,"method");double deadline=Num(q,"deadlineMs");bool recovery=method=="fence"||method=="terminate"||method=="snapshot";
   Require(Int(q,"v")==6&&Str(q,"kind")=="request"&&Str(q,"runId")==runId&&Str(q,"nonce")==nonce&&Str(q,"jobKey")==jobKey&&Str(q,"profileSha256")==profileHash,"WINDOWS_HOST_REQUEST");
   Require(Num(q,"requestedMs")<=Now&&deadline>Now&&(!armed||deadline<=absoluteCutoff),"WINDOWS_HOST_REQUEST_TIME");Require(!released&&(Object.Equals(q["jobId"],kernel==null?null:jobId)||(recovery&&q["jobId"]==null))&&(SameRoot(q["root"],root)||(recovery&&q["root"]==null)),"WINDOWS_HOST_CAPABILITY");
   var a=Map(q["payload"]);Dictionary<string,object> body;
   switch(method){
    case "createJob":Exact(a);Require(kernel==null&&!sealedLaunch&&pending==1,"CREATE_STATE");kernel=new Kernel(Clock);Require(!sealedLaunch,"LATE_JOB_FENCED");body=Obj("jobId",jobId);break;
    case "configure":Exact(a,"policy");Require(kernel!=null&&!configured&&!armed&&!sealedLaunch,"CONFIGURE_STATE");var policy=Map(a["policy"]);Exact(policy,Policy.Keys.ToArray());foreach(var pair in Policy){object v=policy[pair.Key];if(pair.Value is bool)Require(v is bool&&(bool)v==(bool)pair.Value,"POLICY");else Require(v is double&&(double)v==Convert.ToDouble(pair.Value),"POLICY");}kernel.Configure(268435456,32);configured=true;body=Obj("policy",policy);break;
    case "arm":Exact(a,"cutoffs");Require(configured&&!armed&&!sealedLaunch,"ARM_STATE");var c=Map(a["cutoffs"]);Exact(c,"start","setupCutoffMs","runCutoffMs","absoluteCutoffMs");double start=Num(c,"start"),setup=Num(c,"setupCutoffMs"),run=Num(c,"runCutoffMs"),absolute=Num(c,"absoluteCutoffMs");Require(start<=Now&&setup>Now&&setup-start<=5000&&run>=setup&&absolute>=run&&absolute-run<=5000&&absolute-start<=60000,"ARM_BUDGET");kernel.Arm(setup,run,absolute);setupCutoff=setup;runCutoff=run;absoluteCutoff=Math.Min(absoluteCutoff,absolute);armed=true;body=Obj("outsideWorkload",true,"immutableCutoffs",true,"cutoffs",c);break;
    case "createSuspended":Exact(a);Require(armed&&!sealedLaunch&&!creating&&root==null&&Now<setupCutoff,"CREATE_ROOT_STATE");creating=true;try{root=new Dictionary<string,object>(kernel.CreateSuspended(nodePath,nodeHash,entryPath,entryHash,arguments,environment));kernel.StartReaders(WorkloadBytes);Require(!sealedLaunch&&Now<setupCutoff,"LATE_ROOT_FENCED");body=Obj("root",root,"suspended",true);}finally{creating=false;}break;
    case "assign":Exact(a);Require(root!=null&&!sealedLaunch&&!assigned&&!resumed&&!creating,"ASSIGN_STATE");kernel.AssignMembership();assigned=true;body=Obj("root",root,"heldHandleVerified",true,"containedBeforeExecution",true);break;
    case "resume":Exact(a);Require(assigned&&!sealedLaunch&&!resumed&&!creating&&Now<setupCutoff,"RESUME_STATE");kernel.Resume();resumed=true;body=Obj("root",root,"resumed",true);break;
    case "markAcquired":Exact(a);Require(resumed&&!sealedLaunch&&!acquired&&Now<setupCutoff,"ACQUIRED_STATE");kernel.MarkAcquired();acquired=true;body=Obj("acquired",true);break;
    case "fence":sealedLaunch=true;Require(kernel!=null,"JOB_REQUIRED");kernel.Fence();Require(!creating,"LAUNCH_PENDING");body=Obj("launchSealed",true,"pendingLaunches",0);break;
    case "terminate":sealedLaunch=true;if(kernel!=null)kernel.Terminate();body=Obj("terminationRequested",kernel!=null);break;
    case "requestStop":Exact(a);Require(sealedLaunch&&root!=null,"STOP_STATE");kernel.WriteInput(Utf8.GetBytes(Serialize(Obj("v",1,"kind","stop","runId",runId,"nonce",nonce))+"\n"));body=Obj("sent",true);break;
    case "snapshot":Exact(a);body=Snapshot();break;
    case "closeChannels":Exact(a);Require(sealedLaunch&&!creating,"CLOSE_STATE");Empty();kernel.CloseChannels();channelsClosed=true;body=Obj("channelsClosed",true,"pendingFrames",0,"readersJoined",true,"pendingWrites",0);break;
    case "release":Exact(a);Require(sealedLaunch&&channelsClosed&&!creating&&pending==1&&faults==0,"RELEASE_STATE");Empty();kernel.Release(deadline);released=true;body=Obj("released",true,"scopeClosed",true,"brokerResourcesClosed",true);break;
    default:throw new InvalidDataException("UNKNOWN_OPERATION");
   }
   Require(Now<=deadline,"REPLY_CUTOFF");return Obj("v",6,"kind","reply","runId",runId,"nonce",nonce,"jobKey",jobKey,"profileSha256",profileHash,"requestId",Int(q,"requestId"),"method",method,"observedMs",Now,"clockDomain","NATIVE_STOPWATCH_ELAPSED_MS","ok",true,"body",body);
  }
  static void Command(Dictionary<string,object> q){try{Dictionary<string,object> reply;lock(StateGate){reply=Dispatch(q);}Send("control","reply",Obj("reply",reply));if(released){Send("shim","bye",Obj("faults",0));exiting=true;Environment.Exit(0);}}
   catch(Exception error){Interlocked.Increment(ref faults);try{AbortJob();}catch{}var native=error as Win32Exception;try{Send("control","reply",Obj("requestId",q.ContainsKey("requestId")?q["requestId"]:null,"method",q.ContainsKey("method")?q["method"]:null,"reply",null,"error",Obj("code",error.GetType().Name,"raw",error.Message.Substring(0,Math.Min(256,error.Message.Length)),"win32Error",native==null?(object)null:native.NativeErrorCode)));}catch{Fatal(5,"ERROR_REPLY_FAILED");}}
   finally{Interlocked.Decrement(ref pending);}}
  static void Frame(Dictionary<string,object> f){Require(Int(f,"v")==8&&Int(f,"seq")==inputSeq++,"WIRE_SEQUENCE");string channel=Str(f,"ch"),kind=Str(f,"kind");
   if(channel=="control"){if(kind=="emergency"){Exact(f,"v","ch","seq","kind");Fatal(4,"EMERGENCY");return;}Exact(f,"v","ch","seq","kind","request");Require(kind=="request"&&state=="BOUND"&&!released,"CONTROL_STATE");var q=Map(f["request"]);long id=Int(q,"requestId");Require(id>lastRequest&&id<=10000,"REQUEST_ORDER");lastRequest=id;if(Interlocked.Increment(ref pending)>16)Fatal(2,"COMMAND_ADMISSION");ThreadPool.QueueUserWorkItem(delegate(object ignored){Command(q);});return;}
   Require(channel=="shim","WIRE_CHANNEL");
   if(kind=="hello"){Exact(f,"v","ch","seq","kind","runId","nonce","profileSha256");Require(state=="AWAIT_HELLO","HELLO_STATE");runId=Str(f,"runId");nonce=Str(f,"nonce");profileHash=Str(f,"profileSha256");Require(Regex.IsMatch(runId,@"\A[a-z][a-z0-9-]{0,95}\z")&&Regex.IsMatch(nonce,@"\A[a-f0-9]{32}\z")&&Hex(profileHash),"HELLO_BINDING");jobKey=runId+":"+nonce;jobId=Hash(Utf8.GetBytes(jobKey+"|"+profileHash));state="AWAIT_BIND";Send("shim","hello",Obj("runId",runId,"nonce",nonce,"profileSha256",profileHash));return;}
   if(kind=="bind"){Exact(f,"v","ch","seq","kind","bind");Require(state=="AWAIT_BIND","BIND_STATE");Bind(Map(f["bind"]));return;}
   if(kind=="clock"){Exact(f,"v","ch","seq","kind","probeId");Require(state=="BOUND"&&++probes<=8&&Int(f,"probeId")>0,"CLOCK_STATE");Send("shim","clock",Obj("probeId",Int(f,"probeId")));return;}throw new InvalidDataException("SHIM_KIND");
  }
  public static int Main(string[] args){if(args.Length!=1||args[0]!="--qualification-wire-v8")return 64;
   output=Console.OpenStandardOutput();watchdog=new Timer(delegate(object unused){if(Now>=Interlocked.CompareExchange(ref absoluteCutoff,0,0)||(state!="BOUND"&&Now>=2000)){try{AbortJob();}catch{}Environment.Exit(6);}},null,0,10);
   try{long creation,exit,k,u;Require(GetProcessTimes(Process.GetCurrentProcess().Handle,out creation,out exit,out k,out u),"SHIM_IDENTITY");Send("shim","ready",Obj("pid",Process.GetCurrentProcess().Id,"creationFileTime",creation.ToString(CultureInfo.InvariantCulture),"protocolVersion",8,"imageSha256",FileHash(Process.GetCurrentProcess().MainModule.FileName),"clockDomain","NATIVE_STOPWATCH_ELAPSED_MS"));using(var input=Console.OpenStandardInput()){for(;;){byte[] bytes=ReadLine(input);if(bytes==null){Fatal(3,"PARENT_LOST");return 3;}Require(bytes.Length>0&&!(bytes.Length>=3&&bytes[0]==239&&bytes[1]==187&&bytes[2]==191),"EMPTY_OR_BOM");Frame(Map(new StrictJson(Utf8.GetString(bytes)).Parse()));}}}
   catch(Exception error){Fatal(2,error.GetType().Name+":"+error.Message);return 2;}
  }
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetProcessTimes(IntPtr process,out long creation,out long exit,out long kernelTime,out long userTime);
 }
 // Deliberately independent of JavaScriptSerializer's permissive input handling.
 internal sealed class StrictJson {
  readonly string text;int i;public StrictJson(string source){text=source;}
  void Space(){while(i<text.Length&&(text[i]==' '||text[i]=='\t'))i++;}
  char At(){return i<text.Length?text[i]:'\0';}
  void Need(bool ok){if(!ok)throw new InvalidDataException("STRICT_JSON");}
  string String(){Need(At()=='"');i++;var b=new StringBuilder();bool closed=false;while(i<text.Length){char c=text[i++];if(c=='"'){closed=true;break;}Need(c>=32);if(c=='\\'){Need(i<text.Length);c=text[i++];switch(c){case '"':case '\\':case '/':break;case 'b':c='\b';break;case 'f':c='\f';break;case 'n':c='\n';break;case 'r':c='\r';break;case 't':c='\t';break;case 'u':Need(i+4<=text.Length&&Regex.IsMatch(text.Substring(i,4),@"\A[0-9a-fA-F]{4}\z"));c=(char)Int32.Parse(text.Substring(i,4),NumberStyles.HexNumber);i+=4;break;default:Need(false);break;}}b.Append(c);}Need(closed);string s=b.ToString();for(int j=0;j<s.Length;j++){if(Char.IsHighSurrogate(s[j])){Need(j+1<s.Length&&Char.IsLowSurrogate(s[++j]));}else Need(!Char.IsLowSurrogate(s[j]));}return s;}
  object Value(int depth){Need(depth<=6);Space();char c=At();if(c=='{'){i++;var d=new Dictionary<string,object>(StringComparer.Ordinal);Space();if(At()=='}'){i++;return d;}for(;;){Space();string key=String();Need(key!="__proto__"&&!d.ContainsKey(key)&&d.Count<64);Space();Need(At()==':');i++;d.Add(key,Value(depth+1));Space();c=At();i++;if(c=='}')return d;Need(c==',');}}
   if(c=='['){i++;var a=new List<object>();Space();if(At()==']'){i++;return a;}for(;;){Need(a.Count<64);a.Add(Value(depth+1));Space();c=At();i++;if(c==']')return a;Need(c==',');}}
   if(c=='"')return String();foreach(var word in new[]{"true","false","null"})if(text.Substring(i).StartsWith(word,StringComparison.Ordinal)){i+=word.Length;return word=="null"?null:(object)(word=="true");}
   var m=Regex.Match(text.Substring(i),@"\A-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?");Need(m.Success);i+=m.Length;double n;Need(Double.TryParse(m.Value,NumberStyles.Float,CultureInfo.InvariantCulture,out n)&&!Double.IsNaN(n)&&!Double.IsInfinity(n));if(Regex.IsMatch(m.Value,@"\A-?\d+\z"))Need(Math.Abs(n)<=9007199254740991d);return n;
  }
  public object Parse(){object v=Value(0);Space();Need(i==text.Length);return v;}
 }
}
