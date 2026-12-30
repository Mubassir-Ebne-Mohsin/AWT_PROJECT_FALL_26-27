# AI Investigation W2 — split standalone build and rehearsal

2026-12-17. Preparation complete and reviewed offline; neither phase has run. Both receipts are INACTIVE. This supersedes the combined W1 procedure operationally; do not rerun the old combined command. W1 receipt/packet/source and passing R5 evidence remain unchanged.

## Exact packet

SHA-256: 3163ce626b536865ccd41d48ab5991145be3ff93fcb5c6ba4bd5613f8e413b32

Run: investigation-workspace-w2-20261217-screen1

Packet: docs/audit/ai-investigation-workspace-w2-20261217/packet.json (64049 verified pins).

## Step 1: Docker-free build

Use Run-NextBuild.ps1 only after separate Build receipt activation. Exit Docker Desktop manually if desired; this phase never probes its engine/image, starts Redis/PostgreSQL/backend/browser, or calls their cleanup. It builds the same isolated Next.js snapshot, retains the build and source evidence, verifies all emitted runtime hashes, seals build-saved-hashes.json and verifies native process accounting before stopping. It does not silently advance to rehearsal.

The Build attempt has its own approval.build.json and attempt.build.json. It remains unused if host admission fails before ledger creation. Failure after that ledger consumes the single Build attempt; no retry/reset/rebuild. Original540000ms work limit remains. Cleanup allocation is30000ms.

After a successful build the owner can close the terminal, adjust apps and start Docker. No build process or background service is permitted to remain during this pause. Send the complete final Build output for verification. Keep all source/build artifacts intact.

## Step 2: Separate build-bound rehearsal

Run-BrowserRehearsal.ps1 is prepared but locked. It does not build Next.js. It requires a successful verified Build, the exact packet/run, native-empty build proof, every build evidence hash, every emitted runtime hash, and a distinct owner-approved rehearsal receipt containing exact buildManifestSha256 and buildEvidenceSha256. Its inactive template has null bindings intentionally; it cannot be activated validly before build review. It uses the existing real six browser journeys, real backend/auth, fresh temporary PostgreSQL and exact local Redis image via Docker. No image pull or live inference.

The rehearsal has its own approval.rehearsal.json and attempt.rehearsal.json. Host/Docker/build-binding admission failures before ledger creation leave this attempt unused. Its360000ms work limit remains; cleanup allocation90000ms. The total cleanup allowance is still120000ms and combined active work+cleanup1020000ms stays below the original1080000ms active ceiling. The inter-phase idle pause is excluded only after all build host jobs are verified empty; no running phase can renew its deadline.

Build and rehearsal memory files are in separate phase directories, avoiding PID-reuse collisions across terminal sessions. Emergency owned-resource cleanup validates exact phase receipt/ledger/ownership without requiring intact build output, so damaged artifacts do not prevent cleanup. PostgreSQL/browser temp removal still requires exact target paths, non-reparse contents and verified-empty jobs. Evidence/build snapshots remain retained.

## Unchanged safety and scope

2048MiB available RAM, four CPUs, AC admission/ongoing power checks,500ms monitoring, frozen qualified Job boundary/power tools, immutable inputs/output hashes, one attempt per registered phase, no automatic retries, no native compilation, no owner-service/data access and no live model calls. All credentials are isolated fixture values; .env files are excluded and inherited secret/preload values are not used. New resource errors print actual available/required RAM or CPU counts and leave the attempt unused. Rehearsal still needs2048MiB with Docker running; separating compilation reduces overlap but does not guarantee that later host gate will pass.

HTTP loopback/real-workspace scope is unchanged; no HTTPS production deployment, real-model quality or complete accessibility certification is claimed. R5 remains passed, AI Investigation remains incomplete/live-model-off.

## Offline evidence

26/26 policy/lifecycle tests PASS,8/8 PowerShell5.1 AST/fake process checks PASS,8/8 syntax-valid in-memory safety faults detected;9 JavaScript files and4 PowerShell files syntax/AST checked. Tests prove Build makes zero Docker calls, Rehearsal alone makes the required Docker checks, phase receipts cannot cross-authorize, mismatched/unverified builds cannot enter rehearsal, failed/resource-invalid builds cannot qualify, consumed ledgers cannot be overwritten, and cleanup survives damaged build bindings while retaining ownership/authority checks. PowerShell fake dispatch runs Build alone or runtime alone. Real review-only Run-NextBuild.ps1 path verifies64049pins and returns before any resource/native/Docker/build/browser work. Both receipts reject inactive authority; no ledgers/runs exist. R5 saved-run12-check verification PASS; old W1/R5 inputs are included in the verified inherited inventory. No prior tests or application source changed, no commit/push.

## Next authorization: Build ONLY

The split changes the registered source packet, so the old combined W1 authorization is not transferred. AGENTS.md requires explicit authorization for the new registered attempt. Suggested exact statement:

“I authorize activating only the W2 Build receipt for packet 3163ce626b536865ccd41d48ab5991145be3ff93fcb5c6ba4bd5613f8e413b32, run investigation-workspace-w2-20261217-screen1, and exactly one Docker-free isolated Next.js build and artifact verification. Existing frozen native containment/power tools may be loaded. No Docker, PostgreSQL, backend, browser, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand failures after the Build ledger is created consume the Build attempt. The rehearsal receipt must remain inactive pending exact build review.”

After that approval, activate ONLY approval.build.json and provide the standalone -Execute command for Run-NextBuild.ps1. Do not execute either phase during preparation. Rehearsal authorization and its exact binding will be prepared after successful Build evidence verification, not guessed in advance.

Uncommitted: new test/investigation-workspace-w2 tooling, W2 audit/report and shared status docs. Claim released.
