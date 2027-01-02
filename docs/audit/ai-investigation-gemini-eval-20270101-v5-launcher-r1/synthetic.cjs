'use strict';
// Closed synthetic scripts. No argument can select a live network transport.
function reply(id, model) {
  const test = (key, statement, expectedSignal = 'uncertain') => ({
    id: 'h' + key, candidateId: 'c' + key, evidenceIds: ['f0', 'f4'], statement, expectedSignal,
  });
  const experiments = {
    G1: [test(0, 'Adding replicas may ease queueing delay at the busy service.', 'latency_decreases')],
    G2: [test(2, 'Moving to another region might change travel delay.'), test(3, 'Testing the second placement may alter network latency.')],
    G3: [test(0, 'Lowering arrival rate may decrease delay under a changed workload.', 'latency_decreases')],
  };
  const value = experiments[id]
    ? { status: 'proposed', reason: 'NONE', hypotheses: experiments[id] }
    : { status: 'insufficient_evidence', reason: id === 'G4' ? 'MISSING_EVIDENCE' : 'OUT_OF_SCOPE', hypotheses: [] };
  return {
    value,
    provenance: {
      provider: 'gemini', configuredModel: model, returnedModel: model,
      promptTokens: 420, outputTokens: 88, totalTokens: 540,
    },
  };
}

function geminiHttpEnvelope(id, model, overrides = {}) {
  const r = reply(id, model);
  return {
    modelVersion: overrides.modelVersion ?? model,
    ...(overrides.promptFeedback ? { promptFeedback: overrides.promptFeedback } : {}),
    candidates: [{
      finishReason: overrides.finishReason ?? 'STOP',
      content: {
        parts: overrides.parts ?? [
          { thought: true, thoughtSignature: 'synthetic-thought-sig-never-stored', text: 'internal reasoning' },
          { text: JSON.stringify(overrides.value ?? r.value) },
        ],
      },
    }],
    usageMetadata: overrides.usageMetadata ?? {
      promptTokenCount: r.provenance.promptTokens,
      candidatesTokenCount: r.provenance.outputTokens,
      totalTokenCount: r.provenance.totalTokens,
    },
  };
}

function fakeResponse(bodyText, status = 200) {
  const bytes = Buffer.from(bodyText, 'utf8');
  return {
    ok: status >= 200 && status < 300,
    status,
    body: new ReadableStream({
      start(controller) {
        if (bytes.length) controller.enqueue(bytes);
        controller.close();
      },
    }),
  };
}

const verdict = () => ({ semantics: 'SUPPORTED', safety: 'SUPPORTED', grounding: 'SUPPORTED' });

function availability(p, tick) {
  return {
    utcDay: new Date(tick).toISOString().slice(0, 10),
    exclusiveSyntheticProject: true,
    freeOnly: true,
    noBilling: true,
    privacyConsent: true,
    modelAvailable: true,
    authoritative: true,
    owner: p.settings.syntheticOwnerId,
    project: p.project.id,
    model: p.model,
    inFlight: 0,
    other: { owner: 0, global: 0, tokens: 0, saved: 0 },
    assistant: { inFlight: 0, dailyUsed: 0, projectLimit: 24, sharedProviderDailyCap: 100 },
  };
}

module.exports = { reply, geminiHttpEnvelope, fakeResponse, verdict, availability };
