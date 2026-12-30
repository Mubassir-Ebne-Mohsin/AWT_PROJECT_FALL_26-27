// Configuration parsing is tested without reading any real environment file.
jest.mock("dotenv", () => ({ config: jest.fn() }));
import { envSchema } from "@/config/app.config";
const base = { NODE_ENV: "test", DB_USER: "fixture", DB_PASSWORD: "fixture", DB_DATABASE: "fixture",
  JWT_ACCESS_SECRET: "fixture-access-secret-0123456789abcdef", JWT_REFRESH_SECRET: "fixture-refresh-secret-0123456789abcdef" };
describe("Investigation opt-in configuration", () => {
  it("stays off even when the earlier AI switch is on", () => {
    expect(envSchema.parse(base).AI_INVESTIGATION_ENABLED).toBe(false);
    expect(envSchema.parse({ ...base, AI_ENABLED: "true" }).AI_INVESTIGATION_ENABLED).toBe(false);
    expect(envSchema.parse({ ...base, AI_INVESTIGATION_ENABLED: "false" }).AI_INVESTIGATION_ENABLED).toBe(false);
  });
  it("accepts only explicit true/false and preserves the separate AI gate", () => {
    const parsed = envSchema.parse({ ...base, AI_INVESTIGATION_ENABLED: "true" });
    expect(parsed.AI_INVESTIGATION_ENABLED).toBe(true); expect(parsed.AI_ENABLED).toBe(false);
    expect(envSchema.safeParse({ ...base, AI_INVESTIGATION_ENABLED: "yes" }).success).toBe(false);
  });
});
