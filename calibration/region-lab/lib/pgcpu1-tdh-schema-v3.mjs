/** Additive V3 pinned TDH catalog & frame decoder grounded in real Windows 10/11 Microsoft-Windows-Kernel-Process manifests.
 * PQ-3: Real ProcessStart (ID 1) carries no CommandLine; real ImageLoad/ImageUnload (ID 5/6) carry no CreateTime
 * (epochBinding: 'active-pid-interval' joined to active[pid]); ImageName NT device paths normalize via pinned volumeAliases;
 * known non-lifecycle keyword-0x50 events (ID 15, ID 27) are explicitly pinned in ignoredEvents while unlisted schemas fail closed. */
import {decodeAcquisitionDto as dec, acquisitionHash as sha, fields, demand, isHash, qpc, validateIdentity} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';

const observerCatalogs = new WeakMap();
const policyCatalogs = new WeakMap();
const decodedFrames = new WeakMap();

const guid = s => typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const tag = x => [x.provider, x.eventId, x.version, x.opcode].join(':');
const types = {
 pid: 'uint32',
 parentPid: 'uint32',
 creationFileTime: 'uint64',
 parentCreationFileTime: 'uint64',
 imagePath: 'unicode',
 commandLine: 'unicode'
};

function validateCatalogBody(c) {
 fields(c, ['format', 'buildSha256', 'pointerBytes', 'clockType', 'volumeAliases', 'ignoredEvents', 'entries']);
 demand(
  c.format === 'pgcpu1-tdh-catalog-v3'
   && isHash(c.buildSha256)
   && c.pointerBytes === 8
   && c.clockType === 'QPC'
   && Array.isArray(c.volumeAliases) && c.volumeAliases.length > 0 && c.volumeAliases.length <= 32
   && Array.isArray(c.ignoredEvents) && c.ignoredEvents.length <= 32
   && Array.isArray(c.entries) && c.entries.length > 0 && c.entries.length <= 64
   && new Set(c.entries.map(tag)).size === c.entries.length,
  'V3_TDH_CATALOG'
 );
 const seenPrefix = new Set();
 for (const a of c.volumeAliases) {
  fields(a, ['prefix', 'replacement']);
  demand(
   typeof a.prefix === 'string' && a.prefix.length >= 2 && a.prefix.length <= 256 && a.prefix.startsWith('\\') && !/[\0\r\n]/.test(a.prefix)
    && typeof a.replacement === 'string' && a.replacement.length >= 2 && a.replacement.length <= 256 && /^[A-Za-z]:/.test(a.replacement) && !/[\0\r\n]/.test(a.replacement)
    && !seenPrefix.has(a.prefix.toLowerCase()),
   'V3_TDH_VOLUME_ALIAS'
  );
  seenPrefix.add(a.prefix.toLowerCase());
 }
 const entryTags = new Set(c.entries.map(tag));
 const ignoredTags = new Set();
 for (const ig of c.ignoredEvents) {
  fields(ig, ['provider', 'eventId', 'version', 'opcode', 'reason']);
  demand(
   guid(ig.provider) && Number.isInteger(ig.eventId) && ig.eventId >= 0 && ig.eventId <= 65535
    && Number.isInteger(ig.version) && ig.version >= 0 && ig.version <= 255
    && Number.isInteger(ig.opcode) && ig.opcode >= 0 && ig.opcode <= 255
    && typeof ig.reason === 'string' && ig.reason.length > 0 && ig.reason.length <= 128,
   'V3_TDH_IGNORED_ENTRY'
  );
  const t = tag(ig);
  demand(!entryTags.has(t) && !ignoredTags.has(t), 'V3_TDH_IGNORED_OVERLAP');
  ignoredTags.add(t);
 }
 for (const e of c.entries) {
  fields(e, ['provider', 'eventId', 'version', 'opcode', 'kind', 'metadataSha256', 'metadataBytes', 'parentBinding', 'epochBinding', 'commandLinePresent', 'properties']);
  demand(
   guid(e.provider) && Number.isInteger(e.eventId) && e.eventId >= 0 && e.eventId <= 65535
    && Number.isInteger(e.version) && e.version >= 0 && e.version <= 255
    && Number.isInteger(e.opcode) && e.opcode >= 0 && e.opcode <= 255
    && ['start', 'exit', 'module', 'unload'].includes(e.kind)
    && isHash(e.metadataSha256) && Number.isInteger(e.metadataBytes) && e.metadataBytes > 0 && e.metadataBytes <= 65536
    && typeof e.commandLinePresent === 'boolean',
   'V3_TDH_ENTRY'
  );
  demand(
   Array.isArray(e.properties) && e.properties.length > 0 && e.properties.length <= 6
    && new Set(e.properties.map(x => x.field)).size === e.properties.length
    && new Set(e.properties.map(x => x.name)).size === e.properties.length,
   'V3_TDH_PROPERTIES'
  );
  for (const x of e.properties) {
   fields(x, ['field', 'name', 'type']);
   demand(Object.hasOwn(types, x.field) && x.type === types[x.field] && typeof x.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(x.name), 'V3_TDH_PROPERTY_TYPE');
  }
  demand(e.kind === 'start' ? ['event-birth', 'lifetime-interval'].includes(e.parentBinding) : e.parentBinding === 'not-applicable', 'V3_TDH_PARENT_BINDING');
  if (e.kind === 'start' || e.kind === 'exit') {
   demand(e.epochBinding === 'event-birth', 'V3_TDH_EPOCH_BINDING');
  } else {
   demand(['event-birth', 'active-pid-interval'].includes(e.epochBinding), 'V3_TDH_EPOCH_BINDING');
  }
  if (e.kind !== 'start') demand(e.commandLinePresent === false, 'V3_TDH_CMDLINE_KIND');
  const hasField = f => e.properties.some(x => x.field === f);
  if (e.kind === 'start') {
   demand(hasField('pid') && hasField('parentPid') && hasField('creationFileTime') && hasField('imagePath'), 'V3_TDH_START_FIELDS');
   if (e.parentBinding === 'event-birth') demand(hasField('parentCreationFileTime'), 'V3_TDH_PARENT_BIRTH_FIELD');
   demand(hasField('commandLine') === e.commandLinePresent, 'V3_TDH_CMDLINE_PIN');
  } else if (e.kind === 'exit') {
   demand(hasField('pid') && hasField('creationFileTime'), 'V3_TDH_EXIT_FIELDS');
  } else {
   demand(hasField('pid') && hasField('imagePath'), 'V3_TDH_MODULE_FIELDS');
   if (e.epochBinding === 'event-birth') demand(hasField('creationFileTime'), 'V3_TDH_MODULE_BIRTH_FIELD');
  }
 }
}

export function normalizeNtDevicePathV3(rawPath, volumeAliases) {
 demand(typeof rawPath === 'string' && rawPath.length > 0 && rawPath.length <= 4096 && !/[\0\r\n]/.test(rawPath), 'V3_TDH_RAW_PATH');
 demand(Array.isArray(volumeAliases) && volumeAliases.length > 0 && volumeAliases.length <= 32, 'V3_TDH_ALIASES');
 const lower = rawPath.toLowerCase();
 for (const a of volumeAliases) {
  const pl = a.prefix.toLowerCase();
  if (lower === pl || (lower.startsWith(pl) && rawPath[a.prefix.length] === '\\')) {
   return a.replacement + rawPath.slice(a.prefix.length);
  }
 }
 // Refuse unresolved NT device/root paths rather than guessing drive letters.
 demand(!lower.startsWith('\\device\\') && !lower.startsWith('\\systemroot\\') && !lower.startsWith('\\??\\'), 'V3_TDH_UNRESOLVED_NT_PATH');
 demand(/^[A-Za-z]:\\/.test(rawPath), 'V3_TDH_DOS_PATH');
 return rawPath;
}

export function compileObserverCatalogV2({catalogBytes, catalogSha256}) {
 demand(isHash(catalogSha256) && sha(catalogBytes) === catalogSha256, 'V3_TDH_CATALOG_PIN');
 const c = dec(catalogBytes, 131072);
 validateCatalogBody(c);
 const token = Object.freeze({format: 'pgcpu1-private-tdh-catalog-v3', catalogSha256, complete: false, nativePending: true, physicalQualified: false});
 observerCatalogs.set(token, {c, bytes: Buffer.from(catalogBytes)});
 return token;
}

export function inspectObserverCatalogV2(token) {
 const s = observerCatalogs.get(token);
 demand(s, 'PRIVATE_OBSERVER_CATALOG_V2');
 return {catalog: structuredClone(s.c), bytes: Buffer.from(s.bytes)};
}

export function compileTdhCatalogV3({policy, catalogBytes, catalogSha256}) {
 const p = inspectCoveragePolicyV2(policy);
 demand(isHash(catalogSha256) && sha(catalogBytes) === catalogSha256 && catalogSha256 === p.catalogSha256, 'V3_TDH_CATALOG_PIN');
 const c = dec(catalogBytes, 131072);
 validateCatalogBody(c);
 demand(c.buildSha256 === p.buildSha256, 'V3_TDH_BUILD_PIN');
 const token = Object.freeze({format: 'pgcpu1-private-tdh-catalog-v3', catalogSha256, complete: false, nativePending: true, physicalQualified: false});
 policyCatalogs.set(token, {policy, c});
 return token;
}

function unhexArray(chunks, maxBytes) {
 demand(Array.isArray(chunks) && chunks.length > 0 && chunks.length <= 64, 'V3_TDH_HEX_ARRAY');
 let total = 0;
 const bufs = [];
 for (const s of chunks) {
  demand(typeof s === 'string' && s.length > 0 && s.length <= 2048 && s.length % 2 === 0 && /^[a-f0-9]+$/.test(s), 'V3_TDH_HEX_CHUNK');
  const b = Buffer.from(s, 'hex');
  total += b.length;
  demand(total <= maxBytes, 'V3_TDH_HEX_CAP');
  bufs.push(b);
 }
 return Buffer.concat(bufs);
}

export function decodeTdhFrameV4({catalog, policy, frame, metadataCache}) {
 const s = policyCatalogs.get(catalog);
 demand(s && s.policy === policy, 'PRIVATE_TDH_CATALOG_V3');
 demand(metadataCache instanceof Map, 'V3_TDH_METADATA_CACHE');
 fields(frame, ['format', 'catalogSha256', 'sequence', 'header', 'joinedCreationFileTime', 'metadataSha256', 'metadataBytes', 'metadataHex', 'propertiesHex']);
 demand(frame.format === 'pgcpu1-tdh-unbound-frame-v4' && frame.catalogSha256 === catalog.catalogSha256 && Number.isSafeInteger(frame.sequence) && frame.sequence > 0, 'V3_TDH_FRAME_ENVELOPE');
 demand(typeof frame.joinedCreationFileTime === 'string' && /^[1-9][0-9]{0,19}$/.test(frame.joinedCreationFileTime), 'V3_TDH_JOINED_BIRTH');

 const header = frame.header;
 fields(header, ['provider', 'eventId', 'version', 'opcode', 'pointerBytes', 'clockType', 'qpc', 'uncertaintyQpc', 'osThreadId']);
 demand(
  guid(header.provider) && Number.isInteger(header.eventId) && header.eventId >= 0 && header.eventId <= 65535
   && Number.isInteger(header.version) && header.version >= 0 && header.version <= 255
   && Number.isInteger(header.opcode) && header.opcode >= 0 && header.opcode <= 255
   && header.pointerBytes === 8 && header.clockType === 'QPC'
   && Number.isSafeInteger(header.osThreadId) && header.osThreadId >= 0,
  'V3_TDH_HEADER'
 );
 const tick = qpc(header.qpc), u = qpc(header.uncertaintyQpc);
 demand(tick >= u, 'V3_TDH_QPC');

 const skey = tag(header);
 const e = s.c.entries.find(x => tag(x) === skey);
 demand(e, 'V3_TDH_UNKNOWN_SCHEMA');
 demand(frame.metadataSha256 === e.metadataSha256 && frame.metadataBytes === e.metadataBytes, 'V3_TDH_METADATA_REF');

 if (frame.metadataHex !== null) {
  const metaBuf = unhexArray(frame.metadataHex, 65536);
  demand(metaBuf.length === e.metadataBytes && sha(metaBuf) === e.metadataSha256, 'V3_TDH_METADATA_PIN');
  if (metadataCache.has(skey)) {
   demand(metadataCache.get(skey).equals(metaBuf), 'V3_TDH_METADATA_DRIFT');
  } else {
   metadataCache.set(skey, metaBuf);
  }
 } else {
  // Subsequent deduplicated frames MUST have had their exact raw TRACE_EVENT_INFO verified on first occurrence.
  demand(metadataCache.has(skey), 'V3_TDH_METADATA_UNCACHED');
  const cached = metadataCache.get(skey);
  demand(cached.length === e.metadataBytes && sha(cached) === e.metadataSha256, 'V3_TDH_METADATA_CACHE_PIN');
 }

 fields(frame.propertiesHex, e.properties.map(x => x.name));
 const values = {};
 let total = e.metadataBytes;
 for (const x of e.properties) {
  const b = unhexArray(frame.propertiesHex[x.name], 8194);
  total += b.length;
  demand(total <= 131072, 'V3_TDH_BYTES');
  if (x.type === 'uint32') {
   demand(b.length === 4, 'V3_TDH_U32');
   values[x.field] = b.readUInt32LE(0);
   demand(values[x.field] > 0, 'V3_TDH_PID');
  } else if (x.type === 'uint64') {
   demand(b.length === 8, 'V3_TDH_U64');
   const n = b.readBigUInt64LE(0);
   demand(n > 0n, 'V3_TDH_BIRTH');
   values[x.field] = n.toString();
  } else {
   demand(b.length >= 2 && b.length % 2 === 0 && b[b.length - 1] === 0 && b[b.length - 2] === 0, 'V3_TDH_UTF16');
   let value;
   try { value = new TextDecoder('utf-16le', {fatal: true, ignoreBOM: true}).decode(b.subarray(0, -2)); }
   catch { throw Error('PGCPU1_ACQUISITION_V3_TDH_UTF16_DECODE'); }
   demand(value.length <= 4096 && !/[\0\r\n]/.test(value), 'V3_TDH_STRING');
   values[x.field] = value;
  }
 }

 if (Object.hasOwn(values, 'creationFileTime')) {
  demand(values.creationFileTime === frame.joinedCreationFileTime, 'V3_TDH_JOINED_BIRTH_MISMATCH');
 } else {
  demand(e.epochBinding === 'active-pid-interval', 'V3_TDH_MISSING_BIRTH');
  values.creationFileTime = frame.joinedCreationFileTime;
 }

 let normalizedImagePath = null;
 if (Object.hasOwn(values, 'imagePath')) {
  normalizedImagePath = normalizeNtDevicePathV3(values.imagePath, s.c.volumeAliases);
 }

 const result = Object.freeze({
  kind: e.kind,
  parentBinding: e.parentBinding,
  epochBinding: e.epochBinding,
  commandLinePresent: e.commandLinePresent,
  ...values,
  ...(normalizedImagePath !== null ? {normalizedImagePath} : {}),
  sequence: frame.sequence,
  qpc: header.qpc,
  uncertaintyQpc: header.uncertaintyQpc,
  osThreadId: header.osThreadId,
  metadataSha256: e.metadataSha256,
  catalogSha256: catalog.catalogSha256,
  complete: false,
  nativePending: true,
  physicalQualified: false
 });
 decodedFrames.set(result, {policy, catalog});
 return result;
}

export function resolveParentEpochV3({parentPid, childQpc, uncertaintyQpc, lifetimes}) {
 demand(Number.isSafeInteger(parentPid) && parentPid > 0 && Array.isArray(lifetimes) && lifetimes.length <= 1024, 'V3_PARENT_INPUT');
 const t = qpc(childQpc), u = qpc(uncertaintyQpc);
 demand(t >= u, 'V3_PARENT_TIME');
 const matches = lifetimes.filter(x => {
  validateIdentity(x.identity);
  return x.identity.pid === parentPid && qpc(x.birthQpc) + qpc(x.birthUncertaintyQpc) <= t - u && qpc(x.exitQpc) - qpc(x.exitUncertaintyQpc) > t + u;
 });
 demand(matches.length === 1, 'V3_PARENT_UNAMBIGUOUS');
 return Object.freeze({...matches[0].identity});
}
