// Additive V5 EVENT_RECORD callback bridge grounded in real Windows 10/11 Microsoft-Windows-Kernel-Process TDH manifests.
// PQ-3: Real ProcessStart (ID 1) has no CommandLine; real ImageLoad/ImageUnload (ID 5/6) have no CreateTime and join
// active[pid] between ProcessStart and ProcessStop; ImageName NT device paths normalize via pinned volumeAliases;
// known non-lifecycle OS events under keyword 0x50 (e.g. ID 15, ID 27) are explicitly allowlisted and counted, while
// any unlisted schema still fails closed with PGCPU1_EMITTER_UNKNOWN_SCHEMA.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using StressForge.PgCpu1.AcquisitionV2;

namespace StressForge.PgCpu1.AcquisitionV5 {
 internal sealed class TdhEvidenceEmitterV5 {
  [StructLayout(LayoutKind.Sequential)] struct Descriptor { public ushort Id; public byte Version, Channel, Level, Opcode; public ushort Task; public ulong Keyword; }
  [StructLayout(LayoutKind.Sequential)] struct Header { public ushort Size, HeaderType, Flags, Property; public uint ThreadId, ProcessId; public long Timestamp; public Guid Provider; public Descriptor Descriptor; public uint KernelTime, UserTime; public Guid ActivityId; }
  struct AliasRule { public string Prefix, Replacement; }

  readonly object gate = new object();
  readonly string catalog;
  readonly Dictionary<string, object>[] entries;
  readonly HashSet<string> ignoredKeys = new HashSet<string>(StringComparer.Ordinal);
  readonly AliasRule[] aliases;
  readonly HashSet<string> emittedMetadataKeys = new HashSet<string>(StringComparer.Ordinal);
  readonly Dictionary<uint, string> active = new Dictionary<uint, string>();
  readonly HashSet<string> providers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  readonly List<byte[]> frames = new List<byte[]>();
  long bytes, sequence, ignoredEvents;
  bool stopped, invalid, armed, bound, brokerSeen;
  uint ownerPid, brokerPid, expectedPid;
  string brokerBirth, expectedBirth, nativeBrokerPath;
  string fault;

  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 131072, RecursionLimit = 32 };
  static void Need(bool v, string c) { if (!v) throw new InvalidOperationException("PGCPU1_EMITTER_" + c); }
  static string S(Dictionary<string, object> d, string k) { return (string)d[k]; }
  static int N(Dictionary<string, object> d, string k) { return Convert.ToInt32(d[k], CultureInfo.InvariantCulture); }
  static Dictionary<string, object> O(params object[] p) { var d = new Dictionary<string, object>(); for (int i = 0; i < p.Length; i += 2) d.Add((string)p[i], p[i + 1]); return d; }

  static string Quote(string s) {
   var b = new StringBuilder("\"");
   foreach (char c in s) {
    switch (c) {
     case '"': b.Append("\\\""); break;
     case '\\': b.Append("\\\\"); break;
     case '\b': b.Append("\\b"); break;
     case '\f': b.Append("\\f"); break;
     case '\n': b.Append("\\n"); break;
     case '\r': b.Append("\\r"); break;
     case '\t': b.Append("\\t"); break;
     default:
      if (c < 32 || Char.IsSurrogate(c)) b.Append("\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture));
      else b.Append(c);
      break;
    }
   }
   return b.Append('"').ToString();
  }

  static string Canon(object x) {
   if (x == null) return "null";
   var d = x as Dictionary<string, object>;
   if (d != null) {
    var keys = new List<string>(d.Keys); keys.Sort(StringComparer.Ordinal);
    var parts = new List<string>();
    foreach (var k in keys) parts.Add(Quote(k) + ":" + Canon(d[k]));
    return "{" + String.Join(",", parts.ToArray()) + "}";
   }
   if (x is string) return Quote((string)x);
   if (x is bool) return (bool)x ? "true" : "false";
   if (x is IEnumerable) {
    var parts = new List<string>();
    foreach (var v in (IEnumerable)x) parts.Add(Canon(v));
    return "[" + String.Join(",", parts.ToArray()) + "]";
   }
   return Convert.ToString(x, CultureInfo.InvariantCulture);
  }

  static string[] Hex(byte[] b) {
   var parts = new List<string>();
   for (int at = 0; at < b.Length; at += 1024) {
    int n = Math.Min(1024, b.Length - at);
    parts.Add(BitConverter.ToString(b, at, n).Replace("-", "").ToLowerInvariant());
   }
   return parts.ToArray();
  }

  static string SchemaKey(string provider, int id, int ver, int op) {
   return provider.ToLowerInvariant() + ":" + id.ToString(CultureInfo.InvariantCulture) + ":" + ver.ToString(CultureInfo.InvariantCulture) + ":" + op.ToString(CultureInfo.InvariantCulture);
  }

  string NormalizePath(string raw) {
   for (int i = 0; i < aliases.Length; i++) {
    string p = aliases[i].Prefix;
    if (raw.StartsWith(p, StringComparison.OrdinalIgnoreCase) && (raw.Length == p.Length || raw[p.Length] == '\\')) {
     return aliases[i].Replacement + raw.Substring(p.Length);
    }
   }
   return raw;
  }

  internal TdhEvidenceEmitterV5(string catalogSha256, Dictionary<string, object>[] reviewedEntries, Dictionary<string, object>[] volumeAliasList, Dictionary<string, object>[] ignoredEventList, bool rawQpcSession) {
   Need(IntPtr.Size == 8 && rawQpcSession && System.Text.RegularExpressions.Regex.IsMatch(catalogSha256 ?? "", "^[a-f0-9]{64}$") && reviewedEntries != null && reviewedEntries.Length > 0 && reviewedEntries.Length <= 64, "CONFIG");
   catalog = catalogSha256;
   entries = new Dictionary<string, object>[reviewedEntries.Length];
   for (int i = 0; i < entries.Length; i++) {
    entries[i] = (Dictionary<string, object>)Json.DeserializeObject(Json.Serialize(reviewedEntries[i]));
    providers.Add(S(entries[i], "provider"));
   }
   var aliasBuf = new List<AliasRule>();
   if (volumeAliasList != null) {
    Need(volumeAliasList.Length <= 32, "ALIAS_COUNT");
    for (int i = 0; i < volumeAliasList.Length; i++) {
     string p = S(volumeAliasList[i], "prefix"), r = S(volumeAliasList[i], "replacement");
     Need(!String.IsNullOrEmpty(p) && !String.IsNullOrEmpty(r) && p.Length <= 256 && r.Length <= 256, "ALIAS_RULE");
     aliasBuf.Add(new AliasRule { Prefix = p, Replacement = r });
    }
   }
   aliases = aliasBuf.ToArray();
   if (ignoredEventList != null) {
    Need(ignoredEventList.Length <= 32, "IGNORED_COUNT");
    for (int i = 0; i < ignoredEventList.Length; i++) {
     string k = SchemaKey(S(ignoredEventList[i], "provider"), N(ignoredEventList[i], "eventId"), N(ignoredEventList[i], "version"), N(ignoredEventList[i], "opcode"));
     ignoredKeys.Add(k);
    }
   }
  }

  internal void RegisterRoot(uint pid, string birth) {
   lock (gate) {
    Need(!stopped && !invalid && pid > 0 && !active.ContainsKey(pid) && active.Count < 1024 && UInt64.Parse(birth, CultureInfo.InvariantCulture) > 0, "ROOT");
    Need(ownerPid == 0, "SINGLE_OWNER");
    ownerPid = pid;
    active.Add(pid, birth);
   }
  }

  internal void ArmBroker(string exactNativePath) {
   lock (gate) {
    Need(!stopped && !invalid && !armed && ownerPid > 0 && !String.IsNullOrEmpty(exactNativePath) && exactNativePath.Length <= 2048 && exactNativePath.IndexOf('\0') < 0 && exactNativePath.IndexOf('\r') < 0 && exactNativePath.IndexOf('\n') < 0, "ARM_ONCE");
    nativeBrokerPath = exactNativePath;
    armed = true;
   }
  }

  internal void BindBroker(uint pid, string birth) {
   lock (gate) {
    Need(!stopped && !invalid && armed && !bound && pid > 0 && UInt64.Parse(birth, CultureInfo.InvariantCulture) > 0, "BIND_ONCE");
    bound = true; expectedPid = pid; expectedBirth = birth;
    if (brokerSeen) Need(brokerPid == pid && brokerBirth == birth, "HELD_BROKER");
   }
  }

  internal byte[][] CopyAfter(long after, int max) {
   lock (gate) {
    Need(after >= 0 && after <= frames.Count && max > 0 && max <= 256, "CURSOR");
    int count = Math.Min(max, frames.Count - (int)after);
    var result = new byte[count][];
    for (int i = 0; i < count; i++) result[i] = (byte[])frames[(int)after + i].Clone();
    return result;
   }
  }

  internal bool TryBirth(uint pid, out string birth) { lock (gate) { Need(!stopped && !invalid, "RUNTIME_SCOPE"); return active.TryGetValue(pid, out birth); } }
  internal long Count { get { lock (gate) { return sequence; } } }
  internal long IgnoredCount { get { lock (gate) { return ignoredEvents; } } }

  // Invoked only while the borrowed EVENT_RECORD pointer is valid. Never retain that pointer.
  internal void OnEvent(IntPtr pointer) {
   lock (gate) {
    try {
     Need(!stopped && !invalid && pointer != IntPtr.Zero, "CALLBACK");
     var h = (Header)Marshal.PtrToStructure(pointer, typeof(Header));
     string provider = h.Provider.ToString("D").ToLowerInvariant();
     if (!providers.Contains(provider)) return;
     Need(h.Size >= 80 && (h.Flags & 0x40) != 0 && (h.Flags & 0x20) == 0 && h.Timestamp >= 0, "HEADER");
     string skey = SchemaKey(provider, h.Descriptor.Id, h.Descriptor.Version, h.Descriptor.Opcode);
     if (ignoredKeys.Contains(skey)) { ignoredEvents++; return; }

     Dictionary<string, object> entry = null;
     foreach (var e in entries) {
      if (S(e, "provider").ToLowerInvariant() == provider && N(e, "eventId") == h.Descriptor.Id && N(e, "version") == h.Descriptor.Version && N(e, "opcode") == h.Descriptor.Opcode) {
       Need(entry == null, "AMBIGUOUS_SCHEMA");
       entry = e;
      }
     }
     Need(entry != null, "UNKNOWN_SCHEMA_" + h.Descriptor.Id + "_V" + h.Descriptor.Version + "_OP" + h.Descriptor.Opcode);

     var props = (IList)entry["properties"];
     var names = new string[props.Count];
     var caps = new int[props.Count];
     for (int i = 0; i < props.Count; i++) {
      var p = (Dictionary<string, object>)props[i];
      names[i] = S(p, "name");
      string t = S(p, "type");
      caps[i] = t == "uint32" ? 4 : t == "uint64" ? 8 : 8194;
     }

     string expectedMetaSha = S(entry, "metadataSha256");
     int expectedMetaBytes = N(entry, "metadataBytes");
     // Always verify full raw TRACE_EVENT_INFO metadata size & SHA-256 on every callback.
     var snapshot = TdhPropertyReaderV2.Capture(pointer, expectedMetaSha, expectedMetaBytes, names, caps);
     var fields = new Dictionary<string, byte[]>();
     for (int i = 0; i < props.Count; i++) fields.Add(S((Dictionary<string, object>)props[i], "field"), snapshot.Properties[names[i]]);

     Need(fields["pid"].Length == 4, "PID_WIDTH");
     uint pid = BitConverter.ToUInt32(fields["pid"], 0);
     string kind = S(entry, "kind");
     string known;
     string joinedBirth = null;

     if (kind == "start") {
      Need(fields["parentPid"].Length == 4 && fields["creationFileTime"].Length == 8, "START_WIDTH");
      uint parent = BitConverter.ToUInt32(fields["parentPid"], 0);
      if (parent == 0 || !active.TryGetValue(parent, out known)) return;
      string birth = BitConverter.ToUInt64(fields["creationFileTime"], 0).ToString(CultureInfo.InvariantCulture);
      Need(pid > 0 && birth != "0", "IDENTITY");
      if (fields.ContainsKey("parentCreationFileTime")) {
       Need(fields["parentCreationFileTime"].Length == 8 && BitConverter.ToUInt64(fields["parentCreationFileTime"], 0).ToString(CultureInfo.InvariantCulture) == known, "PARENT_BIRTH");
      }
      if (parent == ownerPid) {
       Need(armed && !brokerSeen, "UNARMED_OWNER_CHILD");
       var imageRaw = new UnicodeEncoding(false, false, true).GetString(fields["imagePath"]);
       Need(imageRaw.Length > 0 && imageRaw[imageRaw.Length - 1] == '\0', "BROKER_IMAGE_NUL");
       string normalized = NormalizePath(imageRaw.Substring(0, imageRaw.Length - 1));
       Need(String.Equals(normalized, nativeBrokerPath, StringComparison.OrdinalIgnoreCase), "BROKER_IMAGE");
       brokerSeen = true; brokerPid = pid; brokerBirth = birth;
       if (bound) Need(expectedPid == pid && expectedBirth == birth, "HELD_BROKER");
      }
      Need(!active.ContainsKey(pid) && active.Count < 1024, "PID_REUSE");
      active.Add(pid, birth);
      joinedBirth = birth;
     } else if (kind == "exit") {
      if (pid == 0 || !active.TryGetValue(pid, out known)) return;
      Need(fields["creationFileTime"].Length == 8, "EXIT_BIRTH_WIDTH");
      string birth = BitConverter.ToUInt64(fields["creationFileTime"], 0).ToString(CultureInfo.InvariantCulture);
      Need(birth != "0" && known == birth, "BIRTH");
      joinedBirth = birth;
     } else {
      // module / unload: real Windows Kernel-Process ID 5/6 carry no CreateTime; join to active[pid].
      if (pid == 0 || !active.TryGetValue(pid, out known)) return;
      if (fields.ContainsKey("creationFileTime")) {
       Need(fields["creationFileTime"].Length == 8 && BitConverter.ToUInt64(fields["creationFileTime"], 0).ToString(CultureInfo.InvariantCulture) == known, "BIRTH");
      }
      joinedBirth = known;
     }

     var raw = new Dictionary<string, object>();
     foreach (var p in snapshot.Properties) raw.Add(p.Key, Hex(p.Value));
     var header = O("provider", provider, "eventId", h.Descriptor.Id, "version", h.Descriptor.Version, "opcode", h.Descriptor.Opcode, "pointerBytes", 8, "clockType", "QPC", "qpc", h.Timestamp.ToString(CultureInfo.InvariantCulture), "uncertaintyQpc", "0", "osThreadId", h.ThreadId);

     // Emit full metadataHex on the first occurrence of each schema; emit verified metadataSha256+metadataBytes thereafter.
     bool sendFullMeta = emittedMetadataKeys.Add(skey);
     var frameObj = O(
      "format", "pgcpu1-tdh-unbound-frame-v4",
      "catalogSha256", catalog,
      "sequence", sequence + 1,
      "header", header,
      "joinedCreationFileTime", joinedBirth,
      "metadataSha256", expectedMetaSha,
      "metadataBytes", expectedMetaBytes,
      "metadataHex", sendFullMeta ? (object)Hex(snapshot.Metadata) : null,
      "propertiesHex", raw
     );

     byte[] frame = new UTF8Encoding(false, true).GetBytes(Canon(frameObj) + "\n");
     Need(frame.Length <= 16384 && sequence < 16384 && bytes + frame.Length <= 8388608, "BUDGET");
     frames.Add(frame);
     bytes += frame.Length;
     sequence++;
     if (kind == "exit") active.Remove(pid);
    } catch (Exception e) {
     invalid = true;
     if (fault == null) fault = e.Message;
    }
   }
  }

  internal byte[][] StopAndCopy() {
   lock (gate) {
    stopped = true;
    var copy = new byte[frames.Count][];
    for (int i = 0; i < copy.Length; i++) copy[i] = (byte[])frames[i].Clone();
    return copy;
   }
  }

  internal bool Invalid { get { lock (gate) { return invalid; } } }
  internal string Fault { get { lock (gate) { return fault; } } }
 }
}
