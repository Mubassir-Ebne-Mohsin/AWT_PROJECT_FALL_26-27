import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTATION = process.env.TIMING_R2_R1A_MUTATION || '';

function applyMutation(source) {
  switch (MUTATION) {
    case 'R1M1_LISTEN_FOR_JOB_EXIT_INSTEAD_OF_JOB_EXITED': {
      const target = "if (msg.type === 'job-exited' && typeof msg.jobId === 'string') {";
      const replacement = "if (msg.type === 'job-exit' && typeof msg.jobId === 'string') {";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M1');
      return source.replace(target, replacement);
    }
    case 'R1M2_DELETE_ACTIVE_JOB_ON_JOB_EXITED_BEFORE_VERIFY': {
      const target = "    if (msg.type === 'job-exited' && typeof msg.jobId === 'string') {\n";
      const replacement =
        "    if (msg.type === 'job-exited' && typeof msg.jobId === 'string') {\n      this.activeJobIds.delete(msg.jobId);\n";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M2');
      return source.replace(target, replacement);
    }
    case 'R1M3_REQUIRE_NONEXISTENT_VERIFY_INBUDGET_KEY': {
      const target = "        reply.inBudget !== false &&";
      const replacement = "        reply.inBudget === true &&";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M3');
      return source.replace(target, replacement);
    }
    case 'R1M4_IGNORE_VERIFY_ASSIGNED_COUNT_ZERO': {
      const target = "    const assignedZero = Number.isSafeInteger(reply?.assignedCount) && reply.assignedCount === 0;";
      const replacement = "    const assignedZero = true;";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M4');
      return source.replace(target, replacement);
    }
    case 'R1M5_IGNORE_VERIFY_POST_CUTOFF_EXPIRY': {
      const target = "    const inBudget = Boolean(!expiredBefore && !expiredAfter && brokerInBudget);";
      const replacement = "    const inBudget = Boolean(!expiredBefore && brokerInBudget);";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M5');
      return source.replace(target, replacement);
    }
    case 'R1M6_IGNORE_SHUTDOWN_UNRESOLVED_OR_EXPIRED': {
      const target = "        reply?.expiredBeforeOrDuringShutdown === false &&\n        reply?.inBudgetVerified === true &&";
      const replacement = "        reply?.shutdown === true &&";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1M6');
      return source.replace(target, replacement);
    }
    case 'R1AM7_BYPASS_RAW_REMAINING_PIDS_ARRAY_GUARD': {
      const target =
        "    const remainingPidsIsArray = Boolean(hasRemainingPidsProp && Array.isArray(reply.remainingPids));\n" +
        "    const rawRemainingPidsType = !hasRemainingPidsProp\n" +
        "      ? 'missing'\n" +
        "      : reply.remainingPids === null\n" +
        "        ? 'null'\n" +
        "        : remainingPidsIsArray\n" +
        "          ? 'array'\n" +
        "          : typeof reply.remainingPids;\n" +
        "    const remainingPids = remainingPidsIsArray ? reply.remainingPids : null;\n" +
        "    const remainingEmpty = remainingPidsIsArray && reply.remainingPids.length === 0;";
      const replacement =
        "    const remainingPidsIsArray = true;\n" +
        "    const rawRemainingPidsType = 'array';\n" +
        "    const remainingPids = Array.isArray(reply?.remainingPids) ? reply.remainingPids : [];\n" +
        "    const remainingEmpty = remainingPids.length === 0;";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R1AM7');
      return source.replace(target, replacement);
    }
    default:
      return source;
  }
}

export async function load(url, context, nextLoad) {
  if (MUTATION && url.endsWith('/timing-r2-win32-broker-client-v3.mjs')) {
    const filePath = fileURLToPath(url);
    const raw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    const mutated = applyMutation(raw);
    return {
      format: 'module',
      shortCircuit: true,
      source: mutated,
    };
  }
  return nextLoad(url, context);
}
