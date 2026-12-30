/** Offline design model only: no process, SQL, native, provider, receipt or fitting APIs. */
import assert from 'node:assert/strict';
const fail=(v,c)=>{if(!v)throw Error('ACQUISITION_DESIGN_'+c);};
export function validateDesign(c,baseline){
 fail(c.format==='pgcpu1-acquisition-design-v1-proposal'&&c.status==='REQUIRES_EXACT_OWNER_METHOD_APPROVAL'&&c.scope==='design-and-offline-consistency-only','FORMAT');
 fail(['executable','implementationAuthorized','compilationAuthorized','nativeExecutionAuthorized','fittingAuthorized','automaticRetry','stage8Complete'].every(k=>c[k]===false)&&c.attemptsAuthorized===0,'NO_AUTHORIZATION');
 assert.deepEqual(c.unchangedAcceptance,baseline.unchangedAcceptance,'Frozen acceptance changed');
 fail(c.limits.cleanupMs===5000&&c.limits.cutoffResetsAllowed===0&&c.limits.unresolvedAllowed===0&&c.limits.nativeEvents===8192&&c.limits.nativeBytes===8388608&&c.limits.images===1024,'LIMITS');
 fail(c.architecture.separateObserverAndLauncher===true&&c.architecture.observerSelfJobActiveLimit===1&&!c.architecture.reuseFrozenBrokerBinaryAsExtendedLauncher,'SEPARATE_LAUNCHER');
 fail(c.rootAcquisition.planAcknowledgedBeforeCreate===true&&c.rootAcquisition.createSuspended===true&&c.rootAcquisition.creationTimeJobAssociation==='PROC_THREAD_ATTRIBUTE_JOB_LIST; capability-qualified or refuse'&&c.rootAcquisition.assignOnlyAfterCreateFallbackAllowed===false&&c.rootAcquisition.processAndThreadHandlesRetained===true,'ROOT_OWNERSHIP');
 fail(c.rootAcquisition.breakawayAllowed===false&&c.rootAcquisition.silentBreakawayAllowed===false&&c.rootAcquisition.imageIdentityHeldAndRechecked===true,'NO_ESCAPE');
 fail(c.rootAcquisition.dllEnumerationBeforeResumeRequired===false&&c.rootAcquisition.newProcessBaselineKind==='held-executable-plus-prearmed-lifetime-trace'&&c.rootAcquisition.allDllEventsRequiredAtSeal===true,'TRUTHFUL_BASELINE');
 fail(c.protocol.observerAcknowledgementIsLiveCompleteness===false&&c.protocol.resumeAtMostOnce===true&&c.protocol.originalDeadlinesPreserved===true,'PENDING_ONLY');
 fail(c.launchGraph.postgresServer.parentSlot==='pgctl-start'&&c.launchGraph.postgresServer.maxInstances===1&&c.launchGraph.retainStartupJobAfterPgCtlExit===true,'FUTURE_PARENT_SLOT');
 const d=c.launchGraph.postgresDescendants;fail(d.completeStrongBirthAncestryRequired===true&&d.sameContainmentDomainRequired===true&&d.creationBeforeParentDeathRequired===true&&d.unknownEdgeAction==='INVALID'&&d.jobNotificationsAreSoleEvidence===false&&d.unresolvedEventsAtSealAllowed===0,'DESCENDANT_PROOF');
 fail(c.eventEvidence.schemaMustBeQualifiedAndPinned===true&&c.eventEvidence.descendantBirthIdentityFromQualifiedSchema===true&&c.eventEvidence.pidLookupAfterExitAsIdentityFallback===false&&c.eventEvidence.pidAloneAsIdentity===false&&c.eventEvidence.quietIntervalIsCompleteness===false,'EVENT_IDENTITY');
 fail(['controller-stopped','consumer-EOF','consumer-closed','zero-loss','zero-unresolved-owned-lifetimes','schema-and-hash-valid','job-accounting-joined','before-original-cutoff'].every(k=>c.eventEvidence.completionRequires.includes(k)),'FINAL_COMPLETENESS');
 const e=c.emergency;fail(e.phase==='after-fixed-drain-under-original-cleanup-cutoff'&&e.plannedAttemptsPerCell===1&&e.normalBinaryRemainsPresent===true&&e.normalBinaryHashUnchanged===true&&e.originalFileUnavailable===false&&e.legacyOriginalUnavailableProjectionAllowed===false,'TRUTHFUL_EMERGENCY');
 fail(e.normalCapabilityRevoked===true&&e.deniedNormalRequestRecorded===true&&e.normalNativeStopInvocationsAfterFence===0&&e.copySha256MustEqualPinnedPgCtl===true&&e.copyAndDependenciesFrozenBeforeTraffic===true&&e.ownedClusterBirthAndMarkerRequired===true,'EMERGENCY_OWNERSHIP');
 fail(e.actualEmergencyChildBirthExitAndStatusRequired===true&&e.actualStoppedPidFileAbsentAndListenerAbsentRequired===true&&e.scopeOnlyOwnedDisposable===true&&e.retryForPassingEvidenceAllowed===false&&e.safetyActionsCannotRepairAcceptance===true&&c.launchGraph.safetyControl.onlyAfterInvalidation===true&&c.launchGraph.safetyControl.cannotRepairAcceptance===true,'FAILURE_PRESERVATION');
 return {designConsistent:true,executionAuthorized:false};
}
/** Abstract root transcript, not a native acquisition implementation. */
export function validateRootExample(t){
 const order=['DECLARED','PLAN_ARMED','CREATED_SUSPENDED_CONTAINED','IDENTITY_BOUND','OWNERSHIP_READY','RESUME_COMMITTED','EXIT_OBSERVED','TRACE_SEALED','VALIDATED'];
 fail(t.steps.length===order.length&&t.steps.every((s,i)=>s.state===order[i]&&Number.isFinite(s.at)&&(!i||s.at>=t.steps[i-1].at)),'STATE_ORDER');
 fail(t.jobAssociatedAtCreation&&t.killOnClose&&!t.breakaway&&t.heldHandleBirth===t.boundBirth&&t.pid>0&&t.actualImageSha256===t.pinnedImageSha256,'HELD_IDENTITY');
 fail(t.steps.filter(s=>s.state==='RESUME_COMMITTED').length===1&&t.steps.slice(0,-1).every(s=>s.complete===false&&s.nativePending===true),'NO_EARLY_SUCCESS');
 fail(t.loss===0&&t.unresolved===0&&t.schemaQualified&&t.consumerEof&&t.allDllEventsCovered&&t.steps.at(-1).at<t.cleanupCutoff&&t.cutoffChanges===0,'SEALED_GATE');
 return {validDesignExample:true,physicalEvidence:false};
}
export function validateDescendantExample(d){
 fail(d.declaredParentSlot==='pgctl-start'&&d.slotBoundToActualParent&&d.parentPid===d.actualParentPid&&d.parentBirth===d.actualParentBirth&&d.childBirth&&d.imagePinMatches&&d.sameJob&&!d.breakaway&&d.parentAliveAtBirth&&d.finalAncestryComplete&&d.schemaQualified,'DESCENDANT_JOIN');
 fail(d.heldOutOfOrderUntilSeal&&d.unresolvedAtSeal===0&&!d.jobNotificationOnly&&d.accountingMatches&&!d.accountingLimitViolation,'DESCENDANT_FINAL');return {validDesignExample:true,physicalEvidence:false};
}
export function validateEmergencyExample(e){
 fail(e.originalBeforeSha256===e.originalAfterSha256&&e.copySha256===e.originalBeforeSha256&&e.originalFilePresent&&!e.originalFileUnavailable&&!e.legacyV1Projection,'NO_FILE_FAILURE_FICTION');
 fail(e.phase==='after-drain'&&e.normalCapabilityFenced&&e.denialRecorded&&e.normalNativeCallsAfterFence===0&&e.attempts===1&&e.ownedBirthMatches&&e.ownerMarkerVerified&&e.childBirthExitVerified&&e.exitCode===0&&e.pidFileAbsent&&e.listenerAbsent&&e.completedAt<e.originalCutoff&&!e.cutoffReset,'EMERGENCY_ACTUAL');
 fail(!e.failedAttemptHidden&&!e.safetyActionMakesPassingEvidence,'NO_REPAIRED_PASS');return {validDesignExample:true,physicalEvidence:false};
}
