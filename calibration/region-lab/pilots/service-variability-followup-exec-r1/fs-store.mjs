import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonical, check, freeze, hash } from '../service-variability-followup-r1/contract.mjs';

const HEX64 = /^[a-f0-9]{64}$/;

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function recordFileKey(recordId) {
  check(typeof recordId === 'string' && recordId.length > 0, 'RECORD_ID_INVALID');
  return hash(recordId).slice(0, 24) + '.json';
}

function assertSafeAbsoluteDir(dirPath) {
  check(typeof dirPath === 'string' && dirPath.length > 0, 'STUDY_DIR_INVALID');
  check(path.isAbsolute(dirPath), 'STUDY_DIR_MUST_BE_ABSOLUTE');
  const rawParts = dirPath.split(/[\\/]+/);
  check(!rawParts.includes('..'), 'STUDY_DIR_TRAVERSAL_FORBIDDEN');
  return path.normalize(dirPath);
}

function assertNotSymlink(targetPath, fsOps = fs) {
  const st = fsOps.lstatSync(targetPath);
  check(!st.isSymbolicLink(), 'REPARSE_OR_SYMLINK_FORBIDDEN:' + targetPath);
  return st;
}

function assertCanonicalEqual(actual, expected, label) {
  const match = process.platform === 'win32'
    ? actual.toLowerCase() === expected.toLowerCase()
    : actual === expected;
  check(match, 'REPARSE_OR_SYMLINK_FORBIDDEN:' + label);
}

/**
 * Validates every existing ancestor segment from filesystem root down to absPath
 * before creating directories or writing files, rejecting symlinks and NTFS junctions.
 */
export function assertAncestorChainSafe(absPath, fsOps = fs) {
  const normalized = path.normalize(absPath);
  const parsed = path.parse(normalized);
  const root = parsed.root;
  const rel = normalized.slice(root.length);
  const segments = rel.split(path.sep).filter(Boolean);

  let cur = root;
  const chain = [root];
  for (const seg of segments) {
    cur = path.join(cur, seg);
    chain.push(cur);
  }

  for (const entry of chain) {
    if (!fsOps.existsSync(entry)) break;
    const st = assertNotSymlink(entry, fsOps);
    check(st.isDirectory(), 'ANCESTOR_NOT_DIRECTORY:' + entry);
    const parent = path.dirname(entry);
    if (parent !== entry) {
      const base = path.basename(entry);
      if (!base.includes('~')) {
        const parentReal = fsOps.realpathSync.native(parent);
        const curReal = fsOps.realpathSync.native(entry);
        const expectedReal = path.join(parentReal, base);
        assertCanonicalEqual(curReal, expectedReal, entry);
      }
    }
  }
  return true;
}

function writeFileAtomicSync(destPath, contentBuf, tmpDir) {
  const tmpName = `${path.basename(destPath)}.${process.pid}.${process.hrtime.bigint()}.tmp`;
  const tmpPath = path.join(tmpDir, tmpName);
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    let offset = 0;
    while (offset < contentBuf.length) {
      offset += fs.writeSync(fd, contentBuf, offset, contentBuf.length - offset);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }
}

/**
 * Concrete filesystem persistence adapter for the Region Lab follow-up offline study.
 * Enforces symlink/reparse rejection, immutable records & checkpoints, atomic fsync+rename
 * writes, exact on-disk cumulative byte accounting (64 MiB cap), and exclusive lockfile.
 */
export function createFsStudyStore({
  studyDir,
  maxNewStudyBytes = 67108864,
  maxFullRecordBytes = 3145728,
  allowCreate = true,
  fsOps = fs,
}) {
  const rootDir = assertSafeAbsoluteDir(studyDir);
  check(Number.isInteger(maxNewStudyBytes) && maxNewStudyBytes > 0, 'MAX_STUDY_BYTES_INVALID');
  check(Number.isInteger(maxFullRecordBytes) && maxFullRecordBytes > 0, 'MAX_RECORD_BYTES_INVALID');

  const recordsDir = path.join(rootDir, 'records');
  const provisionalDir = path.join(rootDir, 'provisional');
  const checkpointsDir = path.join(rootDir, 'checkpoints');
  const processEvidenceDir = path.join(rootDir, 'process-evidence');
  const rejectedEvidenceDir = path.join(processEvidenceDir, 'rejected');
  const metaDir = path.join(rootDir, 'meta');
  const attemptsDir = path.join(rootDir, 'attempts');
  const tmpDir = path.join(rootDir, '.tmp');
  const indexPath = path.join(rootDir, 'index.json');
  const lockPath = path.join(rootDir, '.lock');

  // Validate the entire existing ancestor chain BEFORE creating any directory.
  assertAncestorChainSafe(rootDir, fsOps);

  if (fsOps.existsSync(rootDir)) {
    const st = assertNotSymlink(rootDir, fsOps);
    check(st.isDirectory(), 'STUDY_DIR_NOT_DIRECTORY');
  } else {
    check(allowCreate === true, 'STUDY_DIR_MISSING');
    fsOps.mkdirSync(rootDir, { recursive: true });
    assertAncestorChainSafe(rootDir, fsOps);
  }

  for (const sub of [recordsDir, provisionalDir, checkpointsDir, processEvidenceDir, rejectedEvidenceDir, metaDir, attemptsDir, tmpDir]) {
    if (fsOps.existsSync(sub)) {
      const st = assertNotSymlink(sub, fsOps);
      check(st.isDirectory(), 'STUDY_SUBDIR_NOT_DIRECTORY:' + sub);
    } else if (allowCreate) {
      assertAncestorChainSafe(path.dirname(sub), fsOps);
      fsOps.mkdirSync(sub, { recursive: true });
      assertNotSymlink(sub, fsOps);
    }
  }

  let lockHeld = false;

  function sumDirBytes(dir) {
    let total = 0;
    const entries = fs.readdirSync(dir);
    for (const name of entries) {
      const full = path.join(dir, name);
      if (dir === rootDir && name === '.lock') {
        assertNotSymlink(full);
        continue;
      }
      const st = assertNotSymlink(full);
      if (st.isDirectory()) {
        total += sumDirBytes(full);
      } else if (st.isFile()) {
        total += st.size;
      } else {
        throw new Error('UNEXPECTED_FS_ENTRY:' + full);
      }
    }
    return total;
  }

  function getTotalBytes() {
    assertAncestorChainSafe(rootDir);
    const total = sumDirBytes(rootDir);
    check(Number.isInteger(total) && total >= 0, 'STORE_BYTES_INVALID');
    return total;
  }

  function readIndexObject() {
    if (!fs.existsSync(indexPath)) return { format: 'RL_SV_FOLLOWUP_FS_INDEX_R1', records: {} };
    assertNotSymlink(indexPath);
    const obj = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    check(obj && obj.format === 'RL_SV_FOLLOWUP_FS_INDEX_R1' && obj.records && typeof obj.records === 'object', 'INDEX_CORRUPT');
    return obj;
  }

  function getPersistedArtifact(recordId) {
    if (typeof recordId !== 'string' || recordId.length === 0) return null;
    const key = recordFileKey(recordId);
    const recPath = path.join(recordsDir, key);
    if (!fs.existsSync(recPath)) return null;
    const st = assertNotSymlink(recPath);
    if (!st.isFile()) return null;

    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.roleKey !== recordId) return null;
    const { recordHash, ...body } = parsed;
    if (!HEX64.test(recordHash) || hash(body) !== recordHash) return null;

    const metaPath = path.join(metaDir, key);
    let metadataBytes = 0;
    if (fs.existsSync(metaPath)) {
      const mst = assertNotSymlink(metaPath);
      if (!mst.isFile()) return null;
      metadataBytes = mst.size;
    }
    return freeze({
      recordId,
      recordHash,
      byteLength: st.size,
      metadataBytes,
    });
  }

  function writeRecordAtomic(recordId, record, metadata = null) {
    check(typeof recordId === 'string' && recordId.length > 0, 'RECORD_ID_INVALID');
    check(record && typeof record === 'object', 'RECORD_REQUIRED');
    check(record.roleKey === recordId, 'RECORD_ROLE_KEY_MISMATCH');
    const { recordHash, ...body } = record;
    check(HEX64.test(recordHash) && hash(body) === recordHash, 'RECORD_HASH_MISMATCH');

    const key = recordFileKey(recordId);
    const recPath = path.join(recordsDir, key);
    const metaPath = path.join(metaDir, key);
    check(!fs.existsSync(recPath), 'RECORD_ALREADY_PERSISTED:' + recordId);
    check(!fs.existsSync(metaPath), 'META_ALREADY_PERSISTED:' + recordId);

    const recordBuf = Buffer.from(JSON.stringify(canonical(record)), 'utf8');
    check(recordBuf.length > 0 && recordBuf.length <= maxFullRecordBytes, 'RECORD_BYTES_EXCEEDED');

    const metaBuf = metadata != null ? Buffer.from(JSON.stringify(canonical(metadata)), 'utf8') : null;
    const metaBytes = metaBuf ? metaBuf.length : 0;

    const currentIndexBytes = fs.existsSync(indexPath) ? assertNotSymlink(indexPath).size : 0;
    const index = readIndexObject();
    index.records[recordId] = {
      key,
      recordHash,
      byteLength: recordBuf.length,
      metadataBytes: metaBytes,
    };
    const nextIndexBuf = Buffer.from(JSON.stringify(canonical(index)), 'utf8');
    const indexDelta = Math.max(0, nextIndexBuf.length - currentIndexBytes);

    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + recordBuf.length + metaBytes + indexDelta <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(recPath, recordBuf, tmpDir);
    if (metaBuf) {
      writeFileAtomicSync(metaPath, metaBuf, tmpDir);
    }
    writeFileAtomicSync(indexPath, nextIndexBuf, tmpDir);

    // Re-read and verify on-disk integrity immediately after rename.
    const verified = getPersistedArtifact(recordId);
    check(verified != null, 'POST_WRITE_VERIFICATION_FAILED');
    check(
      verified.recordHash === recordHash &&
      verified.byteLength === recordBuf.length &&
      verified.metadataBytes === metaBytes,
      'POST_WRITE_SIZE_OR_HASH_MISMATCH'
    );

    return freeze({
      ...verified,
      filePath: recPath,
      metaPath: metaBuf ? metaPath : null,
      indexDeltaBytes: indexDelta,
    });
  }

  function writeProvisionalCheckpointAtomic(slotIndex, checkpoint) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    check(checkpoint && typeof checkpoint === 'object', 'CHECKPOINT_REQUIRED');
    check(checkpoint.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', 'PROVISIONAL_FORMAT_INVALID');
    check(checkpoint.eligibleForContinuation === false, 'PROVISIONAL_MUST_NOT_BE_ELIGIBLE');
    const { checkpointHash, ...body } = checkpoint;
    check(HEX64.test(checkpointHash) && hash(body) === checkpointHash, 'CHECKPOINT_HASH_MISMATCH');
    check(checkpoint.slotIndex === slotIndex, 'CHECKPOINT_SLOT_MISMATCH');

    const cpPath = path.join(provisionalDir, `slot-${slotIndex}.checkpoint.json`);
    check(!fs.existsSync(cpPath), 'PROVISIONAL_CHECKPOINT_ALREADY_EXISTS:' + slotIndex);

    const buf = Buffer.from(JSON.stringify(canonical(checkpoint)), 'utf8');
    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(cpPath, buf, tmpDir);
    const reread = readProvisionalCheckpoint(slotIndex);
    check(reread && reread.checkpointHash === checkpointHash, 'PROVISIONAL_POST_WRITE_FAILED');
    return freeze({ slotIndex, checkpointHash, byteLength: buf.length, filePath: cpPath });
  }

  function readProvisionalCheckpoint(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const cpPath = path.join(provisionalDir, `slot-${slotIndex}.checkpoint.json`);
    if (!fs.existsSync(cpPath)) return null;
    assertNotSymlink(cpPath);
    const parsed = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
    check(parsed.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', 'PROVISIONAL_FORMAT_INVALID');
    check(parsed.eligibleForContinuation === false, 'PROVISIONAL_MUST_NOT_BE_ELIGIBLE');
    const { checkpointHash, ...body } = parsed;
    check(HEX64.test(checkpointHash) && hash(body) === checkpointHash, 'CHECKPOINT_HASH_MISMATCH');
    return freeze(parsed);
  }

  function readProvisionalCheckpointFile(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const cpPath = path.join(provisionalDir, `slot-${slotIndex}.checkpoint.json`);
    if (!fs.existsSync(cpPath)) return null;
    assertNotSymlink(cpPath);
    const buf = fs.readFileSync(cpPath);
    const parsed = JSON.parse(buf.toString('utf8'));
    check(parsed.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', 'PROVISIONAL_FORMAT_INVALID');
    check(parsed.eligibleForContinuation === false, 'PROVISIONAL_MUST_NOT_BE_ELIGIBLE');
    const { checkpointHash, ...body } = parsed;
    check(HEX64.test(checkpointHash) && hash(body) === checkpointHash, 'CHECKPOINT_HASH_MISMATCH');
    return freeze({
      provisionalCheckpoint: parsed,
      filePath: cpPath,
      byteLength: buf.length,
      fileSha256: sha256Buffer(buf),
    });
  }

  function writeSummaryAtomic(slotIndex, summary) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SUMMARY_SLOT_INVALID');
    const sPath = path.join(rootDir, `slot-${slotIndex}-summary.json`);
    check(!fs.existsSync(sPath), 'SUMMARY_ALREADY_EXISTS:' + slotIndex);
    const buf = Buffer.from(JSON.stringify(canonical(summary), null, 2) + '\n', 'utf8');
    const summarySha256 = sha256Buffer(buf);
    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');
    writeFileAtomicSync(sPath, buf, tmpDir);
    const reread = readSummary(slotIndex);
    check(reread && reread.summarySha256 === summarySha256, 'SUMMARY_POST_WRITE_FAILED');
    return freeze({ filePath: sPath, byteLength: buf.length, summarySha256 });
  }

  function readSummary(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SUMMARY_SLOT_INVALID');
    const sPath = path.join(rootDir, `slot-${slotIndex}-summary.json`);
    if (!fs.existsSync(sPath)) return null;
    assertNotSymlink(sPath);
    const buf = fs.readFileSync(sPath);
    const summary = JSON.parse(buf.toString('utf8'));
    const digest = sha256Buffer(buf);
    return freeze({ summary, summarySha256: digest, fileSha256: digest, filePath: sPath, byteLength: buf.length });
  }

  function writeCommitRequestAtomic(slotIndex, commitRequest) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    check(commitRequest && typeof commitRequest === 'object', 'COMMIT_REQUEST_REQUIRED');
    check(commitRequest.format === 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1', 'COMMIT_REQUEST_FORMAT_INVALID');
    check(commitRequest.finalizationStatus === 'WORKER_COMPLETE_UNVERIFIED', 'COMMIT_REQUEST_STATUS_INVALID');
    check(commitRequest.eligibleForContinuation === false, 'COMMIT_REQUEST_MUST_NOT_BE_ELIGIBLE');
    const { commitRequestHash, ...body } = commitRequest;
    check(HEX64.test(commitRequestHash) && hash(body) === commitRequestHash, 'COMMIT_REQUEST_HASH_MISMATCH');
    check(commitRequest.slotIndex === slotIndex, 'COMMIT_REQUEST_SLOT_MISMATCH');

    const rPath = path.join(provisionalDir, `slot-${slotIndex}.commit-request.json`);
    check(!fs.existsSync(rPath), 'COMMIT_REQUEST_ALREADY_EXISTS:' + slotIndex);

    const buf = Buffer.from(JSON.stringify(canonical(commitRequest)), 'utf8');
    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(rPath, buf, tmpDir);
    const reread = readCommitRequest(slotIndex);
    check(reread && reread.commitRequest.commitRequestHash === commitRequestHash, 'COMMIT_REQUEST_POST_WRITE_FAILED');
    return freeze({ slotIndex, commitRequestHash, byteLength: buf.length, filePath: rPath });
  }

  function readCommitRequest(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const rPath = path.join(provisionalDir, `slot-${slotIndex}.commit-request.json`);
    if (!fs.existsSync(rPath)) return null;
    assertNotSymlink(rPath);
    const buf = fs.readFileSync(rPath);
    const parsed = JSON.parse(buf.toString('utf8'));
    check(parsed.format === 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1', 'COMMIT_REQUEST_FORMAT_INVALID');
    check(parsed.finalizationStatus === 'WORKER_COMPLETE_UNVERIFIED', 'COMMIT_REQUEST_STATUS_INVALID');
    check(parsed.eligibleForContinuation === false, 'COMMIT_REQUEST_MUST_NOT_BE_ELIGIBLE');
    const { commitRequestHash, ...body } = parsed;
    check(HEX64.test(commitRequestHash) && hash(body) === commitRequestHash, 'COMMIT_REQUEST_HASH_MISMATCH');
    return freeze({ commitRequest: parsed, filePath: rPath, byteLength: buf.length, fileSha256: sha256Buffer(buf) });
  }

  function writeSupervisorAckAtomic(slotIndex, ack) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    check(ack && typeof ack === 'object', 'SUPERVISOR_ACK_REQUIRED');
    check(ack.format === 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1', 'SUPERVISOR_ACK_FORMAT_INVALID');
    check(ack.authority === 'INDEPENDENT_SLOT_SUPERVISOR', 'SUPERVISOR_AUTHORITY_INVALID');
    check(ack.finalizationStatus === 'SUPERVISOR_VERIFIED_COMMIT', 'SUPERVISOR_ACK_STATUS_INVALID');
    check(ack.eligibleForContinuation === true, 'SUPERVISOR_ACK_ELIGIBILITY_INVALID');
    const { supervisorAckHash, ...body } = ack;
    check(HEX64.test(supervisorAckHash) && hash(body) === supervisorAckHash, 'SUPERVISOR_ACK_HASH_MISMATCH');
    check(ack.slotIndex === slotIndex, 'SUPERVISOR_ACK_SLOT_MISMATCH');

    const aPath = path.join(checkpointsDir, `slot-${slotIndex}.supervisor-ack.json`);
    check(!fs.existsSync(aPath), 'SUPERVISOR_ACK_ALREADY_EXISTS:' + slotIndex);

    const buf = Buffer.from(JSON.stringify(canonical(ack)), 'utf8');
    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(aPath, buf, tmpDir);
    const reread = readSupervisorAck(slotIndex);
    check(reread && reread.supervisorAck.supervisorAckHash === supervisorAckHash, 'SUPERVISOR_ACK_POST_WRITE_FAILED');
    return freeze({ slotIndex, supervisorAckHash, byteLength: buf.length, filePath: aPath });
  }

  function readSupervisorAck(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const aPath = path.join(checkpointsDir, `slot-${slotIndex}.supervisor-ack.json`);
    if (!fs.existsSync(aPath)) return null;
    assertNotSymlink(aPath);
    const buf = fs.readFileSync(aPath);
    const parsed = JSON.parse(buf.toString('utf8'));
    check(parsed.format === 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1', 'SUPERVISOR_ACK_FORMAT_INVALID');
    const { supervisorAckHash, ...body } = parsed;
    check(HEX64.test(supervisorAckHash) && hash(body) === supervisorAckHash, 'SUPERVISOR_ACK_HASH_MISMATCH');
    return freeze({ supervisorAck: parsed, filePath: aPath, byteLength: buf.length, fileSha256: sha256Buffer(buf) });
  }

  function readAttemptFile(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'ATTEMPT_SLOT_INVALID');
    const attemptPath = path.join(attemptsDir, `attempt.slot-${slotIndex}.json`);
    if (!fs.existsSync(attemptPath)) return null;
    assertNotSymlink(attemptPath);
    const buf = fs.readFileSync(attemptPath);
    const attempt = JSON.parse(buf.toString('utf8'));
    return freeze({ attempt, filePath: attemptPath, byteLength: buf.length, fileSha256: sha256Buffer(buf) });
  }

  function writeProcessTranscriptAtomic(slotIndex, transcript) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'PROCESS_TRANSCRIPT_SLOT_INVALID');
    check(transcript && typeof transcript === 'object', 'PROCESS_TRANSCRIPT_REQUIRED');
    check(transcript.format === 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1', 'PROCESS_TRANSCRIPT_FORMAT_INVALID');
    check(transcript.slotIndex === slotIndex, 'PROCESS_TRANSCRIPT_SLOT_MISMATCH');
    check(
      transcript.transcriptKind === 'CONSUMED_ATTEMPT' &&
      transcript.attemptConsumedByThisInvocation === true &&
      typeof transcript.invocationId === 'string' &&
      /^[a-zA-Z0-9_-]{8,64}$/.test(transcript.invocationId) &&
      HEX64.test(transcript.attemptFileSha256),
      'PROCESS_TRANSCRIPT_NOT_CONSUMED_ATTEMPT'
    );
    const { transcriptHash, ...body } = transcript;
    check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'PROCESS_TRANSCRIPT_HASH_MISMATCH');

    assertAncestorChainSafe(rootDir);
    if (!fs.existsSync(processEvidenceDir)) {
      fs.mkdirSync(processEvidenceDir, { recursive: true });
      assertNotSymlink(processEvidenceDir);
    } else {
      assertNotSymlink(processEvidenceDir);
    }

    const tPath = path.join(processEvidenceDir, `slot-${slotIndex}.process-transcript.json`);
    check(!fs.existsSync(tPath), 'PROCESS_TRANSCRIPT_ALREADY_EXISTS:' + slotIndex);

    const buf = Buffer.from(JSON.stringify(canonical(transcript), null, 2) + '\n', 'utf8');
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(tPath, buf, tmpDir);
    const reread = readProcessTranscript(slotIndex);
    check(reread && reread.transcript.transcriptHash === transcriptHash, 'PROCESS_TRANSCRIPT_POST_WRITE_FAILED');
    return freeze({ slotIndex, transcriptHash, filePath: tPath, byteLength: buf.length, fileSha256: reread.fileSha256 });
  }

  function writeRejectedPreflightTranscriptAtomic(slotIndex, invocationId, transcript) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'PROCESS_TRANSCRIPT_SLOT_INVALID');
    check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');
    check(transcript && typeof transcript === 'object', 'REJECTED_TRANSCRIPT_REQUIRED');
    check(transcript.format === 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1', 'REJECTED_TRANSCRIPT_FORMAT_INVALID');
    check(transcript.slotIndex === slotIndex, 'REJECTED_TRANSCRIPT_SLOT_MISMATCH');
    check(transcript.invocationId === invocationId, 'REJECTED_TRANSCRIPT_INVOCATION_MISMATCH');
    check(
      transcript.transcriptKind === 'REJECTED_PREFLIGHT_NO_ATTEMPT_CONSUMED' &&
      transcript.attemptConsumedByThisInvocation === false,
      'REJECTED_TRANSCRIPT_KIND_INVALID'
    );
    const { transcriptHash, ...body } = transcript;
    check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'REJECTED_TRANSCRIPT_HASH_MISMATCH');

    assertAncestorChainSafe(rootDir);
    if (!fs.existsSync(rejectedEvidenceDir)) {
      fs.mkdirSync(rejectedEvidenceDir, { recursive: true });
    }
    assertNotSymlink(processEvidenceDir);
    assertNotSymlink(rejectedEvidenceDir);

    const rPath = path.join(rejectedEvidenceDir, `slot-${slotIndex}.rejected-${invocationId}.json`);
    check(!fs.existsSync(rPath), 'REJECTED_TRANSCRIPT_ALREADY_EXISTS:' + invocationId);

    const buf = Buffer.from(JSON.stringify(canonical(transcript), null, 2) + '\n', 'utf8');
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');

    writeFileAtomicSync(rPath, buf, tmpDir);
    const raw = fs.readFileSync(rPath);
    const parsed = JSON.parse(raw.toString('utf8'));
    const { transcriptHash: rereadHash, ...rereadBody } = parsed;
    check(HEX64.test(rereadHash) && hash(rereadBody) === rereadHash && rereadHash === transcriptHash, 'REJECTED_TRANSCRIPT_POST_WRITE_FAILED');
    return freeze({ slotIndex, invocationId, transcriptHash, filePath: rPath, byteLength: buf.length, fileSha256: sha256Buffer(raw) });
  }

  function listRejectedPreflightTranscripts(slotIndex = null) {
    if (!fs.existsSync(rejectedEvidenceDir)) return freeze([]);
    assertNotSymlink(rejectedEvidenceDir);
    const files = fs.readdirSync(rejectedEvidenceDir).sort();
    const out = [];
    for (const file of files) {
      const full = path.join(rejectedEvidenceDir, file);
      assertNotSymlink(full);
      const buf = fs.readFileSync(full);
      const parsed = JSON.parse(buf.toString('utf8'));
      check(parsed.format === 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1', 'CORRUPT_REJECTED_TRANSCRIPT:' + file);
      const { transcriptHash, ...body } = parsed;
      check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'CORRUPT_REJECTED_TRANSCRIPT:' + file);
      if (slotIndex === null || parsed.slotIndex === slotIndex) {
        out.push(freeze({ transcript: parsed, filePath: full, byteLength: buf.length, fileSha256: sha256Buffer(buf) }));
      }
    }
    return freeze(out);
  }

  function readProcessTranscript(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'PROCESS_TRANSCRIPT_SLOT_INVALID');
    const tPath = path.join(processEvidenceDir, `slot-${slotIndex}.process-transcript.json`);
    if (!fs.existsSync(tPath)) return null;
    assertNotSymlink(tPath);
    const buf = fs.readFileSync(tPath);
    const parsed = JSON.parse(buf.toString('utf8'));
    check(parsed.format === 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1', 'PROCESS_TRANSCRIPT_FORMAT_INVALID');
    const { transcriptHash, ...body } = parsed;
    check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'PROCESS_TRANSCRIPT_HASH_MISMATCH');
    return freeze({ transcript: parsed, filePath: tPath, byteLength: buf.length, fileSha256: sha256Buffer(buf) });
  }

  function writeFinalizationFailureAtomic(slotIndex, failureRecord) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const fPath = path.join(provisionalDir, `slot-${slotIndex}.failed.json`);
    check(!fs.existsSync(fPath), 'FINALIZATION_FAILURE_ALREADY_EXISTS:' + slotIndex);
    const buf = Buffer.from(JSON.stringify(canonical(failureRecord), null, 2) + '\n', 'utf8');
    assertAncestorChainSafe(rootDir);
    const usedBefore = getTotalBytes();
    check(usedBefore + buf.length <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');
    writeFileAtomicSync(fPath, buf, tmpDir);
    return freeze({ slotIndex, byteLength: buf.length, filePath: fPath });
  }

  function hasFinalizationFailure(slotIndex) {
    check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'CHECKPOINT_SLOT_INVALID');
    const fPath = path.join(provisionalDir, `slot-${slotIndex}.failed.json`);
    if (!fs.existsSync(fPath)) return false;
    assertNotSymlink(fPath);
    return true;
  }

  function acquireLock(info = {}) {
    check(!lockHeld, 'LOCK_ALREADY_HELD');
    let fd;
    try {
      fd = fs.openSync(lockPath, 'wx');
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        throw new Error('CONCURRENT_INVOCATION_LOCKED');
      }
      throw err;
    }
    try {
      const payload = Buffer.from(JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString(), ...info }), 'utf8');
      fs.writeSync(fd, payload);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    lockHeld = true;
    return true;
  }

  function releaseLock() {
    if (!lockHeld) return false;
    try {
      if (fs.existsSync(lockPath)) {
        assertNotSymlink(lockPath);
        fs.unlinkSync(lockPath);
      }
    } finally {
      lockHeld = false;
    }
    return true;
  }

  function verifyStudyIntegrity() {
    const totalBytes = getTotalBytes();
    check(totalBytes <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXCEEDED');

    const recordFiles = fs.existsSync(recordsDir) ? fs.readdirSync(recordsDir) : [];
    let verifiedRecords = 0;
    for (const file of recordFiles) {
      const full = path.join(recordsDir, file);
      assertNotSymlink(full);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const { recordHash, ...body } = parsed;
      check(HEX64.test(recordHash) && hash(body) === recordHash, 'CORRUPT_RECORD:' + file);
      verifiedRecords++;
    }

    const provFiles = fs.existsSync(provisionalDir) ? fs.readdirSync(provisionalDir) : [];
    let verifiedProvisionalCheckpoints = 0;
    let verifiedCommitRequests = 0;
    let verifiedFinalizationFailures = 0;
    for (const file of provFiles) {
      const full = path.join(provisionalDir, file);
      assertNotSymlink(full);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (file.endsWith('.checkpoint.json')) {
        const { checkpointHash, ...body } = parsed;
        check(parsed.format === 'RL_SV_FOLLOWUP_PROVISIONAL_CHECKPOINT_R1', 'CORRUPT_PROVISIONAL:' + file);
        check(parsed.eligibleForContinuation === false, 'CORRUPT_PROVISIONAL:' + file);
        check(HEX64.test(checkpointHash) && hash(body) === checkpointHash, 'CORRUPT_PROVISIONAL:' + file);
        verifiedProvisionalCheckpoints++;
      } else if (file.endsWith('.commit-request.json')) {
        const { commitRequestHash, ...body } = parsed;
        check(parsed.format === 'RL_SV_FOLLOWUP_WORKER_COMMIT_REQUEST_R1', 'CORRUPT_COMMIT_REQUEST:' + file);
        check(parsed.finalizationStatus === 'WORKER_COMPLETE_UNVERIFIED', 'CORRUPT_COMMIT_REQUEST:' + file);
        check(parsed.eligibleForContinuation === false, 'CORRUPT_COMMIT_REQUEST:' + file);
        check(HEX64.test(commitRequestHash) && hash(body) === commitRequestHash, 'CORRUPT_COMMIT_REQUEST:' + file);
        verifiedCommitRequests++;
      } else if (file.endsWith('.failed.json')) {
        verifiedFinalizationFailures++;
      } else {
        throw new Error('UNEXPECTED_PROVISIONAL_FILE:' + file);
      }
    }

    const cpFiles = fs.existsSync(checkpointsDir) ? fs.readdirSync(checkpointsDir) : [];
    let verifiedSupervisorAcks = 0;
    for (const file of cpFiles) {
      const full = path.join(checkpointsDir, file);
      assertNotSymlink(full);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      check(parsed.format === 'RL_SV_FOLLOWUP_SUPERVISOR_ACK_R1', 'CORRUPT_SUPERVISOR_ACK:' + file);
      check(parsed.authority === 'INDEPENDENT_SLOT_SUPERVISOR', 'CORRUPT_SUPERVISOR_ACK:' + file);
      check(parsed.finalizationStatus === 'SUPERVISOR_VERIFIED_COMMIT', 'CORRUPT_SUPERVISOR_ACK:' + file);
      check(parsed.eligibleForContinuation === true, 'CORRUPT_SUPERVISOR_ACK:' + file);
      const { supervisorAckHash, ...body } = parsed;
      check(HEX64.test(supervisorAckHash) && hash(body) === supervisorAckHash, 'CORRUPT_SUPERVISOR_ACK:' + file);
      verifiedSupervisorAcks++;
    }

    const attemptFiles = fs.existsSync(attemptsDir) ? fs.readdirSync(attemptsDir) : [];
    for (const file of attemptFiles) {
      const full = path.join(attemptsDir, file);
      assertNotSymlink(full);
      JSON.parse(fs.readFileSync(full, 'utf8'));
    }

    const transcriptFiles = fs.existsSync(processEvidenceDir) ? fs.readdirSync(processEvidenceDir) : [];
    let verifiedProcessTranscripts = 0;
    let verifiedRejectedPreflightTranscripts = 0;
    for (const file of transcriptFiles) {
      const full = path.join(processEvidenceDir, file);
      const st = assertNotSymlink(full);
      if (file === 'rejected' && st.isDirectory()) {
        const rejFiles = fs.readdirSync(full);
        for (const rFile of rejFiles) {
          const rFull = path.join(full, rFile);
          assertNotSymlink(rFull);
          const parsed = JSON.parse(fs.readFileSync(rFull, 'utf8'));
          const { transcriptHash, ...body } = parsed;
          check(parsed.format === 'RL_SV_FOLLOWUP_REJECTED_PREFLIGHT_TRANSCRIPT_R1', 'CORRUPT_REJECTED_TRANSCRIPT:' + rFile);
          check(parsed.transcriptKind === 'REJECTED_PREFLIGHT_NO_ATTEMPT_CONSUMED', 'CORRUPT_REJECTED_TRANSCRIPT:' + rFile);
          check(parsed.attemptConsumedByThisInvocation === false, 'CORRUPT_REJECTED_TRANSCRIPT:' + rFile);
          check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'CORRUPT_REJECTED_TRANSCRIPT:' + rFile);
          verifiedRejectedPreflightTranscripts++;
        }
        continue;
      }
      check(st.isFile(), 'UNEXPECTED_PROCESS_EVIDENCE_ENTRY:' + file);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const { transcriptHash, ...body } = parsed;
      check(parsed.format === 'RL_SV_FOLLOWUP_PROCESS_TRANSCRIPT_R1', 'CORRUPT_PROCESS_TRANSCRIPT:' + file);
      check(HEX64.test(transcriptHash) && hash(body) === transcriptHash, 'CORRUPT_PROCESS_TRANSCRIPT:' + file);
      verifiedProcessTranscripts++;
    }

    return freeze({
      verified: true,
      totalBytes,
      maxNewStudyBytes,
      verifiedRecords,
      verifiedProvisionalCheckpoints,
      verifiedCommitRequests,
      verifiedFinalizationFailures,
      verifiedSupervisorAcks,
      verifiedProcessTranscripts,
      verifiedRejectedPreflightTranscripts,
      attemptFiles: attemptFiles.length,
    });
  }

  return Object.freeze({
    studyDir: rootDir,
    recordsDir,
    provisionalDir,
    checkpointsDir,
    processEvidenceDir,
    rejectedEvidenceDir,
    metaDir,
    attemptsDir,
    getTotalBytes,
    getPersistedArtifact,
    writeRecordAtomic,
    writeProvisionalCheckpointAtomic,
    readProvisionalCheckpoint,
    readProvisionalCheckpointFile,
    writeSummaryAtomic,
    readSummary,
    writeCommitRequestAtomic,
    readCommitRequest,
    writeSupervisorAckAtomic,
    readSupervisorAck,
    readAttemptFile,
    writeProcessTranscriptAtomic,
    readProcessTranscript,
    writeRejectedPreflightTranscriptAtomic,
    listRejectedPreflightTranscripts,
    writeFinalizationFailureAtomic,
    hasFinalizationFailure,
    acquireLock,
    releaseLock,
    verifyStudyIntegrity,
  });
}
