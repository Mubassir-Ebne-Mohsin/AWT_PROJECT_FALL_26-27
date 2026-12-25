import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
const V1_PLAN_REL = 'docs/audit/region-lab-owned-host-v6-build-binding/bound-plan.json';
const V1_ATTEMPT_REL = 'docs/audit/region-lab-owned-host-v6-build-exec/attempt.v6-build.json';
const V1_RESULT_REL = 'docs/audit/region-lab-owned-host-v6-build-exec/build-result.json';
const V1_STDOUT_REL = 'docs/audit/region-lab-owned-host-v6-build-exec/stdout.log';
const V2_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-build-binding-v2');

const OUTPUT_PARENT = 'C:\\Users\\mubas\\AppData\\Local\\Temp';
const OUTPUT_DIR = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f';
const OUTPUT_FILE = OUTPUT_DIR + '\\stressforge-owned-host-v6.dll';

function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function toWinPath(p) {
  return String(p).replace(/\//g, '\\');
}

const v1PlanPath = path.join(ROOT, V1_PLAN_REL);
const v1Plan = JSON.parse(fs.readFileSync(v1PlanPath, 'utf8'));
const origPlan = JSON.parse(fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pilots/owned-host-v6-source/build-plan.json'), 'utf8'));

const winArgs = origPlan.arguments.map((arg) => {
  if (arg.startsWith('/reference:')) {
    return '/reference:' + toWinPath(arg.slice('/reference:'.length));
  }
  if (arg.startsWith('/out:')) {
    return '/out:' + OUTPUT_FILE;
  }
  if (arg.startsWith('/')) {
    return arg;
  }
  return toWinPath(arg);
});

// Sanity assert zero forward slashes in any Windows path argument
for (const a of winArgs) {
  if (a.startsWith('/reference:') || a.startsWith('/out:') || /^[A-Za-z]:/.test(a)) {
    if (a.includes('/reference:') || a.startsWith('/out:')) {
      const val = a.slice(a.indexOf(':') + 1);
      if (val.includes('/') || !/^[A-Za-z]:\\/.test(val)) {
        throw new Error('BAD_WIN_FLAG_PATH:' + a);
      }
    } else if (a.includes('/') || !/^[A-Za-z]:\\/.test(a)) {
      throw new Error('BAD_WIN_SOURCE_PATH:' + a);
    }
  }
}

const v2Plan = {
  format: 'RL_SV_V6_BOUND_BUILD_ONLY_2',
  id: 'rl-sv-owned-host-v6-build-only-2',
  supersedes: {
    packetPath: V1_PLAN_REL,
    packetSha256: sha256File(v1PlanPath),
    attemptPath: V1_ATTEMPT_REL,
    attemptSha256: sha256File(path.join(ROOT, V1_ATTEMPT_REL)),
    buildResultPath: V1_RESULT_REL,
    buildResultSha256: sha256File(path.join(ROOT, V1_RESULT_REL)),
    stdoutPath: V1_STDOUT_REL,
    stdoutSha256: sha256File(path.join(ROOT, V1_STDOUT_REL)),
    reason: 'CONSUMED_FAILED_CS1504_FORWARD_SLASH_SOURCE_PATH',
  },
  originalPlan: v1Plan.originalPlan,
  source: v1Plan.source,
  compiler: v1Plan.compiler,
  references: v1Plan.references,
  invocation: {
    executable: toWinPath(origPlan.compiler.path),
    arguments: winArgs,
    workingDirectory: OUTPUT_DIR,
    useShellExecute: false,
    loadCandidateAfterBuild: false,
    pathStyle: 'windows-backslash-only',
  },
  output: {
    parent: OUTPUT_PARENT,
    directory: OUTPUT_DIR,
    file: OUTPUT_FILE,
    directoryExistsAtReview: false,
    overwriteExisting: false,
    createOnlyAfterSeparateAuthorization: true,
  },
  authorization: {
    build: false,
    nativeLoading: false,
    physicalExecution: false,
    attemptsAuthorized: 0,
  },
  buildAttemptConsumed: false,
  nativeCompiled: false,
  nativeLoaded: false,
  physicalExecuted: false,
  limits: v1Plan.limits,
  executorRequirements: [
    ...v1Plan.executorRequirements,
    'Require Windows backslash absolute paths (^[A-Za-z]:\\\\, zero forward slashes) for executable, workingDirectory, output.*, /reference:*, /out:*, and bare source path arguments.',
  ],
  protectedInventorySha256: v1Plan.protectedInventorySha256,
  protectedFiles: v1Plan.protectedFiles,
};

fs.mkdirSync(V2_DIR, { recursive: true });
const outPlanPath = path.join(V2_DIR, 'bound-plan.json');
fs.writeFileSync(outPlanPath, JSON.stringify(v2Plan, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
const packetSha256 = sha256File(outPlanPath);
console.log(JSON.stringify({ outPlanPath, packetSha256, arguments: winArgs }, null, 2));
