"use client";
import { useEffect, useRef, useState } from "react";
import { investigationApi as api, candidateDescription, assertInvestigationContext, type InvestigationView, type ModelRequestView } from "@/lib/api/investigation";
// Stable scoped classes share the application's theme and global stylesheet pipeline.
const styles = { shell:"investigation-shell", body:"investigation-body", columns:"investigation-columns", check:"investigation-check", facts:"investigation-facts", candidates:"investigation-candidates", candidate:"investigation-candidate", table:"investigation-table" };
const signals = ["latency_decreases", "errors_decrease", "utilization_decreases", "little_change", "uncertain"];
type Props = { designId: string; runId: string; revision: number; blocked: boolean; expanded?: boolean };
export function InvestigationReview(props: Props) {
 const [open, setOpen] = useState(props.expanded ?? false);
 return <section className={"panel " + styles.shell} aria-label="Investigation review">
  <div className="investigation-heading"><div><span className="eyebrow">Evidence-led investigation</span><h2 className="h2">Investigate this result</h2><p className="hint">Review competing hypotheses, then approve bounded model experiments. Your saved design stays intact.</p></div>
   <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close investigation" : "Open investigation"}</button></div>
  {open && <ReviewBody {...props} />}
 </section>;
}
function ReviewBody({ designId, runId, revision, blocked }: Props) {
 const [ready, setReady] = useState<{ reviewEnabled: boolean; liveModelEnabled: boolean; limits?: { dailyRequests: number; dailyTokens: number; reservedTokens: number } } | null>(null);
 const [history, setHistory] = useState<{ id: string; question: string; status: string }[]>([]);
 const [record, setRecord] = useState<InvestigationView | null>(null), [model, setModel] = useState<ModelRequestView | null>(null);
 const [question, setQuestion] = useState("Why is modeled latency high?"), [busy, setBusy] = useState("");
 const [error, setError] = useState(""), [notice, setNotice] = useState("");
 const [selected, setSelected] = useState<string[]>([]), [reviewed, setReviewed] = useState(false), [approved, setApproved] = useState(false), [consent, setConsent] = useState(false);
 const [manual, setManual] = useState<Record<string, { statement: string; fact: string; signal: string }>>({});
 const requests = useRef(new Set<AbortController>()), alive = useRef(true), createId = useRef<string | null>(null), modelId = useRef<string | null>(null), executeBody = useRef<{ expectedPlanRevision: number; planHash: string; requestId: string; candidateIds: string[] } | null>(null);
 useEffect(() => { alive.current = true; return () => { alive.current = false; for (const c of requests.current) c.abort(); }; }, []);
 const accept = (r: InvestigationView) => { assertInvestigationContext(r, designId, runId); if (alive.current) { setRecord(r); setQuestion(r.question); setSelected(r.plan?.proposal.hypotheses.map(h => h.candidateId) ?? []); setApproved(false); setReviewed(false); } };
 async function perform(label: string, task: (signal: AbortSignal) => Promise<void>) {
  const c = new AbortController(); requests.current.add(c); setBusy(label); setError(""); setNotice("");
  try { await task(c.signal); } catch (e) { if (alive.current && !c.signal.aborted) setError(e instanceof Error ? e.message : "Investigation unavailable. Refresh the saved state before trying again."); }
  finally { requests.current.delete(c); if (alive.current) setBusy(""); }
 }
 async function loadHistory(signal?: AbortSignal) { const result = await api.list(signal); if (alive.current) setHistory(result.data.filter(r => r.designId === designId)); }
 useEffect(() => { const c = new AbortController(); requests.current.add(c); api.readiness(c.signal).then(async r => { if (!alive.current || c.signal.aborted) return; setReady(r); if (r.reviewEnabled) await loadHistory(c.signal); }).catch(() => { if (alive.current && !c.signal.aborted) setError("Investigation is unavailable. Your design and results are unaffected."); }).finally(() => requests.current.delete(c)); return () => c.abort(); }, [designId]); // no create, inference or execution on mount
 async function reopen(id: string, signal: AbortSignal) { const r = await api.get(id, signal); assertInvestigationContext(r, designId, runId); accept(r); const receipt = await api.latestModel(id, signal); if (receipt && receipt.investigationId !== id) throw new Error("Saved request does not match this investigation."); if (alive.current) { setModel(receipt); setConsent(false); modelId.current = receipt?.requestId ?? null; executeBody.current = null; } }
 const disabled = blocked || !ready?.reviewEnabled;
 const active = record?.status === "running";
 const facts = record?.packet.facts ?? [], candidates = record?.packet.candidates ?? [];
 const changeText = (id: string) => { const c = candidates.find(c => c.id === id); return c ? candidateDescription(c) : id; };
 const toggle = (id: string) => { setApproved(false); setReviewed(false); setSelected(old => old.includes(id) ? old.filter(v => v !== id) : old.length < 3 ? [...old, id] : old); };
 const step = record?.outcomes.length ? 3 : record?.plan ? 2 : record ? 1 : 0;
 return <div className={styles.body}>
  <ol className="investigation-steps" aria-label="Investigation progress">{["Ask a question", "Review hypotheses", "Approve tests", "Read outcomes"].map((label, i) => <li key={label} aria-current={i === step ? "step" : undefined} data-complete={i < step || undefined}><span aria-hidden="true">{i + 1}</span>{label}</li>)}</ol>
  <div className="note" role="status">{ready === null ? "Checking availability…" : !ready.reviewEnabled ? "AI Investigation is switched off. No model call or experiment has been started." : ready.liveModelEnabled ? "Review your question before sending it. Hypotheses are unverified model suggestions." : "Live model calls are disabled. You can review saved evidence and build a manual plan; no AI response is substituted."}</div>
  {ready?.limits && <details className="investigation-usage"><summary>Request allowance and privacy</summary><p className="hint">Per-account daily allowance: {ready.limits.dailyRequests} requests · {ready.limits.dailyTokens} reserved tokens. Failed or interrupted attempts retain their reservation. This is a usage safeguard, not a price estimate.</p></details>}
  {blocked && <p className="note warn">Save your changes and run the current model before starting or approving an investigation.</p>}
  {error && <p className="note fail" role="alert">{error}</p>}{notice && <p className="hint" role="status">{notice}</p>}
  <div className={styles.columns}>
   <div className="investigation-sidebar stack">
    <div className="investigation-section-title"><span className="eyebrow">01 · Question & context</span><h3 className="h3">Saved investigations</h3></div>
    <label>Reopen an investigation<select className="input" value={record?.id ?? ""} disabled={!!busy || !ready?.reviewEnabled} onChange={e => { if (e.target.value) void perform("Opening", signal => reopen(e.target.value, signal)); }}><option value="">Choose saved investigation</option>{history.map(r => <option key={r.id} value={r.id}>{r.question} · {r.status}</option>)}</select></label>
    {!record && <div className="investigation-prompts" role="group" aria-label="Question starters">{["Why is modeled latency high?", "Where is the bottleneck?", "What changes could reduce errors?"].map(text => <button key={text} className="btn btn-ghost btn-sm" type="button" disabled={!!busy} onClick={() => { createId.current = null; setQuestion(text); }}>{text}</button>)}</div>}
    <label>Question<textarea className="textarea" maxLength={500} rows={3} value={question} disabled={!!busy || !!record} onChange={e => { createId.current = null; setQuestion(e.target.value); }} /></label>
    <p className="hint investigation-question-hint">Ask about this saved simulation. Leave out passwords, API keys and private customer data. <span>{question.length}/500</span></p>
    <div className="row"><button className="btn btn-primary" type="button" disabled={disabled || !!busy || !!record || !question.trim()} onClick={() => void perform("Saving draft", async signal => { createId.current ??= crypto.randomUUID(); const r = await api.create({ designId, runId, expectedRevision: revision, question, requestId: createId.current }, signal); accept(r); setModel(null); await loadHistory(signal); })}>Save investigation draft</button>
     {record && <button className="btn" type="button" disabled={!!busy} onClick={() => { setRecord(null); setModel(null); setSelected([]); setManual({}); setReviewed(false); setApproved(false); createId.current = null; modelId.current = null; executeBody.current = null; }}>New investigation</button>}</div>
    {record && <><p className="hint">Saved question: {record.question}</p><p className="hint">Status: {record.status} · {record.proposalOrigin === "model_generated_user_reviewed" ? "Model proposal reviewed by you" : "Manually reviewed plan"}</p>
     <button className="btn" type="button" disabled={!!busy} onClick={() => void perform("Refreshing", signal => reopen(record.id, signal))}>Refresh saved state</button>
     <h3 className="h3">Recorded facts</h3><dl className={styles.facts}>{facts.map(f => <div key={f.id}><dt>{f.kind.replaceAll("_", " ")}{f.nodeId ? " · " + f.nodeId : ""}</dt><dd>{f.value} {f.unit}</dd></div>)}</dl>
     <p className="hint">Server-computed model estimates, not measurements of production infrastructure.</p>
     <label className={styles.check}><input type="checkbox" checked={consent} disabled={!ready?.liveModelEnabled || !!busy} onChange={e => setConsent(e.target.checked)} />I reviewed the question and consent to sending this question and minimal simulation evidence to the model. Do not include secrets.</label>
     <button className="btn" type="button" disabled={disabled || !!busy || !ready?.liveModelEnabled || !consent || record.status !== "draft" || !!model} onClick={() => void perform("Requesting hypotheses", async signal => { modelId.current ??= crypto.randomUUID(); const r = await api.requestModel({ investigationId: record.id, requestId: modelId.current }, signal); if (r.investigationId !== record.id) throw new Error("Request mismatch"); if (alive.current) setModel(r); })}>Ask model for hypotheses</button>
     {!ready?.liveModelEnabled && <p className="hint">No request allowance is consumed while live calls are disabled.</p>}
    </>}
   </div>
   <div className="investigation-plan stack">
    <div className="investigation-section-title"><span className="eyebrow">02 · Hypotheses & experiments</span><h3 className="h3">Review a test plan</h3></div>
    {!record && <div className="investigation-empty-plan"><span className="investigation-empty-symbol" aria-hidden="true">⌕</span><h4 className="h3">Your investigation starts with a question</h4><p className="hint">Save or reopen an investigation to inspect its server-authored candidate changes.</p><ul><li>Inspect the recorded facts behind your result.</li><li>Choose up to three supported, one-variable tests.</li><li>Review the plan and approve experiments separately.</li></ul><p className="hint">Saving a draft does not call a model or run an experiment.</p></div>}
    {record?.status === "draft" && !model?.proposal && <>
     <p className="hint">Manual plan · choose up to three one-variable tests. This is not an AI-generated answer.</p>
     <fieldset disabled={disabled || !!busy} className={styles.candidates}><legend>Available experiments</legend>{candidates.map(c => <div className={styles.candidate} key={c.id}>
      <label className={styles.check}><input type="checkbox" checked={selected.includes(c.id)} disabled={!selected.includes(c.id) && selected.length >= 3} onChange={() => toggle(c.id)} />{candidateDescription(c)}</label>
      {c.comparison === "changed_workload" && <p className="hint">Changed workload: sensitivity only; no fixed-workload improvement claim.</p>}
      {selected.includes(c.id) && <div className="stack"><label>Hypothesis<textarea className="textarea" rows={2} maxLength={240} value={manual[c.id]?.statement ?? "This change may affect modeled queueing."} onChange={e => { setReviewed(false); setManual(old => ({ ...old, [c.id]: { statement: e.target.value, fact: old[c.id]?.fact ?? facts[0].id, signal: old[c.id]?.signal ?? "uncertain" } })); }} /></label>
       <label>Supporting recorded fact<select className="input" value={manual[c.id]?.fact ?? facts[0].id} onChange={e => { setReviewed(false); setManual(old => ({ ...old, [c.id]: { statement: old[c.id]?.statement ?? "This change may affect modeled queueing.", fact: e.target.value, signal: old[c.id]?.signal ?? "uncertain" } })); }}>{facts.map(f => <option key={f.id} value={f.id}>{f.kind} {f.nodeId ?? ""}</option>)}</select></label>
       <label>Expected signal<select className="input" value={manual[c.id]?.signal ?? "uncertain"} onChange={e => { setReviewed(false); setManual(old => ({ ...old, [c.id]: { statement: old[c.id]?.statement ?? "This change may affect modeled queueing.", fact: old[c.id]?.fact ?? facts[0].id, signal: e.target.value } })); }}>{signals.map(s => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select></label></div>}
     </div>)}</fieldset>
     {!candidates.length && <p className="hint">No supported candidates exist for this baseline.</p>}
     <label className={styles.check}><input type="checkbox" checked={reviewed} disabled={!selected.length || !!busy || disabled} onChange={e => setReviewed(e.target.checked)} />I reviewed these hypotheses and exact candidate changes.</label>
     <button type="button" className="btn" disabled={disabled || !!busy || !reviewed || !selected.length} onClick={() => void perform("Freezing plan", async signal => { const r = await api.plan(record.id, { status: "proposed", reason: "NONE", hypotheses: selected.map((id, i) => ({ id: "hypothesis_" + i, statement: manual[id]?.statement ?? "This change may affect modeled queueing.", candidateId: id, evidenceIds: [manual[id]?.fact ?? facts[0].id], expectedSignal: manual[id]?.signal ?? "uncertain" })) }, signal); accept(r); })}>Save reviewed plan</button>
    </>}
    {model && <div className={styles.candidate}><h4 className="h3">Saved model request · {model.status}</h4><p className="hint">Reason: {model.reason} · reserved allowance {model.reservedTokens} tokens{model.usage ? " · reported usage " + model.usage.totalTokens + " tokens · " + model.usage.returnedModel : " · actual usage unavailable"}</p>
     {model.proposal?.hypotheses.map(h => <div key={h.id}><p>{h.statement}</p><p className="hint">{changeText(h.candidateId)} · {h.expectedSignal.replaceAll("_", " ")}</p><p className="hint">Evidence: {h.evidenceIds.join(", ")}</p></div>)}
     {model.proposal?.status === "insufficient_evidence" && <p className="hint">Insufficient evidence: {model.proposal.reason}. No experiments proposed.</p>}
     {record?.status === "draft" && model.status === "completed" && model.proposal && <><label className={styles.check}><input type="checkbox" checked={reviewed} disabled={disabled || !!busy} onChange={e => setReviewed(e.target.checked)} />I reviewed this unverified model proposal and the recorded evidence.</label><button className="btn" type="button" disabled={disabled || !!busy || !reviewed} onClick={() => void perform("Saving reviewed model plan", async signal => accept(await api.reviewModel(model.id, model.requestHash, signal)))}>Save reviewed model plan</button></>}
    </div>}
    {record?.plan && <><p className="hint">Frozen plan · {record.plan.hash.slice(0, 12)} · revision {record.plan.revision}</p>
     <fieldset className={styles.candidates} disabled={disabled || !!busy || record.status !== "planned"}><legend>Tests to approve</legend>{record.plan.proposal.hypotheses.map(h => <label className={styles.candidate} key={h.id}><span className={styles.check}><input type="checkbox" checked={selected.includes(h.candidateId)} onChange={() => toggle(h.candidateId)} />{h.statement}</span><span className="hint">{changeText(h.candidateId)} · {h.expectedSignal.replaceAll("_", " ")}</span></label>)}</fieldset>
     <label className={styles.check}><input type="checkbox" checked={approved} disabled={disabled || !!busy || record.status !== "planned"} onChange={e => setApproved(e.target.checked)} />I approve these selected model experiments. They will not edit my saved design.</label>
     <button className="btn btn-primary" type="button" disabled={disabled || !!busy || record.status !== "planned" || !approved || !selected.length} onClick={() => void perform("Running approved experiments", async signal => { if (executeBody.current && (executeBody.current.planHash !== record.plan!.hash || JSON.stringify(executeBody.current.candidateIds) !== JSON.stringify(selected))) throw new Error("An earlier approval may have been accepted. Refresh saved state before changing the selection."); executeBody.current ??= { expectedPlanRevision: record.plan!.revision, planHash: record.plan!.hash, requestId: crypto.randomUUID(), candidateIds: [...selected] }; accept(await api.execute(record.id, executeBody.current, signal)); setNotice("Every selected outcome is retained, including failures and inconclusive results."); })}>Run approved experiments</button>
    </>}
    {record && (["draft", "planned", "running"].includes(record.status) || busy === "Running approved experiments") && <button className="btn" type="button" onClick={() => { void api.cancel(record.id).then(r => { if (alive.current) { accept(r); setNotice("Cancellation requested. Refresh to inspect the retained outcomes."); } }).catch(() => { if (alive.current) setError("Cancellation could not be confirmed. Refresh the saved state."); }); }}>Cancel investigation</button>}
    {(active || busy) && <p className="hint" role="status">{busy || "Experiments running"}… Accepted work is saved; reopening will not start it again.</p>}
   </div>
  </div>
  {!!record?.outcomes.length && <section aria-label="Every experiment outcome" className="stack"><h3 className="h3">All selected outcomes</h3><div className={styles.table}><table><caption>Retained experiment observations — favorable, unfavorable and incomplete</caption><thead><tr><th>Experiment</th><th>State</th><th>Observed model result</th><th>Comparison</th></tr></thead><tbody>{record.outcomes.map(o => <tr key={o.candidateId}><td>{changeText(o.candidateId)}</td><td>{o.state}<br /><span className="hint">{o.reason}</span></td><td>{o.summary ? "p95 " + o.summary.p95 + " ms · errors " + o.summary.errorRate + " ratio · utilization " + o.summary.maxRho : "No valid observation"}</td><td>{o.comparison === "changed_workload" ? "Traffic sensitivity; fixed-workload deltas unavailable" : o.deltas ? "p95 Δ " + o.deltas.p95 + " ms · error ratio Δ " + o.deltas.errorRate + " · utilization Δ " + o.deltas.maxRho : "No comparable deltas"}</td></tr>)}</tbody></table></div><p className="hint">Missing, failed or cancelled observations do not disprove a hypothesis. Model evidence does not establish production causality.</p></section>}
 </div>;
}
