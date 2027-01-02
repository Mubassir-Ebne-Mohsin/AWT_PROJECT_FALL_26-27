import { z } from "zod";

export const CHAT_OUTPUT_TOKENS = 512;
const question = z.string().max(1000).trim().min(1);
const answer = z.string().max(3000).trim().min(1);

// Stateless: up to three complete exchanges. No owner, model, system role, design or run identifiers.
export const chatRequestSchema = z.strictObject({
  message: question,
  history: z.array(z.strictObject({ question, answer })).max(3).optional(),
}).refine(({ history = [] }) => history.reduce((sum, turn) => sum + turn.question.length + turn.answer.length, 0) <= 6000,
  { path: ["history"], message: "Keep recent conversation within 6000 characters" });

export const chatReplySchema = z.strictObject({
  kind: z.enum(["answer", "clarification"]),
  answer,
  sources: z.array(z.strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string().min(1).max(120),
    excerpt: z.string().min(1).max(700),
    lesson: z.string().regex(/^\/learn\/[a-z0-9-]+$/).optional(),
  })).max(4),
  followUps: z.array(z.string().min(1).max(100)).max(2),
});
export const chatStatusSchema = z.strictObject({
  ready: z.boolean(),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ChatReply = z.infer<typeof chatReplySchema>;
export type ChatStatus = z.infer<typeof chatStatusSchema>;
