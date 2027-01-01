import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import * as argon2 from "argon2";
import { Repository } from "typeorm";
import { AppException } from "@/common/errors";
import { AuthUser } from "@/common/interfaces/auth-user.interface";
import {
  PAT_SCOPES,
  PatScope,
  PersonalAccessToken,
} from "@/modules/auth/entities/personal-access-token.entity";
import { TokenStore } from "@/modules/auth/token-store.service";
import { UsersService } from "@/modules/users/users.service";

export const PAT_TOKEN_PREFIX = "sf_pat_";
const MAX_ACTIVE_PATS_PER_USER = 20;
const PAT_REGEX = /^sf_pat_([a-f0-9]{12})_([a-f0-9]{48})$/;

export interface CreatePatInput {
  name: string;
  scopes: PatScope[];
  expiresInDays?: number | null;
}

export interface PatMetadata {
  id: string;
  name: string;
  prefix: string;
  scopes: PatScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedPat extends PatMetadata {
  token: string;
}

export interface VerifiedPat {
  user: AuthUser;
  patId: string;
  scopes: PatScope[];
}

export function isPatToken(token: string): boolean {
  return token.startsWith(PAT_TOKEN_PREFIX);
}

/**
 * Maps an HTTP method + normalized path to the required PAT scope.
 * Returns:
 * - `"*"` for endpoints any valid PAT may call (identity check `GET /v1/auth/me`)
 * - A specific `PatScope` for allowed StressForge / Region Lab routes
 * - `null` for routes that PATs are strictly forbidden from accessing (auth management, admin, AI, etc.)
 */
export function requiredScopeForRequest(
  method: string,
  rawPath: string,
): PatScope | "*" | null {
  const m = method.toUpperCase();
  const path = rawPath.split("?")[0].replace(/\/+$/, "") || "/";
  const p = path.startsWith("/v1/") ? path.slice(3) : path;

  if (m === "GET" && p === "/auth/me") return "*";

  // Hard block on auth management, admin, and AI routes (prevents PAT self-escalation & AI quota burn).
  if (p.startsWith("/auth") || p.startsWith("/admin") || p.startsWith("/ai")) {
    return null;
  }

  // Stateless simulation catalog & templates
  if (m === "GET" && (p === "/simulation/catalog" || p.startsWith("/templates"))) {
    return "designs:read";
  }

  // Stateless preview & deterministic simulation / analysis runs
  if (m === "POST" && p === "/simulation/preview") {
    return "simulation:run";
  }
  if (
    m === "POST" &&
    /^\/designs\/[^/]+\/(simulate|limits|fixes|ladder|what-if|validate)$/.test(p)
  ) {
    return "simulation:run";
  }

  // Designs CRUD
  if (p === "/designs" || p.startsWith("/designs/")) {
    if (m === "GET" || m === "HEAD") return "designs:read";
    if (m === "POST" || m === "PATCH" || m === "PUT" || m === "DELETE") {
      return "designs:write";
    }
    return null;
  }

  // Region Lab
  if (p === "/region-lab" || p.startsWith("/region-lab/")) {
    if (m === "GET" || m === "HEAD") return "region-lab:read";
    if (m === "POST" || m === "PATCH" || m === "PUT" || m === "DELETE") {
      return "region-lab:write";
    }
    return null;
  }

  return null;
}

function toMetadata(row: PersonalAccessToken): PatMetadata {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PatService {
  constructor(
    @InjectRepository(PersonalAccessToken)
    private readonly repo: Repository<PersonalAccessToken>,
    private readonly users: UsersService,
    private readonly tokens: TokenStore,
  ) {}

  async create(userId: string, input: CreatePatInput): Promise<CreatedPat> {
    const name = input.name.trim();
    if (!name || name.length > 80) {
      throw new AppException("VALIDATION_FAILED", "Token name must be 1 to 80 characters");
    }

    const uniqueScopes = [...new Set(input.scopes)];
    const invalid = uniqueScopes.filter(
      (s) => !(PAT_SCOPES as readonly string[]).includes(s),
    );
    if (uniqueScopes.length === 0 || invalid.length > 0) {
      throw new AppException("VALIDATION_FAILED", "Invalid or empty token scopes", {
        allowedScopes: [...PAT_SCOPES],
      });
    }

    const activeCount = await this.repo
      .createQueryBuilder("t")
      .where("t.user_id = :userId", { userId })
      .andWhere("t.revoked_at IS NULL")
      .getCount();
    if (activeCount >= MAX_ACTIVE_PATS_PER_USER) {
      throw new AppException(
        "VALIDATION_FAILED",
        `Maximum of ${MAX_ACTIVE_PATS_PER_USER} active personal access tokens reached`,
      );
    }

    const prefix = randomBytes(6).toString("hex");
    const secret = randomBytes(24).toString("hex");
    const rawToken = `${PAT_TOKEN_PREFIX}${prefix}_${secret}`;
    const tokenHash = await argon2.hash(rawToken);

    let expiresAt: Date | null = null;
    if (input.expiresInDays !== undefined && input.expiresInDays !== null) {
      const days = Number(input.expiresInDays);
      if (!Number.isFinite(days) || days < 1 || days > 365) {
        throw new AppException(
          "VALIDATION_FAILED",
          "expiresInDays must be between 1 and 365",
        );
      }
      expiresAt = new Date(Date.now() + Math.floor(days) * 86_400_000);
    }

    const saved = await this.repo.save(
      this.repo.create({
        userId,
        name,
        prefix,
        tokenHash,
        scopes: uniqueScopes,
        expiresAt,
        lastUsedAt: null,
        revokedAt: null,
      }),
    );

    return {
      ...toMetadata(saved),
      token: rawToken,
    };
  }

  async listForUser(userId: string): Promise<PatMetadata[]> {
    const rows = await this.repo.find({
      where: { userId },
      order: { createdAt: "DESC" },
    });
    return rows.map(toMetadata);
  }

  async revoke(userId: string, tokenId: string): Promise<{ revoked: true; id: string }> {
    const row = await this.repo.findOne({ where: { id: tokenId, userId } });
    if (!row) {
      throw new AppException("NOT_FOUND", "Personal access token not found");
    }
    if (!row.revokedAt) {
      row.revokedAt = new Date();
      await this.repo.save(row);
    }
    return { revoked: true, id: row.id };
  }

  async verify(rawToken: string): Promise<VerifiedPat> {
    const match = PAT_REGEX.exec(rawToken);
    if (!match) {
      throw new AppException("UNAUTHENTICATED", "Invalid personal access token");
    }
    const prefix = match[1];
    const row = await this.repo.findOne({ where: { prefix } });
    if (!row || row.revokedAt !== null) {
      throw new AppException("UNAUTHENTICATED", "Invalid or revoked personal access token");
    }
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
      throw new AppException("SESSION_EXPIRED", "Personal access token has expired");
    }

    const valid = await argon2.verify(row.tokenHash, rawToken);
    if (!valid) {
      throw new AppException("UNAUTHENTICATED", "Invalid personal access token");
    }

    if (await this.tokens.isUserBlocked(row.userId)) {
      throw new AppException("UNAUTHENTICATED", "Account is suspended");
    }

    const user = await this.users.findById(row.userId);
    if (!user || user.accountStatus !== "active") {
      throw new AppException("UNAUTHENTICATED", "Account is not active");
    }

    // Best-effort lastUsedAt stamp (throttled to avoid hammering Postgres on burst reads).
    const now = Date.now();
    if (!row.lastUsedAt || now - row.lastUsedAt.getTime() > 60_000) {
      void this.repo
        .update({ id: row.id }, { lastUsedAt: new Date(now) })
        .catch(() => undefined);
    }

    return {
      user: { id: user.id, email: user.email, role: user.role },
      patId: row.id,
      scopes: row.scopes,
    };
  }
}
