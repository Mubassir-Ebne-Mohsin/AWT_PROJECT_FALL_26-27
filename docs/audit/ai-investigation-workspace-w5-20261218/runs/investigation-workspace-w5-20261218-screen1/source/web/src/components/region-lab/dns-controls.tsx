"use client";
import { useEffect, useState } from "react";
import {
  defaultDns,
  type DnsConfig,
  type DnsCohort,
} from "@/lib/region-lab/dns-contract";
import {
  validateRegionLabScenario,
  type RegionLabScenario,
} from "@/lib/region-lab/contract";
import type { RegionLabCommand } from "@/lib/region-lab/editor-model";
const fields = [
  ["authoritativeHealthCheckMs", "Health check interval (ms)", 500, 60000],
  ["unhealthyThreshold", "Consecutive failed checks", 1, 10],
  ["healthyThreshold", "Consecutive healthy checks", 1, 10],
  ["answerTtlMs", "Authoritative answer TTL (ms)", 1000, 300000],
] as const;
export function DnsControls({
  scenario,
  onCommand,
  onPendingEdit,
}: {
  scenario: RegionLabScenario;
  onCommand: (c: RegionLabCommand) => void;
  onPendingEdit?: (serialized:string)=>void;
}) {
  const ids = new Set([
    ...scenario.graph.nodes.map((n) => n.id),
    ...scenario.graph.edges.map((e) => e.id),
    ...(scenario.schemaVersion === 2
      ? (scenario.extensions?.autoscaleControllers?.map((a) => a.id) ?? [])
      : []),
  ]);
  const [draft, setDraft] = useState<DnsConfig>(() =>
    structuredClone(
      scenario.schemaVersion === 2 && scenario.extensions?.dnsFailover
        ? scenario.extensions.dnsFailover
        : defaultDns(scenario.regions, ids),
    ),
  );
  const [baseline]=useState(()=>JSON.stringify(draft));
  const serialized=JSON.stringify(draft), hasPending=serialized!==baseline;
  useEffect(()=>{onPendingEdit?.(hasPending?serialized:"");return()=>onPendingEdit?.("");},[hasPending,serialized,onPendingEdit]);
  if (scenario.schemaVersion !== 2)
    return (
      <section className="rl-panel">
        <h2>DNS resolver policy</h2>
        <p>Upgrade to V2 to configure modeled resolver cohorts.</p>
      </section>
    );
  const check = validateRegionLabScenario({
    ...scenario,
    extensions: { ...scenario.extensions, dnsFailover: draft },
  });
  const update = (patch: Partial<DnsConfig>) =>
    setDraft((s) => ({ ...s, ...patch }));
  const cohort = (i: number, patch: Partial<DnsCohort>) =>
    setDraft((s) => ({
      ...s,
      cohorts: s.cohorts.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    }));
  const add = (region: DnsCohort["region"]) => {
    const list = draft.cohorts.filter((c) => c.region === region);
    if (list.length >= 6) return;
    let id = "dns_" + region.replaceAll("-", "_");
    const all = new Set([...ids, ...draft.cohorts.map((c) => c.id)]);
    while (all.has(id)) id += "_x";
    const entries = [
      ...draft.cohorts,
      {
        id,
        region,
        shareBps: 10000,
        initialCacheState: "warm" as const,
        initialRemainingTtlMs: draft.answerTtlMs,
        ttlClampMinMs: 1000,
        ttlClampMaxMs: 300000,
        respectsApplicationFallback: false,
      },
    ];
    let serial = 0;
    const size = list.length + 1;
    update({
      cohorts: entries.map((c) =>
        c.region === region
          ? {
              ...c,
              shareBps:
                Math.floor(10000 / size) + (serial++ < 10000 % size ? 1 : 0),
            }
          : c,
      ),
    });
  };
  return (
    <section className="rl-panel" aria-label="DNS resolver policy">
      <h2>DNS-aware routing and failover</h2>
      <p className="rl-caption">
        A synthetic resolver model. DNS stays reachable during application
        outages. Cached answers can remain stale until TTL expiry; lookup time
        consumes the original request deadline. Apply the complete policy as one
        undoable edit.
      </p>
      <label className="rl-check">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => update({ enabled: e.currentTarget.checked })}
        />
        Enable DNS resolver model
      </label>
      <div className="rl-autoscale-fields">
        {fields.map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              value={draft[key]}
              onChange={(e) => update({ [key]: e.currentTarget.valueAsNumber })}
            />
          </label>
        ))}
        <label>
          Lookup delay distribution
          <select
            value={draft.lookupDelay.kind}
            onChange={(e) => {
              const kind = e.currentTarget.value,
                ms =
                  draft.lookupDelay.kind === "constant"
                    ? draft.lookupDelay.valueMs
                    : draft.lookupDelay.meanMs;
              update({
                lookupDelay:
                  kind === "constant"
                    ? { kind, valueMs: ms }
                    : kind === "exponential"
                      ? { kind, meanMs: Math.max(0.001, ms) }
                      : {
                          kind: "lognormal",
                          meanMs: Math.max(0.001, ms),
                          coefficientOfVariation: 1,
                        },
              });
            }}
          >
            <option value="constant">Constant</option>
            <option value="exponential">Exponential</option>
            <option value="lognormal">Lognormal</option>
          </select>
        </label>
        <label>
          Lookup {draft.lookupDelay.kind === "constant" ? "delay" : "mean"} (ms)
          <input
            type="number"
            min={draft.lookupDelay.kind === "constant" ? 0 : 0.001}
            max={10000}
            step="any"
            value={
              draft.lookupDelay.kind === "constant"
                ? draft.lookupDelay.valueMs
                : draft.lookupDelay.meanMs
            }
            onChange={(e) =>
              update({
                lookupDelay:
                  draft.lookupDelay.kind === "constant"
                    ? {
                        kind: "constant",
                        valueMs: e.currentTarget.valueAsNumber,
                      }
                    : {
                        ...draft.lookupDelay,
                        meanMs: e.currentTarget.valueAsNumber,
                      },
              })
            }
          />
        </label>
        {draft.lookupDelay.kind === "lognormal" && (
          <label>
            Lookup coefficient of variation
            <input
              type="number"
              min={0.01}
              max={3}
              step={0.01}
              value={draft.lookupDelay.coefficientOfVariation}
              onChange={(e) => {
                if (draft.lookupDelay.kind === "lognormal")
                  update({
                    lookupDelay: {
                      ...draft.lookupDelay,
                      coefficientOfVariation: e.currentTarget.valueAsNumber,
                    },
                  });
              }}
            />
          </label>
        )}
      </div>
      <h3>Resolver cohorts</h3>
      <p className="rl-caption">
        One to six per active region; shares total 10,000 basis points per
        region. Adding a cohort redistributes that region’s shares evenly.
      </p>
      <div className="rl-actions">
        {scenario.regions.map((r) => (
          <button
            key={r}
            type="button"
            disabled={draft.cohorts.filter((c) => c.region === r).length >= 6}
            onClick={() => add(r)}
          >
            Add {r} cohort
          </button>
        ))}
      </div>
      {draft.cohorts.map((c, i) => (
        <fieldset className="rl-autoscale-card" key={i}>
          <legend>
            {c.id} · {c.region}
          </legend>
          <div className="rl-autoscale-fields">
            <label>
              Cohort ID
              <input
                value={c.id}
                onChange={(e) => cohort(i, { id: e.currentTarget.value })}
              />
            </label>
            <label>
              Region
              <select
                value={c.region}
                onChange={(e) =>
                  cohort(i, {
                    region: e.currentTarget.value as DnsCohort["region"],
                  })
                }
              >
                {scenario.regions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Share (basis points)
              <input
                type="number"
                min={1}
                max={10000}
                value={c.shareBps}
                onChange={(e) =>
                  cohort(i, { shareBps: e.currentTarget.valueAsNumber })
                }
              />
            </label>
            <label>
              Initial cache
              <select
                value={c.initialCacheState}
                onChange={(e) =>
                  cohort(i, {
                    initialCacheState: e.currentTarget.value as "warm" | "cold",
                    ...(e.currentTarget.value === "cold"
                      ? { initialRemainingTtlMs: 0 }
                      : {}),
                  })
                }
              >
                <option value="warm">Warm</option>
                <option value="cold">Cold</option>
              </select>
            </label>
            <label>
              Initial remaining TTL (ms)
              <input
                type="number"
                min={0}
                max={draft.answerTtlMs}
                value={c.initialRemainingTtlMs}
                onChange={(e) =>
                  cohort(i, {
                    initialRemainingTtlMs: e.currentTarget.valueAsNumber,
                  })
                }
              />
            </label>
            <label>
              Resolver minimum TTL (ms)
              <input
                type="number"
                min={1000}
                max={300000}
                value={c.ttlClampMinMs}
                onChange={(e) =>
                  cohort(i, { ttlClampMinMs: e.currentTarget.valueAsNumber })
                }
              />
            </label>
            <label>
              Resolver maximum TTL (ms)
              <input
                type="number"
                min={1000}
                max={300000}
                value={c.ttlClampMaxMs}
                onChange={(e) =>
                  cohort(i, { ttlClampMaxMs: e.currentTarget.valueAsNumber })
                }
              />
            </label>
          </div>
          <label className="rl-check">
            <input
              type="checkbox"
              checked={c.respectsApplicationFallback}
              onChange={(e) =>
                cohort(i, {
                  respectsApplicationFallback: e.currentTarget.checked,
                })
              }
            />
            Allow application fallback clocks when the cached entry is
            unavailable
          </label>
          <button
            type="button"
            onClick={() =>
              update({ cohorts: draft.cohorts.filter((_, j) => j !== i) })
            }
          >
            Remove cohort
          </button>
        </fieldset>
      ))}
      {!check.ok && (
        <p role="status" className="rl-caption">
          {check.errors[0].message}
        </p>
      )}
      {hasPending&&<p role="status">Unapplied DNS edits. Apply or discard them before saving or running.</p>}
      <div className="rl-actions">
        <button
          type="button"
          disabled={!check.ok}
          onClick={() => onCommand({ type: "SET_DNS", config: draft })}
        >
          Apply DNS policy
        </button>
        <button type="button" disabled={!hasPending} onClick={()=>setDraft(JSON.parse(baseline))}>Discard DNS edits</button>
        <button
          type="button"
          disabled={!scenario.extensions?.dnsFailover}
          onClick={() => onCommand({ type: "SET_DNS", config: null })}
        >
          Remove DNS policy
        </button>
      </div>
    </section>
  );
}
