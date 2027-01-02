// Stage 4 immutable qualification pins linking R1.4 live-qualified factories
// to verified Stage 2A R1.3.5, Stage 2B Attempt #3, and Stage 3 evidence.
// Strict own-data-property validation rejects prototype-inherited and getter-backed proof objects.
export const STAGE4_QUALIFICATION_PINS = Object.freeze({
  stage2aR135VerificationSha256: '1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681',
  stage2bVerificationSha256: '2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6',
  stage2bPinResultSha256: '0c11bc684ca975fd77b4ab170ebb7cfa32846058e4a620c6b8a289097813d962',
  stage2bBrokerResultSha256: '1f623a32c5e1e7a060bc4823f46be8cfb37844c613e8b2d804e1b4ab4bcfa1f2',
  stage3VerificationSha256: '9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf',
  stage3SmokeResultSha256: '1dd22c67b789639bf8adf60b409b5bcb59c50c9932a1e68bdd37119ddbae983a',
  qualifiedV6BrokerExeSha256: '97336b22d7e5fd7942c72acd51b5e9640daf7c627e8f7781e55fce818b3bfa0c',
  qualifiedPinHelperExeSha256: 'c20fc0cbba33af73765d9ac60956215504cdf5463e617fd87e239f12a3b71065',
  qualifiedV6BrokerCsSha256: '001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88',
  qualifiedPinHelperCsSha256: 'a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a',
  qualifiedV6DllSha256: 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
  pinnedNodeSha256: '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f',
  pinnedPowerHelperSha256: '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  v2EngineBaselineHash: 'aee8700807db15dd172c10ec3eeccd02932ec5fad88c7c581b42f90b8fd8af29',
  requiredLiveOsStatus: 'VERIFIED_IN_DISPOSABLE_QUALIFICATION',
  requiredLiveProducerStatus: 'VERIFIED_IN_DISPOSABLE_SMOKE',
});

export function assertWindowsBackslashPath(p, label = 'PATH') {
  if (typeof p !== 'string' || !/^[A-Za-z]:\\/.test(p) || p.includes('/')) {
    throw new Error(`WINDOWS_BACKSLASH_PATH_REQUIRED:${label}:${String(p)}`);
  }
  return p;
}

function isPlainOwnObject(v) {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function snapshotPinnedFields(proof, fieldSpecs, errCode) {
  if (!isPlainOwnObject(proof)) {
    throw new Error(errCode);
  }
  const out = {};
  for (const [key, expected] of fieldSpecs) {
    const desc = Object.getOwnPropertyDescriptor(proof, key);
    if (!desc || 'get' in desc || 'set' in desc || typeof desc.value !== 'string' || desc.value !== expected) {
      throw new Error(errCode);
    }
    out[key] = desc.value;
  }
  return Object.freeze(out);
}

const BROKER_PROOF_FIELDS = Object.freeze([
  ['liveOsEnforcement', STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus],
  ['stage2aR135VerificationSha256', STAGE4_QUALIFICATION_PINS.stage2aR135VerificationSha256],
  ['stage2bVerificationSha256', STAGE4_QUALIFICATION_PINS.stage2bVerificationSha256],
  ['stage2bBrokerResultSha256', STAGE4_QUALIFICATION_PINS.stage2bBrokerResultSha256],
  ['qualifiedV6BrokerCsSha256', STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerCsSha256],
  ['qualifiedV6BrokerExeSha256', STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256],
  ['qualifiedV6DllSha256', STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256],
  ['pinnedNodeSha256', STAGE4_QUALIFICATION_PINS.pinnedNodeSha256],
  ['pinnedPowerHelperSha256', STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256],
]);

const PIN_PROOF_FIELDS = Object.freeze([
  ['liveOsEnforcement', STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus],
  ['stage2aR135VerificationSha256', STAGE4_QUALIFICATION_PINS.stage2aR135VerificationSha256],
  ['stage2bVerificationSha256', STAGE4_QUALIFICATION_PINS.stage2bVerificationSha256],
  ['stage2bPinResultSha256', STAGE4_QUALIFICATION_PINS.stage2bPinResultSha256],
  ['qualifiedPinHelperCsSha256', STAGE4_QUALIFICATION_PINS.qualifiedPinHelperCsSha256],
  ['qualifiedPinHelperExeSha256', STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256],
]);

const OBSERVER_EXTRA_FIELDS = Object.freeze([
  ['liveProducerCompatibility', STAGE4_QUALIFICATION_PINS.requiredLiveProducerStatus],
  ['stage3VerificationSha256', STAGE4_QUALIFICATION_PINS.stage3VerificationSha256],
  ['stage3SmokeResultSha256', STAGE4_QUALIFICATION_PINS.stage3SmokeResultSha256],
  ['v2EngineBaselineHash', STAGE4_QUALIFICATION_PINS.v2EngineBaselineHash],
]);

export function validateLiveBrokerQualificationProof(proof) {
  return snapshotPinnedFields(proof, BROKER_PROOF_FIELDS, 'LIVE_BROKER_QUALIFICATION_PROOF_INVALID');
}

export function validateLivePinQualificationProof(proof) {
  return snapshotPinnedFields(proof, PIN_PROOF_FIELDS, 'LIVE_PIN_QUALIFICATION_PROOF_INVALID');
}

export function validateLiveObserverQualificationProof(proof) {
  const brokerPart = validateLiveBrokerQualificationProof(proof);
  const obsPart = snapshotPinnedFields(proof, OBSERVER_EXTRA_FIELDS, 'LIVE_OBSERVER_QUALIFICATION_PROOF_INVALID');
  return Object.freeze({ ...brokerPart, ...obsPart });
}

export function buildCanonicalQualificationProofObject() {
  return Object.freeze({
    liveOsEnforcement: STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus,
    liveProducerCompatibility: STAGE4_QUALIFICATION_PINS.requiredLiveProducerStatus,
    stage2aR135VerificationSha256: STAGE4_QUALIFICATION_PINS.stage2aR135VerificationSha256,
    stage2bVerificationSha256: STAGE4_QUALIFICATION_PINS.stage2bVerificationSha256,
    stage2bPinResultSha256: STAGE4_QUALIFICATION_PINS.stage2bPinResultSha256,
    stage2bBrokerResultSha256: STAGE4_QUALIFICATION_PINS.stage2bBrokerResultSha256,
    stage3VerificationSha256: STAGE4_QUALIFICATION_PINS.stage3VerificationSha256,
    stage3SmokeResultSha256: STAGE4_QUALIFICATION_PINS.stage3SmokeResultSha256,
    qualifiedV6BrokerCsSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerCsSha256,
    qualifiedPinHelperCsSha256: STAGE4_QUALIFICATION_PINS.qualifiedPinHelperCsSha256,
    qualifiedV6BrokerExeSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256,
    qualifiedPinHelperExeSha256: STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
    qualifiedV6DllSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256,
    pinnedNodeSha256: STAGE4_QUALIFICATION_PINS.pinnedNodeSha256,
    pinnedPowerHelperSha256: STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256,
    v2EngineBaselineHash: STAGE4_QUALIFICATION_PINS.v2EngineBaselineHash,
  });
}
