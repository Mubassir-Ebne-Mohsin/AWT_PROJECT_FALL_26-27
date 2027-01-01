import { chatReplySchema } from "@/common/contracts/phase3/ai-chat.schema";
import { TOPICS } from "./concept-help.generated";
import { acceptsAnswer, clarify, composeReply, groundChat } from "./grounding";

function thread(...questions: string[]) {
  const message = questions.pop()!;
  const history = questions.map(question => ({ question, answer: "Untrusted text about a CDN." }));
  return groundChat({ message, history });
}
const ids = (...messages: string[]) => thread(...messages).topics.map(source => source.id);

describe("offline Concept Help grounding", () => {
  it("finds every topic via an authored question, with bounded excerpts and resolvable follow-ups", () => {
    expect(TOPICS.length).toBeGreaterThanOrEqual(125);
    for (const entry of TOPICS) {
      const example = entry.q.find(q => ids(q)[0] === entry.id);
      expect(example).toBeDefined();
      const { topics } = thread(example!);
      const reply = chatReplySchema.parse(composeReply("Offline fixture", topics, "answer"));
      expect(reply.sources[0].excerpt).toBe(entry.text);
      expect(reply.followUps).toHaveLength(2);
      for (const question of reply.followUps) {
        expect(entry.rel).toContain(ids(example!, question)[0]);
      }
    }
  });

  it("keeps the subject over short follow-ups and retrieves the most relevant related topic", () => {
    expect(ids("What is p95?", "Why is it high?", "How can I reduce it?")).toEqual(["p95", "latency"]);
    expect(ids("Should I add a cache?", "What about writes?", "Why?")).toEqual(["cache-writes", "cache"]);
    expect(ids("What is a queue?", "What about its backlog?")).toEqual(["queue-backlog", "queue"]);
    expect(ids("What is a cache?", "How does that affect latency?")).toEqual(["latency", "cache"]);
  });

  it("distinguishes a metric definition from a latency troubleshooting follow-up", () => {
    expect(ids("What is p95?")).toEqual(["p95"]);
    expect(ids("What is p95?", "Why is it high?")).toEqual(["p95", "latency"]);
    expect(ids("What is p95?", "Can you explain it more simply?")).toEqual(["p95"]);
    expect(ids("What is p95?", "What does that mean in practice?")).toEqual(["p95"]);
  });

  it("forgets older subjects on a topic switch, including for the next pronoun", () => {
    const selected = thread("What is p95?", "What is a queue?", "How does that work?");
    expect(selected.history.map(turn => turn.question)).toEqual(["What is a queue?"]);
    expect(selected.topics.map(topic => topic.id)).toEqual(["queue"]);
    expect(thread("What is a queue?", "What is p95?").history).toEqual([]);
    expect(ids("What is p95?", "What is the capital of France?", "Why?")).toEqual([]);
  });

  it("asks for clarification without an antecedent or relevant evidence", () => {
    for (const message of ["Why is it high?", "Why?", "What is the capital of France?", "What was my p95?", "Why did my last run fail?", "What is p95 for my last run?", "What about my results?"]) {
      expect(clarify(message, thread(message).topics)).toBeTruthy();
    }
    expect(clarify("Why is my p95 high?", thread("Why is my p95 high?").topics)).toBeUndefined();
  });

  it("preserves catalog links only, including topics with no Learn page", () => {
    const { topics } = thread("Should I add a cache?", "What about writes?");
    const reply = composeReply("Test", topics, "answer");
    expect(reply.sources[0]).not.toHaveProperty("lesson");
    expect(reply.sources[1].lesson).toBe("/learn/caching");
    expect(new Set(reply.followUps).size).toBe(2);
    expect(chatReplySchema.safeParse({ ...reply, sources: [{ ...reply.sources[1], lesson: "https://example.invalid" }] }).success).toBe(false);
  });
});

describe("assistant numeric evidence", () => {
  const topics = TOPICS.filter(t => t.id === "cache-writes");
  const question = "Why does p95 spike near saturation? How does p99 compare?";
  it("permits only list markers and the question's percentile names without extra evidence", () => {
    expect(topics).toHaveLength(1);
    expect(acceptsAnswer("1. Check the cache.\n  2) Compare writes.", topics)).toBe(true);
    expect(acceptsAnswer("Check p95 and P99.", topics, question)).toBe(true);
    expect(acceptsAnswer("Check p95.", topics)).toBe(false);
    expect(acceptsAnswer("1. Inspect p95.\n2) Review the primary database.", topics, question)).toBe(true);
  });
  it.each(["1. Assume 40% utilization.", "2) Wait 180 ms.", "your p95 is 120", "95%", "99 ms", "p98",
    "p95.25", "Use 3 copies.", "Try 1.5 times.", "At 40% add a cache.", "I inspected your design.",
    "https://example.invalid", "/learn/p95", "[docs](other)", "<b>cached</b>"])("rejects unsupported facts or markup %#", text => {
    expect(acceptsAnswer(text, topics, question + " 40% and 180 ms")).toBe(false);
  });
});

describe("multi-component comparison grounding", () => {
  it("attaches cache, read replica, and queue excerpts on multi-component trade-off questions (<= 4 sources)", () => {
    const complex = "Why does p95 latency spike sharply as a database approaches saturation, and how should I decide between adding a cache, a read replica, or a queue first?";
    const selected = thread(complex).topics;
    const selectedIds = selected.map(t => t.id);
    expect(selected.length).toBeGreaterThanOrEqual(3);
    expect(selected.length).toBeLessThanOrEqual(4);
    expect(selectedIds).toEqual(expect.arrayContaining(["cache", "replica", "queue"]));
    const reply = chatReplySchema.parse(composeReply("Grounded comparison.", selected, "answer"));
    expect(reply.sources.length).toBe(selected.length);
    expect(reply.followUps).toHaveLength(2);
  });

  it("covers CDN, cache, and read replica without duplicating lesson families", () => {
    const selectedIds = ids("Should I add a CDN, a cache, or a read replica first?");
    expect(selectedIds.length).toBeGreaterThanOrEqual(3);
    expect(selectedIds.length).toBeLessThanOrEqual(4);
    expect(selectedIds).toEqual(expect.arrayContaining(["comp-cdn", "cache", "replica"]));
  });

  it("rejects more than 4 sources in chatReplySchema", () => {
    const five = TOPICS.slice(0, 5).map(({ id, title, text }) => ({ id, title, excerpt: text }));
    expect(chatReplySchema.safeParse({ kind: "answer", answer: "Test", sources: five, followUps: [] }).success).toBe(false);
  });
});
