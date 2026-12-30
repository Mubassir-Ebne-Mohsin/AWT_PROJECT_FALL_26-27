// Source-only TDH callback adapter. No Main, session start, guessed property names or PID reopening.
using System;using System.Collections.Generic;using System.Runtime.InteropServices;using System.Security.Cryptography;
namespace StressForge.PgCpu1.AcquisitionV2 {
 internal sealed class TdhSnapshotV2 {internal byte[] Metadata;internal Dictionary<string,byte[]> Properties;}
 internal static class TdhPropertyReaderV2 {
  [StructLayout(LayoutKind.Sequential)]struct Descriptor{internal ulong Name;internal uint Index,Reserved;}
  static void Need(bool ok,string code){if(!ok)throw new InvalidOperationException("PGCPU1_TDH_V2_"+code);}
  internal static byte[] ReadMetadata(IntPtr callbackRecord,string expectedSha256,int expectedBytes){
   Need(callbackRecord!=IntPtr.Zero&&expectedBytes>0&&expectedBytes<=65536&&expectedSha256!=null&&System.Text.RegularExpressions.Regex.IsMatch(expectedSha256,"^[a-f0-9]{64}$"),"METADATA_INPUT");
   uint size=0;uint status=TdhGetEventInformation(callbackRecord,0,IntPtr.Zero,IntPtr.Zero,ref size);Need(status==122&&size==(uint)expectedBytes,"METADATA_SIZE");IntPtr buffer=Marshal.AllocHGlobal(expectedBytes);
   try{for(int i=0;i<expectedBytes;i++)Marshal.WriteByte(buffer,i,0);status=TdhGetEventInformation(callbackRecord,0,IntPtr.Zero,buffer,ref size);Need(status==0&&size==(uint)expectedBytes,"METADATA_READ");var bytes=new byte[expectedBytes];Marshal.Copy(buffer,bytes,0,expectedBytes);string sha;using(var h=SHA256.Create())sha=BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();Need(sha==expectedSha256,"METADATA_PIN");return bytes;}finally{Marshal.FreeHGlobal(buffer);}
  }
  internal static byte[] ReadScalar(IntPtr callbackRecord,string exactProperty,int maxBytes){
   Need(callbackRecord!=IntPtr.Zero&&exactProperty!=null&&System.Text.RegularExpressions.Regex.IsMatch(exactProperty,"^[A-Za-z][A-Za-z0-9_]{0,127}$")&&maxBytes>0&&maxBytes<=8194,"PROPERTY_INPUT");IntPtr name=Marshal.StringToHGlobalUni(exactProperty);
   try{var d=new Descriptor{Name=(ulong)name.ToInt64(),Index=UInt32.MaxValue,Reserved=0};uint size;uint status=TdhGetPropertySize(callbackRecord,0,IntPtr.Zero,1,ref d,out size);Need(status==0&&size>0&&size<=(uint)maxBytes,"PROPERTY_SIZE");var bytes=new byte[size];status=TdhGetProperty(callbackRecord,0,IntPtr.Zero,1,ref d,size,bytes);Need(status==0,"PROPERTY_READ");return bytes;}finally{Marshal.FreeHGlobal(name);}
  }
  // Called only from the future qualified observer callback while EVENT_RECORD remains valid.
  internal static TdhSnapshotV2 Capture(IntPtr callbackRecord,string metadataSha256,int metadataBytes,string[] exactProperties,int[] caps){
   Need(exactProperties!=null&&caps!=null&&exactProperties.Length==caps.Length&&caps.Length>0&&caps.Length<=6,"PROPERTY_COUNT");var metadata=ReadMetadata(callbackRecord,metadataSha256,metadataBytes);var result=new Dictionary<string,byte[]>();int total=metadataBytes;
   for(int i=0;i<caps.Length;i++){Need(!result.ContainsKey(exactProperties[i]),"DUPLICATE_PROPERTY");var bytes=ReadScalar(callbackRecord,exactProperties[i],caps[i]);total=checked(total+bytes.Length);Need(total<=131072,"BYTE_CAP");result.Add(exactProperties[i],bytes);}return new TdhSnapshotV2{Metadata=metadata,Properties=result};
  }
  [DllImport("tdh.dll",ExactSpelling=true)]static extern uint TdhGetEventInformation(IntPtr record,uint count,IntPtr context,IntPtr buffer,ref uint size);
  [DllImport("tdh.dll",ExactSpelling=true)]static extern uint TdhGetPropertySize(IntPtr record,uint count,IntPtr context,uint descriptors,ref Descriptor descriptor,out uint size);
  [DllImport("tdh.dll",ExactSpelling=true)]static extern uint TdhGetProperty(IntPtr record,uint count,IntPtr context,uint descriptors,ref Descriptor descriptor,uint size,[Out]byte[] bytes);
 }
}
