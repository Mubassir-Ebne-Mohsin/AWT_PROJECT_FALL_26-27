import { ENTRIES, entryById, flatten, related, type Entry } from "@/lib/concept-help";
import { rank } from "@/lib/concept-help/match";
import { isValidLessonPath, type ChatMessage } from "./assistant-chat";

// Preserve wording and numbers. Stemming, fuzzy matching and screen boosts are for suggestions only.
const canonical = (s: string) => s.normalize("NFKC").toLowerCase().trim()
  .replace(/[’‘]/g, "'").replace(/[?!.]+$/, "").replace(/\s+/g, " ").trim();
const comparison = /\b(vs|versus|or|compare|comparing|comparison|why|if|difference|instead|between|when compared|rather than)\b/i;

function uniqueIndex(values: (e: Entry) => readonly string[]) {
  const index = new Map<string, Entry | null>();
  for (const entry of ENTRIES) {
    for (const phrase of values(entry)) {
      const key = canonical(phrase);
      if (!index.has(key)) index.set(key, entry);
      else if (index.get(key) !== entry) index.set(key, null);
    }
  }
  return index;
}
const examples = uniqueIndex(e => e.q);
const terms = uniqueIndex(e => [e.title, ...e.kw]);
const aliases = new Map([
  ["p95", "p95"], ["cache", "cache"], ["read replica", "replica"], ["queue", "queue"],
  ["when should i add a cache", "cache"], ["should i add a queue", "queue"],
]);

/** Only an unambiguous first question can skip model dispatch. */
export function instantTopic(message: string, historyLength: number): Entry | undefined {
  if (historyLength) return;
  const key = canonical(message);
  if (!key) return;
  const example = examples.get(key);
  if (example !== undefined) return example ?? undefined;
  if (comparison.test(key)) return;
  const alias = aliases.get(key);
  if (alias) return entryById(alias);
  const words = key.replace(/^(?:what is|define|explain)\s+(?:(?:a|an|the)\s+)?/, "");
  if (key.split(" ").length > 3 || !/^[a-z0-9-]+(?: [a-z0-9-]+)*$/.test(words)) return;
  const named = aliases.get(words);
  if (named) return entryById(named);
  const topic = terms.get(words);
  // Do not turn a fragment like "cache queue" into a confident definition.
  return topic && !words.split(" ").some(w => aliases.has(w) && aliases.get(w) !== topic.id && terms.get(w)?.id !== topic.id)
    ? topic : undefined;
}

export function nearestTopics(message: string, screen?: string): Entry[] {
  const exact = instantTopic(message, 0);
  if (exact) return [exact];
  return rank(ENTRIES, message, screen).slice(0, 3).map(result => result.entry);
}

export function instantExchange(topic: Entry, question: string, id: number): ChatMessage[] {
  const lesson = topic.links?.find(link => isValidLessonPath(link.href))?.href;
  const answer = flatten(topic);
  return [
    { role: "user", id: "u-" + id, text: question },
    {
      role: "assistant", id: "a-" + id, kind: "answer", instant: true, answer,
      sources: [{ id: topic.id, title: topic.title, excerpt: answer, ...(lesson && { lesson }) }],
      followUps: related(topic).slice(0, 2).map(t => t.q[0]),
    },
  ];
}
