"use client";

import type { Dispatch } from "react";
import { memo, useMemo, useState } from "react";
import {
  BREAKER_COUNTABLE_FAILURES,
  getPoolCrossRegionHopInfo,
  M3A_POOL_LIMITS,
  M3B_BREAKER_LIMITS,
  REGION_LAB_LIMITS,
  REGIONS,
  SCALABLE_NODE_TYPES,
  type Region,
  type RegionLabCircuitBreaker,
  type RegionLabEdge,
  type RegionLabNode,
  type RegionLabProfile,
} from "@/lib/region-lab/contract";
import {
  getSaveRunBlockReason,
  inspectDeleteNodeImpact,
  type RegionLabCommand,
  type RegionLabEditorState,
} from "@/lib/region-lab/editor-model";

export interface RegionPropertiesPanelProps {
  state: RegionLabEditorState;
  dispatch: Dispatch<RegionLabCommand>;
  pendingDeleteNodeId: string | null;
  onPendingDeleteNodeIdChange: (nodeId: string | null) => void;
}

function readConstantMs(obj: Record<string, unknown>, key: string): number | null {
  const field = obj[key];
  if (
    field &&
    typeof field === "object" &&
    (field as Record<string, unknown>).kind === "constant" &&
    typeof (field as Record<string, unknown>).valueMs === "number"
  ) {
    return (field as Record<string, unknown>).valueMs as number;
  }
  return null;
}

function writeConstantMs(obj: Record<string, unknown>, key: string, valueMs: number): Record<string, unknown> {
  return {
    ...obj,
    [key]: { kind: "constant", valueMs },
  };
}

function RegionPropertiesPanelInner({
  state,
  dispatch,
  pendingDeleteNodeId,
  onPendingDeleteNodeIdChange,
}: RegionPropertiesPanelProps) {
  const { document: doc, viewState, diagnostics, lastNotice } = state;
  const { selection } = viewState;

  const selectedNode: RegionLabNode | null =
    selection?.kind === "node" ? doc.graph.nodes.find((n) => n.id === selection.id) ?? null : null;
  const selectedEdge: RegionLabEdge | null =
    selection?.kind === "edge" ? doc.graph.edges.find((e) => e.id === selection.id) ?? null : null;

  const activeProfile: RegionLabProfile | null = useMemo(() => {
    if (!selectedNode || selectedNode.type === "client") return null;
    return (
      doc.profiles.find(
        (p) => p.id === selectedNode.profileId && p.version === selectedNode.profileVersion,
      ) ?? null
    );
  }, [doc.profiles, selectedNode]);

  const sharingNodes = useMemo(() => {
    if (!activeProfile) return [];
    return doc.graph.nodes.filter(
      (n) =>
        n.type !== "client" &&
        n.profileId === activeProfile.id &&
        n.profileVersion === activeProfile.version,
    );
  }, [activeProfile, doc.graph.nodes]);

  const profileSyncKey = activeProfile
    ? `${selectedNode?.id ?? ""}:${activeProfile.id}:${activeProfile.version}:${JSON.stringify(activeProfile.properties)}`
    : "";

  const baseProfileJson = useMemo(
    () => (activeProfile ? JSON.stringify(activeProfile.properties, null, 2) : ""),
    [activeProfile],
  );

  // Explicit profile editor draft keyed by profileSyncKey (never applies onBlur, no setState-in-effect!)
  const [profileDraft, setProfileDraft] = useState<{
    key: string;
    text: string;
    error: string | null;
    dirty: boolean;
    forkPolicy: "this_node" | "all_sharing";
  } | null>(null);
  const [pendingRegionMove, setPendingRegionMove] = useState<{ nodeId: string; targetRegion: Region } | null>(null);

  const activeDraft = profileDraft && profileDraft.key === profileSyncKey ? profileDraft : null;
  const profileJsonText = activeDraft ? activeDraft.text : baseProfileJson;
  const profileJsonError = activeDraft ? activeDraft.error : null;
  const profileDirty = activeDraft ? activeDraft.dirty : false;
  const forkPolicy = activeDraft ? activeDraft.forkPolicy : "this_node";

  const setProfileJsonText = (text: string) => {
    setProfileDraft({
      key: profileSyncKey,
      text,
      error: null,
      dirty: true,
      forkPolicy,
    });
  };

  const setProfileJsonError = (error: string | null) => {
    setProfileDraft({
      key: profileSyncKey,
      text: profileJsonText,
      error,
      dirty: profileDirty,
      forkPolicy,
    });
  };

  const setForkPolicy = (nextPolicy: "this_node" | "all_sharing") => {
    setProfileDraft({
      key: profileSyncKey,
      text: profileJsonText,
      error: profileJsonError,
      dirty: profileDirty,
      forkPolicy: nextPolicy,
    });
  };

  const parsedProfileProps = useMemo<Record<string, unknown> | null>(() => {
    if (!profileJsonText.trim()) return null;
    try {
      const parsed = JSON.parse(profileJsonText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }, [profileJsonText]);

  const updateTypedProfileField = (updater: (prev: Record<string, unknown>) => Record<string, unknown>) => {
    const base = parsedProfileProps ?? (activeProfile ? { ...activeProfile.properties } : {});
    const next = updater(base);
    setProfileDraft({
      key: profileSyncKey,
      text: JSON.stringify(next, null, 2),
      error: null,
      dirty: true,
      forkPolicy,
    });
  };

  const applyProfileChanges = () => {
    if (!selectedNode || !activeProfile) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(profileJsonText);
    } catch (e) {
      setProfileJsonError(e instanceof Error ? e.message : "Invalid JSON syntax.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setProfileJsonError("Profile properties must be a JSON object.");
      return;
    }
    setProfileDraft(null);
    dispatch({
      type: "UPDATE_PROFILE_PROPERTIES",
      nodeId: selectedNode.id,
      properties: parsed as Record<string, unknown>,
      forkPolicy,
    });
  };

  const resetProfileDraft = () => {
    setProfileDraft(null);
  };

  const handleRegionSelectChange = (node: RegionLabNode, targetRegion: Region) => {
    if (node.region === targetRegion) return;
    const inOutageConflict =
      doc.outage &&
      doc.outage.affectedNodeIds.includes(node.id) &&
      doc.outage.region !== targetRegion;
    if (inOutageConflict) {
      setPendingRegionMove({ nodeId: node.id, targetRegion });
      return;
    }
    setPendingRegionMove(null);
    dispatch({ type: "MOVE_NODE_REGION", id: node.id, targetRegion });
  };

  const deleteImpact = useMemo(() => {
    if (!pendingDeleteNodeId) return null;
    return inspectDeleteNodeImpact(doc, pendingDeleteNodeId);
  }, [doc, pendingDeleteNodeId]);

  const saveBlockReason = getSaveRunBlockReason(state);
  const dbNodes = useMemo(() => doc.graph.nodes.filter((n) => n.type === "db"), [doc.graph.nodes]);
  const poolCount = useMemo(
    () => doc.graph.nodes.filter((n) => n.type === "connection_pool").length,
    [doc.graph.nodes],
  );
  const selectedPoolHopInfo = useMemo(
    () =>
      selectedNode?.type === "connection_pool"
        ? getPoolCrossRegionHopInfo(doc, selectedNode.id)
        : null,
    [doc, selectedNode],
  );

  const fromNode = selectedEdge ? doc.graph.nodes.find((n) => n.id === selectedEdge.from) : null;
  const toNode = selectedEdge ? doc.graph.nodes.find((n) => n.id === selectedEdge.to) : null;

  return (
    <section className="rl-panel rl-inspector" aria-label="Component and connection properties">
      <div className="rl-inspector-header">
        <h2>Inspector</h2>
        {selectedNode && <span className="rl-pill">{selectedNode.type}</span>}
        {selectedEdge && <span className="rl-pill">request edge</span>}
      </div>

      {lastNotice && (
        <div
          className={`rl-inline-notice rl-inline-notice-${lastNotice.kind}`}
          role={lastNotice.kind === "error" ? "alert" : "status"}
        >
          <span>
            {lastNotice.code && lastNotice.code !== "OK" ? <code>{lastNotice.code}</code> : null}{" "}
            {lastNotice.message}
          </span>
          <button
            type="button"
            className="rl-btn-compact"
            onClick={() => dispatch({ type: "CLEAR_NOTICE" })}
            aria-label="Dismiss notice"
          >
            ×
          </button>
        </div>
      )}

      {saveBlockReason && (
        <div className="rl-inline-notice rl-inline-notice-warn" role="status">
          <strong>Save/Run blocked:</strong> {saveBlockReason}
        </div>
      )}

      {diagnostics.length > 0 && (
        <div className="rl-diagnostics" role="alert">
          <strong>Validation issues ({diagnostics.length})</strong>
          <ul>
            {diagnostics.slice(0, 6).map((d, idx) => (
              <li key={`${d.code}:${d.path}:${idx}`}>
                <code>{d.code}</code> ({d.path}): {d.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Always-available keyboard-accessible deployment selector */}
      <label>
        Deployment
        <select
          value={selectedNode?.id ?? ""}
          onChange={(e) => {
            const val = e.target.value;
            dispatch({
              type: "SET_SELECTION",
              selection: val ? { kind: "node", id: val } : null,
            });
          }}
        >
          <option value="">Choose a component</option>
          {doc.graph.nodes.map((n) => (
            <option value={n.id} key={n.id}>
              {n.label} · {n.region} ({n.type})
            </option>
          ))}
        </select>
      </label>

      {/* Safe delete confirmation banner (from button or keyboard Delete) */}
      {deleteImpact && (
        <div className="rl-confirm-box" role="alertdialog" aria-label="Delete component impact">
          <h4>Delete component impact</h4>
          {deleteImpact.blocked ? (
            <>
              <p>{deleteImpact.blockerReason}</p>
              <div className="rl-actions">
                <button type="button" onClick={() => onPendingDeleteNodeIdChange(null)}>
                  Close
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Deleting <code>{deleteImpact.nodeId}</code> will atomically remove{" "}
                <strong>{deleteImpact.affectedEdgeIds.length}</strong> request edge(s)
                {deleteImpact.affectedRouteKeys.length > 0
                  ? `, update ${deleteImpact.affectedRouteKeys.length} route(s)`
                  : ""}
                {deleteImpact.affectedReplicaIds.length > 0
                  ? `, detach ${deleteImpact.affectedReplicaIds.length} replica(s)`
                  : ""}
                {deleteImpact.affectedOutage ? ", and update the outage plan" : ""}. This can be undone in one step.
              </p>
              <div className="rl-actions">
                <button
                  type="button"
                  className="rl-btn-danger"
                  onClick={() => {
                    dispatch({
                      type: "DELETE_NODE",
                      id: deleteImpact.nodeId,
                      repairMode: "atomic_cascade",
                    });
                    onPendingDeleteNodeIdChange(null);
                  }}
                >
                  Confirm delete
                </button>
                <button type="button" onClick={() => onPendingDeleteNodeIdChange(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* NODE INSPECTOR */}
      {selectedNode && (
        <div className="rl-inspector-section">
          <div className="rl-meta-row">
            <code>{selectedNode.id}</code>
            <span>
              ({selectedNode.x}, {selectedNode.y})
            </span>
          </div>

          <label>
            Label
            <input
              type="text"
              maxLength={80}
              value={selectedNode.label}
              onChange={(e) =>
                dispatch({
                  type: "UPDATE_NODE_META",
                  id: selectedNode.id,
                  patch: { label: e.target.value },
                })
              }
            />
            <small className="rl-field-help">Visual label only — does not alter simulation results.</small>
          </label>

          <label>
            Region
            <select
              value={selectedNode.region}
              disabled={selectedNode.type === "client"}
              onChange={(e) => handleRegionSelectChange(selectedNode, e.target.value as Region)}
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                  {doc.regions.includes(r) ? "" : " (activate region)"}
                </option>
              ))}
            </select>
            {selectedNode.type === "client" && (
              <small className="rl-field-help">Client nodes are pinned to their origin region.</small>
            )}
          </label>

          {pendingRegionMove && pendingRegionMove.nodeId === selectedNode.id && (
            <div className="rl-confirm-box" role="alertdialog" aria-label="Outage region conflict">
              <p>
                <strong>{selectedNode.label}</strong> is targeted by the {doc.outage?.region} outage. Moving it to{" "}
                <strong>{pendingRegionMove.targetRegion}</strong> will remove it from the outage plan.
              </p>
              <div className="rl-actions">
                <button
                  type="button"
                  className="rl-primary"
                  onClick={() => {
                    dispatch({
                      type: "MOVE_NODE_REGION",
                      id: selectedNode.id,
                      targetRegion: pendingRegionMove.targetRegion,
                      atomicRepair: "remove_from_outage",
                    });
                    setPendingRegionMove(null);
                  }}
                >
                  Move &amp; remove from outage
                </button>
                <button type="button" onClick={() => setPendingRegionMove(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {selectedNode.type !== "client" &&
            (SCALABLE_NODE_TYPES.has(selectedNode.type) ? (
              <label>
                Replicas
                <input
                  type="number"
                  min={1}
                  max={REGION_LAB_LIMITS.maxReplicas}
                  value={selectedNode.replicas ?? 1}
                  onChange={(e) =>
                    dispatch({
                      type: "UPDATE_NODE_META",
                      id: selectedNode.id,
                      patch: { replicas: Number(e.target.value) },
                    })
                  }
                />
              </label>
            ) : (
              <p className="rl-caption">
                Single resource (fixed at 1 replica
                {selectedNode.type === "connection_pool" ? " — bound connection pool" : ""}).
              </p>
            ))}

          {selectedNode.type === "connection_pool" && (
            <>
              <label>
                Target primary database
                <select
                  value={selectedNode.targetDbNodeId}
                  onChange={(e) =>
                    dispatch({
                      type: "UPDATE_NODE_META",
                      id: selectedNode.id,
                      patch: { targetDbNodeId: e.target.value },
                    })
                  }
                >
                  {dbNodes.map((db) => (
                    <option key={db.id} value={db.id}>
                      {db.label} ({db.region})
                    </option>
                  ))}
                </select>
              </label>
              {selectedPoolHopInfo?.hasCrossRegionHop && (
                <div className="rl-inline-notice rl-inline-notice-info" role="status">
                  <code>CROSS_REGION_POOL_HOP</code> This pool sits in a different region from{" "}
                  {selectedPoolHopInfo.callerRegions.length > 0
                    ? `caller region(s) (${selectedPoolHopInfo.callerRegions.join(", ")})`
                    : ""}
                  {selectedPoolHopInfo.callerRegions.length > 0 &&
                  selectedPoolHopInfo.dbRegion &&
                  selectedPoolHopInfo.dbRegion !== selectedNode.region
                    ? " and "
                    : ""}
                  {selectedPoolHopInfo.dbRegion && selectedPoolHopInfo.dbRegion !== selectedNode.region
                    ? `target DB (${selectedPoolHopInfo.dbRegion})`
                    : ""}
                  . Directed regional network hops are charged on each segment (non-blocking).
                </div>
              )}
            </>
          )}

          {selectedNode.type === "replica" && (
            <label>
              Primary database
              <select
                value={selectedNode.primaryNodeId ?? ""}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_NODE_META",
                    id: selectedNode.id,
                    patch: { primaryNodeId: e.target.value },
                  })
                }
              >
                {dbNodes.map((db) => (
                  <option key={db.id} value={db.id}>
                    {db.label} ({db.region})
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="rl-actions">
            <button
              type="button"
              disabled={
                selectedNode.type === "client" ||
                selectedNode.type === "db" ||
                doc.graph.nodes.length >= REGION_LAB_LIMITS.maxNodes ||
                (selectedNode.type === "connection_pool" && poolCount >= M3A_POOL_LIMITS.maxPools)
              }
              onClick={() => dispatch({ type: "DUPLICATE_NODE", id: selectedNode.id })}
            >
              Duplicate
            </button>
            <button
              type="button"
              className="rl-btn-danger"
              onClick={() => onPendingDeleteNodeIdChange(selectedNode.id)}
            >
              Delete component
            </button>
          </div>

          {/* PROFILE EDITOR (No onBlur commits!) */}
          {activeProfile && (
            <div className="rl-profile-box">
              <div className="rl-inspector-header">
                <h3>Component profile</h3>
                <span className="rl-pill">
                  {activeProfile.origin} · v{activeProfile.version}
                </span>
              </div>
              <p className="rl-profile-meta">
                <code>
                  {activeProfile.id}@{activeProfile.version}
                </code>{" "}
                — {activeProfile.label}
                <br />
                <small>{activeProfile.provenance}</small>
              </p>

              {sharingNodes.length > 1 && (
                <p className="rl-profile-sharing">
                  Shared by <strong>{sharingNodes.length}</strong> components:{" "}
                  {sharingNodes.map((n) => n.label).join(", ")}.
                </p>
              )}

              {(activeProfile.origin === "reference" || activeProfile.origin === "measured") && (
                <p className="rl-profile-immutable">
                  Immutable <strong>{activeProfile.origin}</strong> profile — applying edits automatically forks a new{" "}
                  <code>custom</code> profile with provenance.
                </p>
              )}

              {/* Common typed numeric controls aligned with server component-input.ts bounds */}
              {parsedProfileProps && (
                <div className="rl-fields">
                  {typeof parsedProfileProps.serviceSlotsPerReplica === "number" && (
                    <label>
                      Slots / replica
                      <input
                        type="number"
                        min={1}
                        max={1024}
                        value={parsedProfileProps.serviceSlotsPerReplica}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            serviceSlotsPerReplica: Math.max(1, Math.min(1024, Math.round(Number(e.target.value) || 1))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.waitingCapacity === "number" && (
                    <label>
                      Waiting capacity
                      <input
                        type="number"
                        min={0}
                        max={selectedNode.type === "worker" ? 0 : 100000}
                        disabled={selectedNode.type === "worker"}
                        value={selectedNode.type === "worker" ? 0 : parsedProfileProps.waitingCapacity}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            waitingCapacity:
                              selectedNode.type === "worker"
                                ? 0
                                : Math.max(0, Math.min(100000, Math.round(Number(e.target.value) || 0))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "serviceTime") !== null && (
                    <label>
                      Service time (ms)
                      <input
                        type="number"
                        min={0.001}
                        max={60000}
                        step={0.5}
                        value={readConstantMs(parsedProfileProps, "serviceTime") ?? 0.001}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(
                              prev,
                              "serviceTime",
                              Math.max(0.001, Math.min(60000, Number(e.target.value) || 0.001)),
                            ),
                          )
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "readServiceTime") !== null && (
                    <label>
                      Read time (ms)
                      <input
                        type="number"
                        min={0.001}
                        max={60000}
                        step={0.5}
                        value={readConstantMs(parsedProfileProps, "readServiceTime") ?? 0.001}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(
                              prev,
                              "readServiceTime",
                              Math.max(0.001, Math.min(60000, Number(e.target.value) || 0.001)),
                            ),
                          )
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "writeServiceTime") !== null && (
                    <label>
                      Write time (ms)
                      <input
                        type="number"
                        min={0.001}
                        max={60000}
                        step={0.5}
                        value={readConstantMs(parsedProfileProps, "writeServiceTime") ?? 0.001}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(
                              prev,
                              "writeServiceTime",
                              Math.max(0.001, Math.min(60000, Number(e.target.value) || 0.001)),
                            ),
                          )
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.hitRatio === "number" && (
                    <label>
                      Cache hit ratio (0–1)
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={parsedProfileProps.hitRatio}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            hitRatio: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                          }))
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "hitTime") !== null && (
                    <label>
                      Hit time (ms)
                      <input
                        type="number"
                        min={0}
                        max={60000}
                        step={0.5}
                        value={readConstantMs(parsedProfileProps, "hitTime") ?? 0}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(prev, "hitTime", Math.max(0, Math.min(60000, Number(e.target.value) || 0))),
                          )
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "replicationApplyTime") !== null && (
                    <label>
                      Replication apply time (ms)
                      <input
                        type="number"
                        min={0}
                        max={60000}
                        step={1}
                        value={readConstantMs(parsedProfileProps, "replicationApplyTime") ?? 0}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(
                              prev,
                              "replicationApplyTime",
                              Math.max(0, Math.min(60000, Number(e.target.value) || 0)),
                            ),
                          )
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.maxDepthJobs === "number" && (
                    <label>
                      Max queue depth (jobs)
                      <input
                        type="number"
                        min={1}
                        max={1000000}
                        value={parsedProfileProps.maxDepthJobs}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            maxDepthJobs: Math.max(1, Math.min(1000000, Math.round(Number(e.target.value) || 1))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {readConstantMs(parsedProfileProps, "ackTime") !== null && (
                    <label>
                      Queue ack time (ms)
                      <input
                        type="number"
                        min={0}
                        max={60000}
                        step={0.5}
                        value={readConstantMs(parsedProfileProps, "ackTime") ?? 0}
                        onChange={(e) =>
                          updateTypedProfileField((prev) =>
                            writeConstantMs(prev, "ackTime", Math.max(0, Math.min(60000, Number(e.target.value) || 0))),
                          )
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.maxDeliveryAttempts === "number" && (
                    <label>
                      Max delivery attempts
                      <input
                        type="number"
                        min={1}
                        max={3}
                        value={parsedProfileProps.maxDeliveryAttempts}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            maxDeliveryAttempts: Math.max(1, Math.min(3, Math.round(Number(e.target.value) || 1))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.redeliveryDelayMs === "number" && (
                    <label>
                      Redelivery delay (ms)
                      <input
                        type="number"
                        min={1}
                        max={60000}
                        value={parsedProfileProps.redeliveryDelayMs}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            redeliveryDelayMs: Math.max(1, Math.min(60000, Math.round(Number(e.target.value) || 1))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.rateLimitRps === "number" && (
                    <label>
                      Rate limit (req/s)
                      <input
                        type="number"
                        min={0.001}
                        max={1000000}
                        step={1}
                        value={parsedProfileProps.rateLimitRps}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            rateLimitRps: Math.max(0.001, Math.min(1000000, Number(e.target.value) || 0.001)),
                          }))
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.rateLimitBurstRequests === "number" && (
                    <label>
                      Rate limit burst (req)
                      <input
                        type="number"
                        min={1}
                        max={1000000}
                        value={parsedProfileProps.rateLimitBurstRequests}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            rateLimitBurstRequests: Math.max(1, Math.min(1000000, Math.round(Number(e.target.value) || 1))),
                          }))
                        }
                      />
                    </label>
                  )}

                  {typeof parsedProfileProps.aggregateBandwidthMbps === "number" && (
                    <label>
                      Aggregate bandwidth (Mbps)
                      <input
                        type="number"
                        min={0.001}
                        max={1000000}
                        step={1}
                        value={parsedProfileProps.aggregateBandwidthMbps}
                        onChange={(e) =>
                          updateTypedProfileField((prev) => ({
                            ...prev,
                            aggregateBandwidthMbps: Math.max(0.001, Math.min(1000000, Number(e.target.value) || 0.001)),
                          }))
                        }
                      />
                    </label>
                  )}

                  {selectedNode.type === "connection_pool" &&
                    typeof parsedProfileProps.maxConnections === "number" && (
                      <label>
                        Max connections (1–{M3A_POOL_LIMITS.maxConnections})
                        <input
                          type="number"
                          min={1}
                          max={M3A_POOL_LIMITS.maxConnections}
                          value={parsedProfileProps.maxConnections}
                          onChange={(e) =>
                            updateTypedProfileField((prev) => {
                              const nextMax = Math.max(
                                1,
                                Math.min(M3A_POOL_LIMITS.maxConnections, Math.round(Number(e.target.value) || 1)),
                              );
                              const prevInit =
                                typeof prev.initialReadyConnections === "number" ? prev.initialReadyConnections : 0;
                              return {
                                ...prev,
                                maxConnections: nextMax,
                                initialReadyConnections: Math.min(prevInit, nextMax),
                              };
                            })
                          }
                        />
                      </label>
                    )}

                  {selectedNode.type === "connection_pool" &&
                    typeof parsedProfileProps.initialReadyConnections === "number" && (
                      <label>
                        Initial ready connections (0–
                        {typeof parsedProfileProps.maxConnections === "number"
                          ? parsedProfileProps.maxConnections
                          : M3A_POOL_LIMITS.maxConnections}
                        )
                        <input
                          type="number"
                          min={0}
                          max={
                            typeof parsedProfileProps.maxConnections === "number"
                              ? parsedProfileProps.maxConnections
                              : M3A_POOL_LIMITS.maxConnections
                          }
                          value={parsedProfileProps.initialReadyConnections}
                          onChange={(e) =>
                            updateTypedProfileField((prev) => {
                              const cap =
                                typeof prev.maxConnections === "number"
                                  ? prev.maxConnections
                                  : M3A_POOL_LIMITS.maxConnections;
                              return {
                                ...prev,
                                initialReadyConnections: Math.max(0, Math.min(cap, Math.round(Number(e.target.value) || 0))),
                              };
                            })
                          }
                        />
                      </label>
                    )}

                  {selectedNode.type === "connection_pool" &&
                    typeof parsedProfileProps.maxWaitingRequests === "number" && (
                      <label>
                        Max waiting requests (0–{M3A_POOL_LIMITS.maxWaitingRequests})
                        <input
                          type="number"
                          min={0}
                          max={M3A_POOL_LIMITS.maxWaitingRequests}
                          value={parsedProfileProps.maxWaitingRequests}
                          onChange={(e) =>
                            updateTypedProfileField((prev) => ({
                              ...prev,
                              maxWaitingRequests: Math.max(
                                0,
                                Math.min(M3A_POOL_LIMITS.maxWaitingRequests, Math.round(Number(e.target.value) || 0)),
                              ),
                            }))
                          }
                        />
                        <small className="rl-field-help">0 fails fast with POOL_QUEUE_FULL when no ready connection exists.</small>
                      </label>
                    )}

                  {selectedNode.type === "connection_pool" &&
                    typeof parsedProfileProps.acquireTimeoutMs === "number" && (
                      <label>
                        Acquire timeout (ms, {M3A_POOL_LIMITS.minAcquireTimeoutMs}–{M3A_POOL_LIMITS.maxAcquireTimeoutMs})
                        <input
                          type="number"
                          min={M3A_POOL_LIMITS.minAcquireTimeoutMs}
                          max={M3A_POOL_LIMITS.maxAcquireTimeoutMs}
                          value={parsedProfileProps.acquireTimeoutMs}
                          onChange={(e) =>
                            updateTypedProfileField((prev) => ({
                              ...prev,
                              acquireTimeoutMs: Math.max(
                                M3A_POOL_LIMITS.minAcquireTimeoutMs,
                                Math.min(
                                  M3A_POOL_LIMITS.maxAcquireTimeoutMs,
                                  Math.round(Number(e.target.value) || M3A_POOL_LIMITS.minAcquireTimeoutMs),
                                ),
                              ),
                            }))
                          }
                        />
                      </label>
                    )}

                  {selectedNode.type === "connection_pool" &&
                    readConstantMs(parsedProfileProps, "connectionSetupTime") !== null && (
                      <label>
                        Connection setup time (ms)
                        <input
                          type="number"
                          min={0}
                          max={60000}
                          step={1}
                          value={readConstantMs(parsedProfileProps, "connectionSetupTime") ?? 0}
                          onChange={(e) =>
                            updateTypedProfileField((prev) =>
                              writeConstantMs(
                                prev,
                                "connectionSetupTime",
                                Math.max(0, Math.min(60000, Number(e.target.value) || 0)),
                              ),
                            )
                          }
                        />
                      </label>
                    )}

                  {selectedNode.type === "connection_pool" && "idleEvictionMs" in parsedProfileProps && (
                    <div className="rl-pool-eviction">
                      <label className="rl-check">
                        <input
                          type="checkbox"
                          checked={typeof parsedProfileProps.idleEvictionMs === "number"}
                          onChange={(e) =>
                            updateTypedProfileField((prev) => ({
                              ...prev,
                              idleEvictionMs: e.target.checked ? 30000 : null,
                            }))
                          }
                        />
                        Enable idle eviction
                      </label>
                      {typeof parsedProfileProps.idleEvictionMs === "number" && (
                        <label>
                          Idle eviction (ms, {M3A_POOL_LIMITS.minIdleEvictionMs}–{M3A_POOL_LIMITS.maxIdleEvictionMs})
                          <input
                            type="number"
                            min={M3A_POOL_LIMITS.minIdleEvictionMs}
                            max={M3A_POOL_LIMITS.maxIdleEvictionMs}
                            step={500}
                            value={parsedProfileProps.idleEvictionMs}
                            onChange={(e) =>
                              updateTypedProfileField((prev) => ({
                                ...prev,
                                idleEvictionMs: Math.max(
                                  M3A_POOL_LIMITS.minIdleEvictionMs,
                                  Math.min(
                                    M3A_POOL_LIMITS.maxIdleEvictionMs,
                                    Math.round(Number(e.target.value) || M3A_POOL_LIMITS.minIdleEvictionMs),
                                  ),
                                ),
                              }))
                            }
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {sharingNodes.length > 1 && (
                <label>
                  Fork / update scope
                  <select
                    value={forkPolicy}
                    onChange={(e) => setForkPolicy(e.target.value as "this_node" | "all_sharing")}
                  >
                    <option value="this_node">Fork for this component only ({selectedNode.label})</option>
                    <option value="all_sharing">
                      {activeProfile.origin === "custom"
                        ? `Update shared custom profile for all ${sharingNodes.length} components`
                        : `Fork new custom profile for all ${sharingNodes.length} components`}
                    </option>
                  </select>
                </label>
              )}

              <label>
                Service properties (JSON)
                <textarea
                  className="rl-code"
                  spellCheck={false}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
                  value={profileJsonText}
                  onChange={(e) => {
                    setProfileJsonText(e.target.value);
                  }}
                />
              </label>

              {profileJsonError && (
                <p className="rl-inline-notice rl-inline-notice-error" role="alert">
                  {profileJsonError}
                </p>
              )}

              <div className="rl-actions">
                <button
                  type="button"
                  className="rl-primary"
                  disabled={!profileDirty}
                  onClick={applyProfileChanges}
                >
                  Apply properties
                </button>
                <button type="button" disabled={!profileDirty} onClick={resetProfileDraft}>
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* EDGE INSPECTOR */}
      {selectedEdge && (
        <div className="rl-inspector-section">
          <div className="rl-meta-row">
            <code>{selectedEdge.id}</code>
            <span>
              {fromNode?.label ?? selectedEdge.from} → {toNode?.label ?? selectedEdge.to}
            </span>
          </div>

          <div className="rl-fields">
            <label>
              Mode
              <select
                value={selectedEdge.mode}
                disabled={fromNode?.type === "connection_pool" || toNode?.type === "connection_pool"}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_EDGE",
                    id: selectedEdge.id,
                    patch: { mode: e.target.value as "sync" | "async" },
                  })
                }
              >
                <option value="sync">Sync</option>
                <option value="async" disabled={toNode?.type !== "queue"}>
                  Async {toNode?.type !== "queue" ? "(queue target only)" : ""}
                </option>
              </select>
            </label>

            <label>
              Dispatch
              <select
                value={selectedEdge.dispatch}
                disabled={fromNode?.type === "connection_pool"}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_EDGE",
                    id: selectedEdge.id,
                    patch: { dispatch: e.target.value as "all" | "weighted_one" },
                  })
                }
              >
                <option value="all">All matching</option>
                <option value="weighted_one">Weighted one</option>
              </select>
            </label>
          </div>

          {selectedEdge.dispatch === "weighted_one" && (
            <label>
              Weight (1–10,000 bps)
              <input
                type="number"
                min={1}
                max={10000}
                step={1}
                value={selectedEdge.weight}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_EDGE",
                    id: selectedEdge.id,
                    patch: { weight: Math.max(1, Math.min(10000, Math.round(Number(e.target.value) || 1))) },
                  })
                }
              />
            </label>
          )}

          <fieldset className="rl-route">
            <legend>Operations</legend>
            {doc.workload.operations.map((op) => {
              const checked = selectedEdge.operationIds.includes(op.id);
              return (
                <label className="rl-check" key={op.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={checked && selectedEdge.operationIds.length <= 1}
                    onChange={(e) => {
                      const nextOps = e.target.checked
                        ? [...selectedEdge.operationIds, op.id]
                        : selectedEdge.operationIds.filter((id) => id !== op.id);
                      if (nextOps.length > 0) {
                        dispatch({
                          type: "UPDATE_EDGE",
                          id: selectedEdge.id,
                          patch: { operationIds: nextOps },
                        });
                      }
                    }}
                  />
                  {op.label} ({op.kind})
                </label>
              );
            })}
          </fieldset>

          {/* M3b Circuit Breakers (edge-scoped policy) */}
          <div className="rl-profile-box" aria-label="Edge circuit breakers">
            <div className="rl-inspector-header">
              <h3>Circuit breakers (M3b)</h3>
              {doc.schemaVersion === 2 && (
                <span className="rl-pill">
                  {(doc.extensions?.circuitBreakers ?? []).length}/{M3B_BREAKER_LIMITS.maxBreakers}
                </span>
              )}
            </div>
            {doc.schemaVersion !== 2 ? (
              <>
                <p className="rl-caption">
                  Circuit breakers require <code>schemaVersion 2</code>. Upgrade the draft to attach edge circuit breakers.
                </p>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "UPGRADE_TO_V2" })}
                >
                  Upgrade draft to V2
                </button>
              </>
            ) : selectedEdge.mode !== "sync" ||
              (fromNode?.type === "queue" && toNode?.type === "worker") ? (
              <p className="rl-caption">
                Circuit breakers can only attach to synchronous edges (not async queue edges or queue → worker edges).
              </p>
            ) : (
              (() => {
                const allBreakers: RegionLabCircuitBreaker[] =
                  doc.extensions?.circuitBreakers ?? [];
                const edgeBreakers = allBreakers.filter(
                  (b) => b.scope.edgeId === selectedEdge.id,
                );
                const coveredOps = new Set(
                  edgeBreakers.flatMap((b) => b.scope.operationIds),
                );
                const hasUncoveredOp = selectedEdge.operationIds.some(
                  (op) => !coveredOps.has(op),
                );
                const atBreakerLimit =
                  allBreakers.length >= M3B_BREAKER_LIMITS.maxBreakers;
                return (
                  <>
                    <div className="rl-actions">
                      <button
                        type="button"
                        disabled={!hasUncoveredOp || atBreakerLimit}
                        onClick={() =>
                          dispatch({
                            type: "ADD_CIRCUIT_BREAKER",
                            edgeId: selectedEdge.id,
                          })
                        }
                      >
                        Add circuit breaker
                      </button>
                    </div>
                    {!hasUncoveredOp && edgeBreakers.length > 0 && (
                      <p className="rl-caption">
                        All operations on this edge are covered. Uncheck an operation on an existing breaker to split policies.
                      </p>
                    )}
                    {edgeBreakers.map((breaker) => {
                      const siblingOps = new Set(
                        edgeBreakers
                          .filter((other) => other.id !== breaker.id)
                          .flatMap((other) => other.scope.operationIds),
                      );
                      return (
                        <div className="rl-breaker-card" key={breaker.id}>
                          <div className="rl-breaker-header">
                            <code>{breaker.id}</code>
                            <label className="rl-check">
                              <input
                                type="checkbox"
                                checked={breaker.enabled}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: { enabled: e.target.checked },
                                  })
                                }
                              />
                              Enabled
                            </label>
                          </div>

                          <label>
                            Label (visual only)
                            <input
                              type="text"
                              maxLength={80}
                              value={breaker.label}
                              onChange={(e) =>
                                dispatch({
                                  type: "UPDATE_CIRCUIT_BREAKER",
                                  id: breaker.id,
                                  patch: { label: e.target.value },
                                })
                              }
                            />
                          </label>

                          <div className="rl-fields">
                            <label>
                              Window (ms, {M3B_BREAKER_LIMITS.minWindowMs}–{M3B_BREAKER_LIMITS.maxWindowMs})
                              <input
                                type="number"
                                min={M3B_BREAKER_LIMITS.minWindowMs}
                                max={M3B_BREAKER_LIMITS.maxWindowMs}
                                step={500}
                                value={breaker.windowMs}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      windowMs: Math.max(
                                        M3B_BREAKER_LIMITS.minWindowMs,
                                        Math.min(
                                          M3B_BREAKER_LIMITS.maxWindowMs,
                                          Math.round(Number(e.target.value) || M3B_BREAKER_LIMITS.minWindowMs),
                                        ),
                                      ),
                                    },
                                  })
                                }
                              />
                            </label>
                            <label>
                              Min samples ({M3B_BREAKER_LIMITS.minSamples}–{M3B_BREAKER_LIMITS.maxSamples})
                              <input
                                type="number"
                                min={M3B_BREAKER_LIMITS.minSamples}
                                max={M3B_BREAKER_LIMITS.maxSamples}
                                step={1}
                                value={breaker.minimumSamples}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      minimumSamples: Math.max(
                                        M3B_BREAKER_LIMITS.minSamples,
                                        Math.min(
                                          M3B_BREAKER_LIMITS.maxSamples,
                                          Math.round(Number(e.target.value) || M3B_BREAKER_LIMITS.minSamples),
                                        ),
                                      ),
                                    },
                                  })
                                }
                              />
                            </label>
                            <label>
                              Failure threshold (0.01–1.0)
                              <input
                                type="number"
                                min={M3B_BREAKER_LIMITS.minFailureRateThreshold}
                                max={M3B_BREAKER_LIMITS.maxFailureRateThreshold}
                                step={0.05}
                                value={breaker.failureRateThreshold}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      failureRateThreshold: Math.max(
                                        M3B_BREAKER_LIMITS.minFailureRateThreshold,
                                        Math.min(
                                          M3B_BREAKER_LIMITS.maxFailureRateThreshold,
                                          Number(e.target.value) || M3B_BREAKER_LIMITS.minFailureRateThreshold,
                                        ),
                                      ),
                                    },
                                  })
                                }
                              />
                            </label>
                            <label>
                              Open duration (ms, {M3B_BREAKER_LIMITS.minOpenDurationMs}–{M3B_BREAKER_LIMITS.maxOpenDurationMs})
                              <input
                                type="number"
                                min={M3B_BREAKER_LIMITS.minOpenDurationMs}
                                max={M3B_BREAKER_LIMITS.maxOpenDurationMs}
                                step={500}
                                value={breaker.openDurationMs}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      openDurationMs: Math.max(
                                        M3B_BREAKER_LIMITS.minOpenDurationMs,
                                        Math.min(
                                          M3B_BREAKER_LIMITS.maxOpenDurationMs,
                                          Math.round(Number(e.target.value) || M3B_BREAKER_LIMITS.minOpenDurationMs),
                                        ),
                                      ),
                                    },
                                  })
                                }
                              />
                            </label>
                            <label>
                              Half-open max probes (1–{M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes})
                              <input
                                type="number"
                                min={M3B_BREAKER_LIMITS.minHalfOpenMaxProbes}
                                max={M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes}
                                step={1}
                                value={breaker.halfOpenMaxProbes}
                                onChange={(e) => {
                                  const nextMax = Math.max(
                                    M3B_BREAKER_LIMITS.minHalfOpenMaxProbes,
                                    Math.min(
                                      M3B_BREAKER_LIMITS.maxHalfOpenMaxProbes,
                                      Math.round(Number(e.target.value) || 1),
                                    ),
                                  );
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      halfOpenMaxProbes: nextMax,
                                      halfOpenSuccessesToClose: Math.min(
                                        breaker.halfOpenSuccessesToClose,
                                        nextMax,
                                      ),
                                    },
                                  });
                                }}
                              />
                            </label>
                            <label>
                              Successes to close (1–{breaker.halfOpenMaxProbes})
                              <input
                                type="number"
                                min={1}
                                max={breaker.halfOpenMaxProbes}
                                step={1}
                                value={breaker.halfOpenSuccessesToClose}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_CIRCUIT_BREAKER",
                                    id: breaker.id,
                                    patch: {
                                      halfOpenSuccessesToClose: Math.max(
                                        1,
                                        Math.min(
                                          breaker.halfOpenMaxProbes,
                                          Math.round(Number(e.target.value) || 1),
                                        ),
                                      ),
                                    },
                                  })
                                }
                              />
                            </label>
                          </div>

                          <fieldset className="rl-route">
                            <legend>Scoped operations</legend>
                            <div className="rl-breaker-checks">
                              {selectedEdge.operationIds.map((opId) => {
                                const checked = breaker.scope.operationIds.includes(opId);
                                const takenByOther = siblingOps.has(opId);
                                return (
                                  <label className="rl-check" key={opId}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={
                                        takenByOther ||
                                        (checked && breaker.scope.operationIds.length <= 1)
                                      }
                                      onChange={(e) => {
                                        const nextOps = e.target.checked
                                          ? [...breaker.scope.operationIds, opId]
                                          : breaker.scope.operationIds.filter((x) => x !== opId);
                                        if (nextOps.length > 0) {
                                          dispatch({
                                            type: "UPDATE_CIRCUIT_BREAKER",
                                            id: breaker.id,
                                            patch: { operationIds: nextOps },
                                          });
                                        }
                                      }}
                                    />
                                    {opId}
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>

                          <fieldset className="rl-route">
                            <legend>Counted failures (CIRCUIT_OPEN excluded)</legend>
                            <div className="rl-breaker-checks">
                              {BREAKER_COUNTABLE_FAILURES.map((reason) => {
                                const checked = breaker.countedFailures.includes(reason);
                                return (
                                  <label className="rl-check" key={reason}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={checked && breaker.countedFailures.length <= 1}
                                      onChange={(e) => {
                                        const nextReasons = e.target.checked
                                          ? [...breaker.countedFailures, reason]
                                          : breaker.countedFailures.filter((r) => r !== reason);
                                        if (nextReasons.length > 0) {
                                          dispatch({
                                            type: "UPDATE_CIRCUIT_BREAKER",
                                            id: breaker.id,
                                            patch: { countedFailures: nextReasons },
                                          });
                                        }
                                      }}
                                    />
                                    {reason}
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>

                          <div className="rl-actions">
                            <button
                              type="button"
                              className="rl-btn-danger"
                              onClick={() =>
                                dispatch({
                                  type: "REMOVE_CIRCUIT_BREAKER",
                                  id: breaker.id,
                                })
                              }
                            >
                              Remove breaker
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                );
              })()
            )}
          </div>

          <div className="rl-actions">
            <button
              type="button"
              className="rl-btn-danger"
              onClick={() => dispatch({ type: "DISCONNECT_EDGE", id: selectedEdge.id })}
            >
              Disconnect edge
            </button>
          </div>
        </div>
      )}

      {!selectedNode && !selectedEdge && (
        <p className="rl-caption">
          Select a component or request edge on the canvas (or from the Deployment dropdown above) to inspect and edit
          its properties.
        </p>
      )}
    </section>
  );
}

export const RegionPropertiesPanel = memo(RegionPropertiesPanelInner);
