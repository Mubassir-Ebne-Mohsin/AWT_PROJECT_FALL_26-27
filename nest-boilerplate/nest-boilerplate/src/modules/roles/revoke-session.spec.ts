import "reflect-metadata";
import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { DataSource } from "typeorm";
import { IS_PUBLIC_KEY } from "@/common/decorators/public.decorator";
import { PERMISSION_KEY } from "@/common/decorators/permission.decorator";
import { AccountRole, Permission } from "@/common/enums/account-role.enum";
import { Role } from "@/common/enums/role.enum";
import { AuthGuard } from "@/common/guard/auth.guard";
import { TokenStore } from "@/modules/auth/token-store.service";
import { AccountRolesService } from "@/modules/roles/account-roles.service";
import { PermissionGuard } from "@/modules/roles/permission.guard";
import { FakeRedisCacheService } from "../../../test/fake-redis";

const TEST_SECRET = "synthetic-test-only-access-secret-0123456789";
const ACTOR = { id: "10000000-0000-4000-8000-000000000001", email: "admin@example.test" };
const TARGET_ID = "20000000-0000-4000-8000-000000000002";

function makeContext(opts: { token?: string; user?: { id: string; email: string; role: Role }; permission?: Permission }) {
  const req: Record<string, unknown> = {
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
    ...(opts.user ? { user: opts.user } : {}),
  };
  const reflector = {
    getAllAndOverride: (key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === PERMISSION_KEY) return opts.permission;
      return undefined;
    },
  } as unknown as Reflector;
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { req, reflector, ctx };
}

function makeFakeDb(initial: { roles: AccountRole[]; legacyRole?: Role; activeAdmins?: number; accountStatus?: "active" | "suspended"; sessionsRevokedAt?: Date | null }) {
  const state = {
    roles: new Set<AccountRole>(initial.roles.filter((r) => r !== AccountRole.USER)),
    legacyRole: initial.legacyRole ?? Role.USER,
    activeAdmins: initial.activeAdmins ?? 2,
    accountStatus: initial.accountStatus ?? "active",
    sessionsRevokedAt: initial.sessionsRevokedAt ?? null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    audit: [] as string[],
    updateCalls: 0,
  };
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("pg_advisory_xact_lock")) return [];
    if (sql.includes("array_agg(r.role)")) {
      return [{ legacy: state.legacyRole, granted: [...state.roles] }];
    }
    if (sql.includes("SELECT count(*)::int AS n FROM users")) {
      return [{ n: state.activeAdmins }];
    }
    if (sql.startsWith("DELETE FROM user_roles")) {
      state.roles.delete(params[1] as AccountRole);
      return [[], 1];
    }
    if (sql.includes("SET sessions_revoked_at = clock_timestamp()")) {
      state.updateCalls += 1;
      state.sessionsRevokedAt = new Date();
      return [[{ sessionsRevokedAt: state.sessionsRevokedAt }], 1];
    }
    if (sql.includes("SET role = 'user'")) {
      if (state.legacyRole === Role.ADMIN) state.legacyRole = Role.USER;
      return [[], 1];
    }
    if (sql.startsWith("INSERT INTO role_audit")) {
      state.audit.push(String(params[0]));
      return [];
    }
    throw new Error("Unexpected SQL in test: " + sql);
  });
  const manager = {
    query,
    findOneBy: jest.fn(async () => ({
      id: TARGET_ID,
      email: "target@example.test",
      displayName: "Target User",
      role: state.legacyRole,
      accountStatus: state.accountStatus,
      sessionsRevokedAt: state.sessionsRevokedAt,
      createdAt: state.createdAt,
    })),
  };
  const db = {
    manager,
    transaction: async (fn: (m: unknown) => Promise<unknown>) => fn(manager),
  } as unknown as DataSource;
  return { state, db, query };
}

describe("P1-001 role revocation session termination", () => {
  it("invalidates pre-revocation access JWTs (401) and denies removed permissions to a new valid session (403)", async () => {
    const fakeRedis = new FakeRedisCacheService();
    const tokens = new TokenStore(fakeRedis as never);
    const jwt = new JwtService({ secret: TEST_SECRET });
    const { state, db } = makeFakeDb({ roles: [AccountRole.ADMIN], legacyRole: Role.ADMIN, activeAdmins: 2 });
    const rolesService = new AccountRolesService(db, tokens);

    const nowSec = Math.floor(Date.now() / 1000);
    const oldToken = await jwt.signAsync(
      { typ: "access", sub: TARGET_ID, email: "target@example.test", role: Role.ADMIN, jti: "old-jti", iat: nowSec - 10 },
      { expiresIn: 900 },
    );
    const newToken = await jwt.signAsync(
      { typ: "access", sub: TARGET_ID, email: "target@example.test", role: Role.USER, jti: "new-jti", iat: nowSec + 1 },
      { expiresIn: 900 },
    );

    await rolesService.revoke(ACTOR, TARGET_ID, AccountRole.ADMIN);
    expect(state.sessionsRevokedAt).not.toBeNull();
    expect(state.roles.size).toBe(0);
    expect(state.legacyRole).toBe(Role.USER);
    expect(state.audit).toEqual(["revoke"]);

    const oldCtx = makeContext({ token: oldToken });
    const authGuard = new AuthGuard(oldCtx.reflector, jwt, tokens);
    await expect(authGuard.canActivate(oldCtx.ctx)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    const newCtx = makeContext({ token: newToken, permission: Permission.ADMIN_USERS_READ });
    await expect(authGuard.canActivate(newCtx.ctx)).resolves.toBe(true);
    const permissionGuard = new PermissionGuard(newCtx.reflector, rolesService);
    await expect(permissionGuard.canActivate(newCtx.ctx)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not invalidate sessions when role revocation fails validation, lookup, or last-admin protection", async () => {
    const fakeRedis = new FakeRedisCacheService();
    const tokens = new TokenStore(fakeRedis as never);
    const endSpy = jest.spyOn(tokens, "endSessions");
    const jwt = new JwtService({ secret: TEST_SECRET });
    const { state, db } = makeFakeDb({ roles: [AccountRole.ADMIN], legacyRole: Role.ADMIN, activeAdmins: 1 });
    const rolesService = new AccountRolesService(db, tokens);

    const token = await jwt.signAsync(
      { typ: "access", sub: TARGET_ID, email: "target@example.test", role: Role.ADMIN, jti: "live-jti" },
      { expiresIn: 900 },
    );

    await expect(rolesService.revoke(ACTOR, TARGET_ID, "not-a-role")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(rolesService.revoke(ACTOR, TARGET_ID, AccountRole.ADMIN)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(endSpy).not.toHaveBeenCalled();
    expect(state.updateCalls).toBe(0);

    const missingDb = {
      manager: { findOneBy: jest.fn(async () => null), query: jest.fn(async () => []) },
      transaction: async (fn: (m: unknown) => Promise<unknown>) => fn(missingDb.manager),
    } as unknown as DataSource;
    await expect(new AccountRolesService(missingDb, tokens).revoke(ACTOR, TARGET_ID, AccountRole.REVIEWER)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(endSpy).not.toHaveBeenCalled();

    const liveCtx = makeContext({ token });
    await expect(new AuthGuard(liveCtx.reflector, jwt, tokens).canActivate(liveCtx.ctx)).resolves.toBe(true);
  });

  it("fails with UNAVAILABLE on Redis error and re-applies the committed cutoff monotonically on retry", async () => {
    const fakeRedis = new FakeRedisCacheService();
    const tokens = new TokenStore(fakeRedis as never);
    const jwt = new JwtService({ secret: TEST_SECRET });
    const { state, db } = makeFakeDb({ roles: [AccountRole.REVIEWER] });
    const rolesService = new AccountRolesService(db, tokens);

    const nowSec = Math.floor(Date.now() / 1000);
    const oldToken = await jwt.signAsync(
      { typ: "access", sub: TARGET_ID, email: "target@example.test", role: Role.USER, jti: "retry-jti", iat: nowSec - 5 },
      { expiresIn: 900 },
    );

    const evalSpy = jest.spyOn(fakeRedis.client, "eval").mockRejectedValueOnce(new Error("redis unavailable"));
    await expect(rolesService.revoke(ACTOR, TARGET_ID, AccountRole.REVIEWER)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(state.roles.size).toBe(0);
    expect(state.sessionsRevokedAt).not.toBeNull();
    evalSpy.mockRestore();

    // Retry when role is already removed in DB: re-applies the committed cutoff without bumping updateCalls.
    await expect(rolesService.revoke(ACTOR, TARGET_ID, AccountRole.REVIEWER)).resolves.toEqual({
      userId: TARGET_ID,
      roles: [AccountRole.USER],
    });
    expect(state.updateCalls).toBe(1);
    expect(await tokens.sessionsEndedAt(TARGET_ID)).toBe(Math.floor(state.sessionsRevokedAt!.getTime() / 1000));

    const ctx = makeContext({ token: oldToken });
    await expect(new AuthGuard(ctx.reflector, jwt, tokens).canActivate(ctx.ctx)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
