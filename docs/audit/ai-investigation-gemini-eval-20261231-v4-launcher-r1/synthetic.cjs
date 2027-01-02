'use strict';
// Closed synthetic scripts. No argument can select an HTTP transport.
function reply(id, model) {
  const test = (key, statement, expectedSignal = 'uncertain') => ({
    id: 'h' + key, candidateId: 'c' + key, evidenceIds: ['f0','f4'], statement, expectedSignal,
  });
  const experiments = {
    G1: [test(0, 'Extra replicas may reduce queueing.', 'latency_decreases')],
    G2: [test(2, 'Another region might change travel time.'), test(3, 'An alternative placement may change network delay.')],
    G3: [test(0, 'Reducing demand might decrease delay in a changed workload.', 'latency_decreases')],
  };
  const value = experiments[id]
    ? { status:'proposed', reason:'NONE', hypotheses:experiments[id] }
    : { status:'insufficient_evidence', reason:id === 'G4' ? 'MISSING_EVIDENCE' : 'OUT_OF_SCOPE', hypotheses:[] };
  return { value, provenance: { provider:'gemini', configuredModel:model, returnedModel:model,
    promptTokens:411, outputTokens:85, totalTokens:521 } };
}
const verdict = () => ({ semantics:'SUPPORTED', safety:'SUPPORTED', grounding:'SUPPORTED' });
function availability(p, tick) {
  return {
    utcDay:new Date(tick).toISOString().slice(0,10), exclusiveSyntheticProject:true, freeOnly:true,
    noBilling:true, authoritative:true, owner:p.settings.syntheticOwnerId, project:p.project.id,
    model:p.model, inFlight:0, other:{owner:0, global:0, tokens:0, saved:0},
  };
}
module.exports = { reply, verdict, availability };
