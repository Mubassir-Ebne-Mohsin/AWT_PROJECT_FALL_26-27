import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const helperSrc = fs.readFileSync(new URL('../native/timing-r2-win32-power-status.cs', import.meta.url), 'utf8');
const brokerSrc = fs.readFileSync(new URL('../native/timing-r2-win32-job-broker-v3.cs', import.meta.url), 'utf8');
const brokerV4Src = fs.readFileSync(new URL('../native/timing-r2-win32-job-broker-v4.cs', import.meta.url), 'utf8');

function stripCommentsAndStrings(src) {
  return src
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

test('All R2 C# 5 source files contain zero C# 6+ syntax constructs (compatible with Framework csc.exe 4.8.9221.0)', () => {
  for (const [name, src] of [
    ['timing-r2-win32-power-status.cs', helperSrc],
    ['timing-r2-win32-job-broker-v3.cs', brokerSrc],
    ['timing-r2-win32-job-broker-v4.cs', brokerV4Src],
  ]) {
    // Disallow C# 6+ interpolated strings ($"...") outside comments
    const noComments = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/\$\"/.test(noComments), false, `${name} must not use C# 6 string interpolation`);
    const codeOnly = stripCommentsAndStrings(src);
    assert.equal(/\?\./.test(codeOnly), false, `${name} must not use C# 6 null-conditional operator ?.`) ;
    assert.equal(/\bnameof\s*\(/.test(codeOnly), false, `${name} must not use C# 6 nameof()`);
    assert.equal(/\bout\s+var\b/.test(codeOnly), false, `${name} must not use C# 7 out var`);
    assert.equal(/\busing\s+static\b/.test(codeOnly), false, `${name} must not use C# 6 using static`);
    assert.equal(/=>/.test(codeOnly), false, `${name} must not use lambda/expression-bodied => where unnecessary`);
  }
});

test('timing-r2-win32-power-status.cs satisfies exact GetSystemPowerStatus & fail-closed contract', () => {
  assert.ok(helperSrc.includes('namespace StressForge.TimingR2'));
  assert.ok(helperSrc.includes('[DllImport("kernel32.dll", SetLastError = true)]'));
  assert.ok(helperSrc.includes('GetSystemPowerStatus(out SYSTEM_POWER_STATUS lpSystemPowerStatus)'));
  assert.ok(helperSrc.includes('[StructLayout(LayoutKind.Sequential)]'));
  assert.ok(helperSrc.includes('public byte ACLineStatus;'));
  assert.ok(helperSrc.includes('public byte BatteryFlag;'));
  assert.ok(helperSrc.includes('public byte BatteryLifePercent;'));
  assert.ok(helperSrc.includes('public byte SystemStatusFlag;'));
  assert.ok(helperSrc.includes('public uint BatteryLifeTime;'));
  assert.ok(helperSrc.includes('public uint BatteryFullLifeTime;'));
  assert.ok(helperSrc.includes('"Online\\n"'));
  assert.ok(helperSrc.includes('"Offline\\n"'));
  assert.ok(helperSrc.includes('"Unknown\\n"'));
  assert.ok(helperSrc.includes('ERROR:UNEXPECTED_ARGS'));
  assert.ok(helperSrc.includes('ERROR:GET_SYSTEM_POWER_STATUS:'));
  assert.ok(helperSrc.includes('ERROR:UNEXPECTED_EXCEPTION'));
  // Zero PowerShell, WinForms, child spawning, or filesystem writes in executable code
  const helperCode = helperSrc.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/System\.Windows\.Forms/i.test(helperCode), false);
  assert.equal(/powershell/i.test(helperCode), false);
  assert.equal(/Process\.Start/i.test(helperCode), false);
  assert.equal(/File\.Write/i.test(helperCode), false);
});

test('timing-r2-win32-job-broker-v3.cs enforces --mode=power-status-v2, pinned helper SHA-256 verification, and V4 kernel containment', () => {
  assert.ok(brokerSrc.includes('namespace StressForge.TimingR2'));
  assert.ok(brokerSrc.includes('HelperBinaryName = "timing-r2-win32-power-status.exe"'));
  assert.ok(brokerSrc.includes('args[0] == "--mode=power-status-v2"'));
  assert.ok(brokerSrc.includes('args[0] == "--mode=controlled-self-test-v2"'));
  assert.ok(brokerSrc.includes('shaPrefix = "--helper-sha256="'));
  assert.ok(brokerSrc.includes('VerifyPinnedHelperBinary'));
  assert.ok(brokerSrc.includes('HELPER_BINARY_SHA256_MISMATCH'));
  assert.ok(brokerSrc.includes('profile != "power_status_v2_exact"'));
  assert.ok(brokerSrc.includes('\\"brokerVersion\\":3'));
  assert.ok(brokerSrc.includes('FAULT_HOOK_FORBIDDEN_IN_MODE'));
  assert.ok(brokerSrc.includes('ARBITRARY_COMMAND_FORBIDDEN'));

  // Preserved V4 kernel containment invariants
  assert.ok(brokerSrc.includes('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE'));
  assert.equal(brokerSrc.includes('JOB_OBJECT_LIMIT_BREAKAWAY_OK'), false);
  assert.equal(brokerSrc.includes('JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK'), false);
  assert.ok(brokerSrc.includes('CREATE_SUSPENDED'));
  assert.ok(brokerSrc.includes('AssignProcessToJobObject'));
  assert.ok(brokerSrc.includes('PROC_THREAD_ATTRIBUTE_HANDLE_LIST'));
  assert.ok(brokerSrc.includes('MaxControlLineBytes = 4096'));
  assert.ok(brokerSrc.includes('MaxChildOutputBytes = 1024'));
  assert.ok(brokerSrc.includes('CUTOFF_ALREADY_LOCKED'));
  assert.ok(brokerSrc.includes('RELATIVE_REMAINING_FORBIDDEN'));
  assert.ok(brokerSrc.includes('CONTROL_LINE_TOO_LARGE'));
  assert.ok(brokerSrc.includes('EmergencyCleanupAllJobs'));
  // Zero System.Windows.Forms in broker V3
  assert.equal(/System\.Windows\.Forms/i.test(brokerSrc), false);
});

test('timing-r2-win32-job-broker-v4.cs enforces V4 emergency cleanup proof, checked ms-to-ticks / 1000.0 conversion, bounded polling, and V4 kernel containment', () => {
  // Versioned V4 protocol identity & capabilities
  assert.ok(brokerV4Src.includes('namespace StressForge.TimingR2'));
  assert.ok(brokerV4Src.includes('\\"protocolVersion\\":5'));
  assert.ok(brokerV4Src.includes('\\"brokerVersion\\":4'));
  assert.ok(brokerV4Src.includes('\\"emergencyCleanupProofSupported\\":true'));

  // Checked conservative milliseconds-to-ticks conversion with mandatory / 1000.0
  assert.ok(brokerV4Src.includes('TryConvertMsToTicksConservative(double ms, long frequency, out long ticks)'));
  assert.ok(brokerV4Src.includes('Math.Floor((ms * (double)frequency) / 1000.0)'));
  assert.ok(brokerV4Src.includes('TryConvertMsToTicksConservative(MaxCleanupMs, _freq, out fallbackDeltaTicks)'));
  assert.equal(/MaxCleanupMs\s*\*\s*_freq/.test(brokerV4Src), false, 'Must NEVER multiply MaxCleanupMs * _freq without / 1000.0');

  // Parent cutoff binding flag & immutable fallback separation
  assert.ok(brokerV4Src.includes('private static bool _cutoffBoundByParent = false;'));
  assert.ok(brokerV4Src.includes('_cutoffBoundByParent = true;'));
  assert.ok(brokerV4Src.includes('\\"cutoffBoundByParent\\":true'));
  assert.ok(brokerV4Src.includes('\\"cutoffBoundByParent\\":'));

  // Versioned V4 bounded 10ms descendant-drain polling loop + <=4096B UTF-8 cap + compact negative overflow frame
  assert.ok(brokerV4Src.includes('private const uint EmergencyPollSliceMs = 10;'));
  assert.ok(brokerV4Src.includes('GetRemainingWaitMsLocked(EmergencyPollSliceMs)'));
  assert.ok(brokerV4Src.includes('Utf8NoBom.GetByteCount(proofJson) > MaxControlLineBytes'));
  assert.ok(brokerV4Src.includes('PROOF_FRAME_TOO_LARGE'));
  assert.ok(brokerV4Src.includes('\\"type\\":\\"emergency-cleanup-proof\\"'));

  // Strict ordering: emergency-cleanup-proof emitted BEFORE fatal:true on CONTROL_LINE_TOO_LARGE & INVALID_UTF8,
  // emitted before exit 0 on STDIN_EOF, and suppressed on clean SHUTDOWN_TAIL
  const idxTooLongProof = brokerV4Src.indexOf('EmergencyCleanupAllJobs("CONTROL_LINE_TOO_LARGE", true);');
  const idxTooLongFatal = brokerV4Src.indexOf('WriteLine("{\\"ok\\":false,\\"reason\\":\\"CONTROL_LINE_TOO_LARGE\\",\\"fatal\\":true}");');
  assert.ok(idxTooLongProof > 0 && idxTooLongFatal > idxTooLongProof, 'Emergency proof MUST be emitted BEFORE fatal:true on CONTROL_LINE_TOO_LARGE');

  const idxInvalidUtf8Proof = brokerV4Src.indexOf('EmergencyCleanupAllJobs("INVALID_UTF8_CONTROL_FRAME", true);');
  const idxInvalidUtf8Fatal = brokerV4Src.indexOf('WriteLine("{\\"ok\\":false,\\"reason\\":\\"INVALID_UTF8_CONTROL_FRAME\\",\\"fatal\\":true}");');
  assert.ok(idxInvalidUtf8Proof > 0 && idxInvalidUtf8Fatal > idxInvalidUtf8Proof, 'Emergency proof MUST be emitted BEFORE fatal:true on INVALID_UTF8_CONTROL_FRAME');

  assert.ok(brokerV4Src.includes('EmergencyCleanupAllJobs("STDIN_EOF", true);'));
  assert.ok(brokerV4Src.includes('EmergencyCleanupAllJobs("SHUTDOWN_TAIL", false);'));

  // Preserved V3/V4 kernel containment invariants
  assert.ok(brokerV4Src.includes('HelperBinaryName = "timing-r2-win32-power-status.exe"'));
  assert.ok(brokerV4Src.includes('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE'));
  assert.equal(brokerV4Src.includes('JOB_OBJECT_LIMIT_BREAKAWAY_OK'), false);
  assert.equal(brokerV4Src.includes('JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK'), false);
  assert.ok(brokerV4Src.includes('CREATE_SUSPENDED'));
  assert.ok(brokerV4Src.includes('AssignProcessToJobObject'));
  assert.ok(brokerV4Src.includes('PROC_THREAD_ATTRIBUTE_HANDLE_LIST'));
  assert.ok(brokerV4Src.includes('MaxControlLineBytes = 4096'));
  assert.ok(brokerV4Src.includes('MaxChildOutputBytes = 1024'));
  assert.equal(/System\.Windows\.Forms/i.test(brokerV4Src), false);
});
