jest.mock("@/config", () => ({ appConfig: { env: {} } }));
import "reflect-metadata";
import { InvestigationModelController, InvestigationModelCreateDto } from "./investigation-model.controller";
import { InvestigationModelService } from "./investigation-model.service";
import { HEADERS_METADATA } from "@nestjs/common/constants";
import type { AuthUser } from "@/common/interfaces/auth-user.interface";
import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
const id = "00000000-0000-4000-8000-000000000001";
describe("Investigation model HTTP boundary", () => {
 it("rejects client-supplied owner identity", () => { expect(InvestigationModelCreateDto.schema.safeParse({ investigationId: id, requestId: id, ownerId: id }).success).toBe(false); });
 it("forwards authenticated identity on every saved-state operation", async () => { const service = { get: jest.fn(), latest: jest.fn(), review: jest.fn() }; const c = new InvestigationModelController(service as unknown as InvestigationModelService), user = { id } as AuthUser, body = { expectedRequestHash: "a".repeat(64), reviewed: true as const }; c.get(user, id); c.latest(user,id); c.review(user,id,body); expect(service.get).toHaveBeenCalledWith(id,id); expect(service.latest).toHaveBeenCalledWith(id,id); expect(service.review).toHaveBeenCalledWith(id,id,body); });
 it("marks all optional-feature responses no-store", () => { for (const key of ["readiness", "get", "latest", "submit", "review"] as const) { const headers = Reflect.getMetadata(HEADERS_METADATA, InvestigationModelController.prototype[key]); expect(headers).toEqual(expect.arrayContaining([{ name: "Cache-Control", value: "no-store" }])); } });
 it("turns browser disconnect into cancellation and detaches its listener", async () => { const res = Object.assign(new EventEmitter(), { writableFinished: false, destroyed: false }); let observed: AbortSignal | undefined; const service = { submit: jest.fn(async (_owner, _dto, signal) => { observed = signal; res.emit("close"); return null; }) }; const c = new InvestigationModelController(service as unknown as InvestigationModelService); await c.submit({ id } as AuthUser, { investigationId: id, requestId: id }, { socket: { destroyed: false } } as Request, res as unknown as Response); expect(observed?.aborted).toBe(true); expect(res.listenerCount("close")).toBe(0); });
});
