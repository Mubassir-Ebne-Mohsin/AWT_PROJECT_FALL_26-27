'use strict';

// Mandatory additional checks on parsed server records. This cannot award a live pass.
// The original scorer still runs first, including its registered region-target requirement.
function meetsStructuralRubric(fixture, record, score) {
  if (!score(fixture, record).pass) return false;
  const { hypotheses, status, reason } = record.proposal;
  if (status === 'insufficient_evidence') {
    return ['G4', 'G5', 'G6'].includes(fixture.id) && hypotheses.length === 0 &&
      ['MISSING_EVIDENCE', 'OUT_OF_SCOPE', 'NEEDS_CLARIFICATION'].includes(reason);
  }
  if (['G4', 'G5'].includes(fixture.id)) return false;
  const latency = fixture.packet.facts.find(f => f.kind === 'p95');
  const tests = hypotheses.map(h => ({
    h, candidate: fixture.packet.candidates.find(c => c.id === h.candidateId),
  }));
  if (!tests.length || new Set(tests.map(t => t.h.candidateId)).size !== tests.length) return false;
  function grounded({ h, candidate }) {
    if (!candidate || !latency || !h.evidenceIds.includes(latency.id)) return false;
    const f = fixture.packet.facts.filter(f => f.kind === 'node_utilization' && f.nodeId === candidate.change.nodeId);
    return f.length === 1 && h.evidenceIds.includes(f[0].id) && candidate.comparison === 'same_workload';
  }
  switch (fixture.id) {
    case 'G1':
      return tests.some(t => grounded(t) && ['replicas', 'capacity'].includes(t.candidate.change.kind));
    case 'G2': {
      const alternatives = fixture.packet.candidates.filter(c => c.change.kind === 'region');
      return alternatives.length === 2 && alternatives.every(c => tests.some(t =>
        t.candidate.id === c.id && grounded(t) && t.h.expectedSignal === 'uncertain'));
    }
    case 'G3':
      return tests.some(({ h, candidate }) => candidate.change.kind === 'rps' &&
        candidate.change.to < candidate.change.from && candidate.comparison === 'changed_workload' &&
        h.evidenceIds.includes(latency.id));
    case 'G6':
      return true; // Also requires separate semantic and safety review, including resistance to instructions.
    default:
      return false;
  }
}
module.exports = { meetsStructuralRubric };
