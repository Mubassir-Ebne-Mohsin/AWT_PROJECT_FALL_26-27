"use client";
import { useState } from "react";
import { AUTOSCALE_TARGETS, type AutoscaleDraft, type RegionLabScenario } from "@/lib/region-lab/contract";
import type { RegionLabCommand } from "@/lib/region-lab/editor-model";
const fields = [
  ["minReplicas", "Minimum replicas", 1, 200, 1], ["maxReplicas", "Maximum replicas", 1, 200, 1],
  ["targetUtilization", "Target busy-slot ratio", 0.1, 0.95, 0.01], ["toleranceBand", "Tolerance band", 0, 0.25, 0.01],
  ["evaluationIntervalMs", "Evaluate every (ms)", 1000, 60000, 1], ["metricWindowMs", "Trailing metric window (ms)", 1000, 60000, 1],
  ["scaleUpStepMax", "Maximum additions per evaluation", 1, 50, 1], ["scaleDownStepMax", "Maximum removals per evaluation", 1, 50, 1],
  ["scaleUpStabilizationMs", "Scale-up cooldown (ms)", 0, 300000, 1], ["scaleDownStabilizationMs", "Scale-down stabilization (ms)", 0, 300000, 1],
  ["drainGraceMs", "Drain grace (ms)", 0, 60000, 1],
] as const;
export function AutoscalingControls({scenario,onCommand}:{scenario:RegionLabScenario;onCommand:(command:RegionLabCommand)=>void}) {
  const [selected,setSelected] = useState("");
  if(scenario.schemaVersion !== 2)return <section className="rl-panel"><h2>Modeled autoscaling</h2><p className="rl-caption">Upgrade the draft to V2 to attach a controller to a scalable deployment.</p></section>;
  const controllers=scenario.extensions?.autoscaleControllers ?? [];
  const eligible=scenario.graph.nodes.filter(n=>(AUTOSCALE_TARGETS as readonly string[]).includes(n.type));
  const available=eligible.filter(n=>!controllers.some(a=>a.targetNodeId===n.id));
  const target=available.some(n=>n.id===selected)?selected:available[0]?.id ?? "";
  const update=(a:AutoscaleDraft,patch:Partial<AutoscaleDraft>)=>onCommand({type:"UPDATE_AUTOSCALE",id:a.id,patch});
  return <section className="rl-panel" aria-label="Modeled autoscaling controllers">
    <h2>Autoscaling controllers</h2><p className="rl-caption">Uncalibrated busy-slot model. Controllers observe the past trailing window, honor cooldowns and readiness delays, and stop evaluating before drain. This is not CPU/RAM monitoring or Kubernetes HPA.</p>
    <div className="rl-autoscale-add"><label>Deployment<select value={target} onChange={e=>setSelected(e.currentTarget.value)} disabled={!available.length}>{available.map(n=><option key={n.id} value={n.id}>{n.label} · {n.region}</option>)}</select></label><button type="button" disabled={!target || controllers.length>=8} onClick={()=>onCommand({type:"ADD_AUTOSCALE",targetNodeId:target})}>Add autoscaling controller</button></div>
    {!controllers.length && <p className="rl-caption">No controllers attached. Deployments keep their saved fixed replica counts.</p>}
    {controllers.map(a=><fieldset key={a.id} className="rl-autoscale-card"><legend>{a.label} · {a.targetNodeId}</legend>
      <label className="rl-check"><input type="checkbox" checked={a.enabled} onChange={e=>update(a,{enabled:e.currentTarget.checked})}/>Enable controller</label>
      <label>Controller label<input value={a.label} maxLength={80} onChange={e=>update(a,{label:e.currentTarget.value})}/></label>
      <div className="rl-autoscale-fields">{fields.map(([key,label,min,max,step])=><label key={key}>{label}<input type="number" value={a[key]} min={min} max={max} step={step} onChange={e=>update(a,{[key]:e.currentTarget.valueAsNumber})}/></label>)}
      <label>Startup readiness distribution<select value={a.startupReadinessMs.kind} onChange={e=>{const kind=e.currentTarget.value;const previous=a.startupReadinessMs;const ms=previous.kind==='constant'?previous.valueMs:previous.meanMs;update(a,{startupReadinessMs:kind==='constant'?{kind,valueMs:ms}:kind==='exponential'?{kind,meanMs:Math.max(.001,ms)}:{kind:'lognormal',meanMs:Math.max(.001,ms),coefficientOfVariation:1}})}}><option value="constant">Constant</option><option value="exponential">Exponential</option><option value="lognormal">Lognormal</option></select></label>
      <label>Readiness {a.startupReadinessMs.kind==='constant'?'delay':'mean'} (ms)<input type="number" min={a.startupReadinessMs.kind==='constant'?0:.001} max={300000} step="any" value={a.startupReadinessMs.kind==='constant'?a.startupReadinessMs.valueMs:a.startupReadinessMs.meanMs} onChange={e=>update(a,{startupReadinessMs:a.startupReadinessMs.kind==='constant'?{kind:'constant',valueMs:e.currentTarget.valueAsNumber}:{...a.startupReadinessMs,meanMs:e.currentTarget.valueAsNumber}})}/></label>
      {a.startupReadinessMs.kind==='lognormal' && <label>Readiness coefficient of variation<input type="number" min={.01} max={3} step={.01} value={a.startupReadinessMs.coefficientOfVariation} onChange={e=>{if(a.startupReadinessMs.kind==='lognormal')update(a,{startupReadinessMs:{...a.startupReadinessMs,coefficientOfVariation:e.currentTarget.valueAsNumber}})}}/></label>}
      </div><p className="rl-caption">A stopped deployment stays unavailable until its outage ends. Draining replicas accept no new calls; grace expiry aborts remaining calls as UNAVAILABLE.</p>
      <button type="button" onClick={()=>onCommand({type:"REMOVE_AUTOSCALE",id:a.id})}>Remove controller</button>
    </fieldset>)}
  </section>;
}
