import type { ChatRequest, ChatReply } from "@/common/contracts/phase3/ai-chat.schema";
import { TOPICS, MIN_SCORE, rank, tokens } from "./concept-help.generated";

type Topic = (typeof TOPICS)[number];
const catalog = new Map(TOPICS.map(topic => [topic.id, topic]));
const related = (topic: Topic) => topic.rel.map(id => catalog.get(id)).filter((t): t is Topic => !!t);
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const examples = new Map(TOPICS.flatMap(topic => topic.q.map(q => [normalize(q), topic] as const)));

// These words alone do not identify a topic. "Why is it high?" must not pick an
// unrelated topic just because "high" occurs in one of its example questions.
const continuation = new Set(tokens([
  "high low higher lower too very much more improve reduce fix happen again better bad good instead",
  "same one next check example give show work matter compare difference affect cause change increase",
  "decrease fast slow still elaborate detail another problem resolve rise drop down up bring handle",
  "mitigate measure else simple simply simpler terms detail practice see speed lower raise short answer",
].join(" ")));
const hasReference = /\b(it|that|this|those|they|them|one|instead|also|above|previous|former|latter)\b/i;
const privateRun = /\b(?:my|our|this|last|latest|saved|current)\s+(?:saved |last |latest |current )?(?:runs?|results?|simulations?|designs?)\b/i;
const asksForValue = /\b(what (?:was|is|were|are) (?:my|our)|how (?:many|much|high|fast|slow) (?:was|is|were|are)|show me|give me|did (?:my|our)|measured|actual value)\b/i;
const metric = /\b(p\d+|latency|throughput|utili[sz]ation|error rate|verdict|bottleneck|rps)\b/i;

function resolve(question: string, previous?: Topic): Topic[] {
  const exact = examples.get(normalize(question));
  if (exact) return [exact];
  const words = tokens(question);
  if (!words.length && !/[a-z]/i.test(question)) return [];
  const refersBack = hasReference.test(question);
  const follow = refersBack || /^(what|how) (about|happens? to)\b/i.test(question);
  if (words.every(word => continuation.has(word)) && (follow || words.length <= 2 || /^(why|how|give|can|please)\b/i.test(question))) {
    return previous ? [previous] : [];
  }
  const matches = rank(TOPICS, question);
  const best = matches[0];
  if (!best || best.score < (words.length <= 2 ? 1.2 : MIN_SCORE)) return [];

  // A short follow-up can be ambiguous. Use the author's related topics only
  // among close matches. An explicit new subject wins over older conversation.
  if (previous && follow) {
    if (best.entry.id === previous.id) return [previous];
    const adjacent = matches.find(({ entry, score }) =>
      previous.rel.includes(entry.id) && score >= Math.max(MIN_SCORE, best.score * 0.6));
    if (adjacent) return [adjacent.entry, previous];
    if (refersBack && best.score >= MIN_SCORE) return [best.entry, previous];
  }
  return [best.entry];
}

const MAX_CHAT_TOPICS = 4;
const COMPONENT_TOPICS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:cache|caches|caching|redis|memcached)\b/i, "cache"],
  [/\b(?:read\s+replicas?|replicas?)\b/i, "replica"],
  [/\b(?:queues?|async(?:hronous)?|kafka|rabbitmq|sqs)\b/i, "queue"],
  [/\b(?:cdn|content\s+delivery|edge)\b/i, "comp-cdn"],
  [/\b(?:load\s+balancers?)\b/i, "comp-lb"],
  [/\b(?:api\s+gateways?|gateways?)\b/i, "comp-gateway"],
  [/\b(?:workers?|background\s+jobs?)\b/i, "comp-worker"],
  [/\b(?:object\s+storage|s3)\b/i, "comp-storage"],
  [/\b(?:third[- ]party|external\s+api)\b/i, "comp-external"],
  [/\b(?:databases?|primary\s+db)\b/i, "comp-db"],
];

function appendComparisonTopics(question: string, selected: Topic[]): void {
  if (examples.has(normalize(question))) return;
  const mentioned = COMPONENT_TOPICS
    .filter(([pattern]) => pattern.test(question))
    .map(([, id]) => catalog.get(id))
    .filter((topic): topic is Topic => !!topic);
  if (mentioned.length < 2) return;
  const seenIds = new Set(selected.map(topic => topic.id));
  const seenLessons = new Set(selected.map(topic => topic.lesson).filter((lesson): lesson is string => !!lesson));
  for (const topic of mentioned) {
    if (selected.length >= MAX_CHAT_TOPICS) break;
    if (seenIds.has(topic.id) || (topic.lesson && seenLessons.has(topic.lesson))) continue;
    selected.push(topic);
    seenIds.add(topic.id);
    if (topic.lesson) seenLessons.add(topic.lesson);
  }
}

type Context = { topics: Topic[]; history: NonNullable<ChatRequest["history"]> };

/** Reconstruct the thread from bounded user questions only. No saved state, owner data or model-authored topic IDs. */
export function groundChat(input: ChatRequest): Context {
  let topics: Topic[] = [];
  let history: Context["history"] = [];
  for (const pair of input.history ?? []) {
    const next = resolve(pair.question, topics[0]);
    if (!next.length || !next.some(t => t.id === topics[0]?.id)) history = [];
    topics = next;
    if (topics.length) history.push(pair);
  }
  const selected = resolve(input.message, topics[0]);
  if (!selected.some(t => t.id === topics[0]?.id)) history = [];
  if (selected.length === 1 && selected[0].id === topics[0]?.id && topics[1]) selected.push(topics[1]);
  // The percentile definition alone cannot explain queueing delay.
  if (selected.length === 1 && ["p95", "what-is-p95"].includes(selected[0].id)
      && /\b(high|higher|slow|slower|latency|rise|reduce|lower|improve|fix|spike|worse)\b/i.test(input.message)) {
    const latency = catalog.get("latency");
    if (latency) selected.push(latency);
  }
  if (selected.length > 0 && selected.length < MAX_CHAT_TOPICS) {
    appendComparisonTopics(input.message, selected);
  }
  return { topics: selected, history };
}

export function clarify(message: string, topics: Topic[]): string | undefined {
  if ((privateRun.test(message) && /\b(was|did|why|show|read|inspect|analy[sz]e|what happened|how many|how much|what about|what is|what are|what were)\b/i.test(message))
      || (metric.test(message) && asksForValue.test(message))
      || /\b(?:was|were|is|are) mine\b/i.test(message)) {
    return "I can’t see your saved results. Open Results and share the metric, its value and unit, and the target or traffic level you want to compare. Leave out private details.";
  }
  if (!topics.length) return "Which StressForge concept do you mean? Try a metric like p95, a component like a cache, or a step in the app.";
}

/** A conservative check on plain-text output, not a semantic proof of the model's claims. */
export function acceptsAnswer(text: string, topics: Topic[], question = ""): boolean {
  if (/https?:|www\.|\/learn\/|\]\(|<\/?[a-z][^>]*>/i.test(text)) return false;
  if (/\bI (?:ran|inspected|changed|updated|opened|saved|loaded|checked) (?:your|the saved)\b/i.test(text)) return false;
  if (/\byour (?:p\d+|latency|throughput|error rate|utili[sz]ation) (?:is|was|measured|reached|hit) (?:about |around )?\d/i.test(text)) return false;
  const numbers = (s: string) => s.match(/\d+(?:\.\d+)?/g) ?? [];
  const supported = new Set(topics.flatMap(topic => numbers(topic.text)));
  // The question licenses percentile names only, never standalone measurements.
  const percentiles = new Set(question.toLowerCase().match(/\bp\d+\b/g));
  const prose = text.replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\bp\d+\b(?!\.\d|%)/gi, term => percentiles.has(term.toLowerCase()) ? "" : term);
  return numbers(prose).every(n => supported.has(n));
}

// Only server-owned IDs, quotes, questions and registered lesson routes can enter this metadata.
export function composeReply(answer: string, topics: Topic[], kind: ChatReply["kind"]): ChatReply {
  const [primary] = topics;
  const seen = new Set(topics.map(t => t.id));
  const suggestions: Topic[] = [];
  for (const source of topics) {
    for (const candidate of related(source)) {
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      suggestions.push(candidate);
      if (suggestions.length >= 2) break;
    }
    if (suggestions.length >= 2) break;
  }
  return {
    kind, answer,
    sources: topics.slice(0, MAX_CHAT_TOPICS).map(({ id, title, text, lesson }) => ({ id, title, excerpt: text, ...(lesson && { lesson }) })),
    followUps: primary ? suggestions.slice(0, 2).map(t => t.q[0]) : ["What is p95?", "When should I add a cache?"],
  };
}
