import { Injectable } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppException } from "@/common/errors";
import {
  CreateRegionDto,
  PatchRegionDto,
  RunRegionDto,
  DuplicateRegionDto,
} from "@/modules/region-lab/region.dto";
import {
  frozenSnapshot,
  resolveScenario,
  profiles,
  experimentCursor,
  parseExperimentCursor,
  REGION_POLICY,
  type FrozenRegionSnapshot,
} from "@/modules/region-lab/region-policy";
type RunRow = {
  id: string;
  owner_id: string;
  experiment_id: string;
  experiment_revision: number;
  request_id: string;
  input_hash: string;
  engine_version: string;
  snapshot: FrozenRegionSnapshot;
  status: string;
  result: unknown;
  failure: unknown;
  lease_token: string | null;
  lease_expires_at: Date | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
};
export type ClaimedRegionRun = RunRow & { lease_token: string };
async function sql(
  connection: { query: (text: string, values?: any[]) => Promise<any> },
  text: string,
  values?: any[],
): Promise<any[]> {
  const result = await connection.query(text, values);
  return Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === "number"
    ? result[0]
    : result;
}
const absent = () =>
  new AppException("NOT_FOUND", "Region Lab record not found");
const conflict = (reason: string) =>
  new AppException("CONFLICT", "Region Lab revision or lifecycle changed", {
    reason,
  });
@Injectable()
export class RegionStore {
  constructor(readonly db: DataSource) {}
  async active(
    owner: string,
    m: EntityManager = this.db.manager,
    lock = false,
  ) {
    const [u] = await sql(
      m,
      `SELECT id FROM users WHERE id=$1 AND account_status='active' ${lock ? "FOR SHARE" : ""}`,
      [owner],
    );
    if (!u) throw new AppException("UNAUTHENTICATED", "Account is not active");
  }
  private async locked<T>(owner: string, fn: (m: EntityManager) => Promise<T>) {
    return this.db.transaction(async (m) => {
      await sql(
        m,
        "SELECT pg_advisory_xact_lock(hashtext('sf-region-lab-admission'))",
      );
      await this.active(owner, m, true);
      return fn(m);
    });
  }
  private async owned(
    owner: string,
    id: string,
    m: EntityManager = this.db.manager,
  ) {
    const [r] = await sql(
      m,
      "SELECT * FROM region_lab_experiments WHERE id=$1 AND owner_id=$2",
      [id, owner],
    );
    if (!r) throw absent();
    return r;
  }
  private revision(current: number, wanted: number) {
    if (current !== wanted) throw conflict("REVISION_MISMATCH");
  }
  private async version(m: EntityManager, id: string, revision: number) {
    const [v] = await sql(
      m,
      "SELECT * FROM region_lab_versions WHERE experiment_id=$1 AND revision=$2",
      [id, revision],
    );
    if (!v) throw absent();
    return v;
  }
  private async source(
    m: EntityManager,
    owner: string,
    source: CreateRegionDto["sourceDesign"],
  ) {
    if (source) {
      const [s] = await sql(
        m,
        "SELECT v.id FROM design_versions v JOIN designs d ON d.id=v.design_id WHERE d.id=$1 AND d.owner_id=$2 AND v.revision=$3",
        [source.id, owner, source.revision],
      );
      if (!s) throw absent();
    }
  }
  private async insert(
    m: EntityManager,
    owner: string,
    name: string,
    description: string,
    snapshot: FrozenRegionSnapshot,
    sourceDesign: unknown,
  ) {
    const [{ count }] = await sql(
      m,
      "SELECT count(*)::int AS count FROM region_lab_experiments WHERE owner_id=$1",
      [owner],
    );
    if (count >= REGION_POLICY.maxExperiments)
      throw new AppException(
        "RATE_LIMITED",
        "Region Lab experiment limit reached",
      );
    const [e] = await sql(
      m,
      "INSERT INTO region_lab_experiments(owner_id,name,description) VALUES($1,$2,$3) RETURNING *",
      [owner, name, description],
    );
    await sql(
      m,
      "INSERT INTO region_lab_versions(experiment_id,revision,snapshot,input_hash) VALUES($1,1,$2,$3)",
      [
        e.id,
        { ...snapshot, name, description, sourceDesign: sourceDesign ?? null },
        snapshot.inputHash,
      ],
    );
    return this.view(e, { ...snapshot, sourceDesign: sourceDesign ?? null });
  }
  private view(e: any, s: any) {
    return {
      id: e.id,
      name: e.name,
      description: e.description,
      revision: e.revision,
      createdAt: e.created_at.toISOString(),
      updatedAt: e.updated_at.toISOString(),
      scenario: s.scenario,
      sourceDesign: s.sourceDesign ?? null,
      engineVersion: s.engineVersion,
      calibration: "uncalibrated",
    };
  }
  async create(owner: string, dto: CreateRegionDto) {
    const snapshot = frozenSnapshot(dto.scenario);
    return this.locked(owner, async (m) => {
      await this.source(m, owner, dto.sourceDesign);
      return this.insert(
        m,
        owner,
        dto.name,
        dto.description,
        snapshot,
        dto.sourceDesign,
      );
    });
  }
  async get(owner: string, id: string) {
    await this.active(owner);
    const e = await this.owned(owner, id);
    const v = await this.version(this.db.manager, id, e.revision);
    return this.view(e, v.snapshot);
  }
  async list(owner: string, raw: unknown) {
    await this.active(owner);
    const q = this.query(
      z.strictObject({
        limit: z.coerce.number().int().min(1).max(20).default(20),
        cursor: z.string().max(1536).optional(),
        q: z.string().max(100).optional(),
        sort: z.enum(["created", "updated", "name", "revision"]).default("created"),
        schemaVersion: z.enum(["all", "1", "2"]).default("all"),
      }),
      raw,
    );
    const search = (q.q ?? "").trim();
    const filters = {
      sort: q.sort,
      q: search,
      schemaVersion: q.schemaVersion,
    };
    const after = parseExperimentCursor(q.cursor, owner, filters);

    const filterWhere: string[] = ["e.owner_id=$1"];
    const filterValues: unknown[] = [owner];
    if (search.length > 0) {
      const escaped = search.replace(/[\\%_]/g, "\\$&");
      filterValues.push(`%${escaped}%`);
      const idx = filterValues.length;
      filterWhere.push(
        `(e.name ILIKE $${idx} ESCAPE '\\' OR e.description ILIKE $${idx} ESCAPE '\\')`,
      );
    }
    if (q.schemaVersion !== "all") {
      filterValues.push(Number(q.schemaVersion));
      filterWhere.push(
        `COALESCE((v.snapshot->'scenario'->>'schemaVersion')::int,1)=$${filterValues.length}::int`,
      );
    }

    const pageWhere = [...filterWhere];
    const pageValues: unknown[] = [...filterValues];
    let orderBy: string;
    let cursorAtExpr: string;
    if (q.sort === "updated") {
      cursorAtExpr = `to_char(e.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
      orderBy = "ORDER BY e.updated_at DESC,e.id DESC";
      if (after && after.sort === "updated") {
        pageValues.push(after.at, after.id);
        pageWhere.push(
          `(e.updated_at,e.id)<($${pageValues.length - 1}::timestamptz,$${pageValues.length}::uuid)`,
        );
      }
    } else if (q.sort === "name") {
      cursorAtExpr = `to_char(e.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
      orderBy = "ORDER BY LOWER(e.name) ASC,e.name ASC,e.id ASC";
      if (after && after.sort === "name") {
        pageValues.push(after.nameLower, after.name, after.id);
        pageWhere.push(
          `(LOWER(e.name),e.name,e.id)>($${pageValues.length - 2}::text,$${pageValues.length - 1}::text,$${pageValues.length}::uuid)`,
        );
      }
    } else if (q.sort === "revision") {
      cursorAtExpr = `to_char(e.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
      orderBy = "ORDER BY e.revision DESC,e.updated_at DESC,e.id DESC";
      if (after && after.sort === "revision") {
        pageValues.push(after.revision, after.at, after.id);
        pageWhere.push(
          `(e.revision,e.updated_at,e.id)<($${pageValues.length - 2}::int,$${pageValues.length - 1}::timestamptz,$${pageValues.length}::uuid)`,
        );
      }
    } else {
      cursorAtExpr = `to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
      orderBy = "ORDER BY e.created_at DESC,e.id DESC";
      if (after && after.sort === "created") {
        pageValues.push(after.at, after.id);
        pageWhere.push(
          `(e.created_at,e.id)<($${pageValues.length - 1}::timestamptz,$${pageValues.length}::uuid)`,
        );
      }
    }
    pageValues.push(q.limit + 1);
    const limitParam = `$${pageValues.length}`;

    const rows = await sql(
      this.db,
      `SELECT e.*,${cursorAtExpr} AS cursor_at,LOWER(e.name) AS name_lower,v.snapshot->>'engineVersion' AS engine_version,COALESCE((v.snapshot->'scenario'->>'schemaVersion')::int,1) AS schema_version,CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'graph'->'nodes')='array' THEN jsonb_array_length(v.snapshot->'scenario'->'graph'->'nodes') ELSE 0 END AS node_count,CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'graph'->'edges')='array' THEN jsonb_array_length(v.snapshot->'scenario'->'graph'->'edges') ELSE 0 END AS edge_count,CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'regions')='array' THEN ARRAY(SELECT jsonb_array_elements_text(v.snapshot->'scenario'->'regions')) ELSE ARRAY[]::text[] END AS regions,CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'workload'->'baselineRps')='number' THEN (v.snapshot->'scenario'->'workload'->>'baselineRps')::double precision ELSE NULL END AS baseline_rps FROM region_lab_experiments e JOIN region_lab_versions v ON v.experiment_id=e.id AND v.revision=e.revision WHERE ${pageWhere.join(" AND ")} ${orderBy} LIMIT ${limitParam}`,
      pageValues,
    );

    const [summaryRow] = await sql(
      this.db,
      `SELECT COUNT(*)::int AS total_experiments,COALESCE(SUM(e.revision),0)::int AS total_revisions,COUNT(*) FILTER (WHERE COALESCE((v.snapshot->'scenario'->>'schemaVersion')::int,1)=1)::int AS v1_count,COUNT(*) FILTER (WHERE COALESCE((v.snapshot->'scenario'->>'schemaVersion')::int,1)=2)::int AS v2_count,COALESCE(SUM(CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'graph'->'nodes')='array' THEN jsonb_array_length(v.snapshot->'scenario'->'graph'->'nodes') ELSE 0 END),0)::int AS total_nodes,COALESCE(SUM(CASE WHEN jsonb_typeof(v.snapshot->'scenario'->'graph'->'edges')='array' THEN jsonb_array_length(v.snapshot->'scenario'->'graph'->'edges') ELSE 0 END),0)::int AS total_edges FROM region_lab_experiments e JOIN region_lab_versions v ON v.experiment_id=e.id AND v.revision=e.revision WHERE e.owner_id=$1`,
      [owner],
    );
    const summary = {
      totalExperiments: Number(summaryRow?.total_experiments ?? 0),
      totalRevisions: Number(summaryRow?.total_revisions ?? 0),
      v1Count: Number(summaryRow?.v1_count ?? 0),
      v2Count: Number(summaryRow?.v2_count ?? 0),
      totalNodes: Number(summaryRow?.total_nodes ?? 0),
      totalEdges: Number(summaryRow?.total_edges ?? 0),
    };

    let filteredCount = summary.totalExperiments;
    if (search.length > 0 || q.schemaVersion !== "all") {
      const [countRow] = await sql(
        this.db,
        `SELECT COUNT(*)::int AS filtered_count FROM region_lab_experiments e JOIN region_lab_versions v ON v.experiment_id=e.id AND v.revision=e.revision WHERE ${filterWhere.join(" AND ")}`,
        filterValues,
      );
      filteredCount = Number(countRow?.filtered_count ?? 0);
    }

    const items = rows.slice(0, q.limit).map((e: any) => ({
      id: e.id,
      name: e.name,
      description: e.description,
      revision: Number(e.revision),
      createdAt: e.created_at.toISOString(),
      updatedAt: e.updated_at.toISOString(),
      engineVersion: e.engine_version,
      calibration: "uncalibrated",
      schemaVersion: Number(e.schema_version) === 2 ? 2 : 1,
      nodeCount: Number(e.node_count ?? 0),
      edgeCount: Number(e.edge_count ?? 0),
      regions: Array.isArray(e.regions) ? e.regions : [],
      baselineRps:
        e.baseline_rps === null || e.baseline_rps === undefined
          ? null
          : Number(e.baseline_rps),
    }));
    return {
      items,
      nextCursor:
        rows.length > q.limit
          ? experimentCursor(owner, filters, rows[q.limit - 1])
          : null,
      totalCount: summary.totalExperiments,
      filteredCount,
      summary,
    };
  }
  async patch(owner: string, id: string, dto: PatchRegionDto) {
    return this.locked(owner, async (m) => {
      const e = await this.owned(owner, id, m);
      this.revision(e.revision, dto.expectedRevision);
      if (e.revision >= REGION_POLICY.maxVersions)
        throw new AppException(
          "RATE_LIMITED",
          "Region Lab version limit reached",
        );
      const v = await this.version(m, id, e.revision),
        snapshot = frozenSnapshot(dto.scenario ?? v.snapshot.scenario);
      const name = dto.name ?? e.name,
        description = dto.description ?? e.description;
      const [updated] = await sql(
        m,
        "UPDATE region_lab_experiments SET revision=revision+1,name=$2,description=$3,updated_at=now() WHERE id=$1 RETURNING *",
        [id, name, description],
      );
      await sql(
        m,
        "INSERT INTO region_lab_versions(experiment_id,revision,snapshot,input_hash) VALUES($1,$2,$3,$4)",
        [
          id,
          updated.revision,
          {
            ...snapshot,
            name,
            description,
            sourceDesign: v.snapshot.sourceDesign ?? null,
          },
          snapshot.inputHash,
        ],
      );
      return this.view(updated, {
        ...snapshot,
        sourceDesign: v.snapshot.sourceDesign ?? null,
      });
    });
  }
  async duplicate(owner: string, id: string, dto: DuplicateRegionDto) {
    return this.locked(owner, async (m) => {
      const e = await this.owned(owner, id, m);
      this.revision(e.revision, dto.expectedRevision);
      const v = await this.version(m, id, e.revision);
      return this.insert(
        m,
        owner,
        dto.name,
        e.description,
        frozenSnapshot(v.snapshot.scenario),
        v.snapshot.sourceDesign,
      );
    });
  }
  async versions(owner: string, id: string, raw: unknown) {
    await this.active(owner);
    await this.owned(owner, id);
    const q = this.query(
      z.strictObject({
        beforeRevision: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(20).default(20),
      }),
      raw,
    );
    const rows = await sql(
      this.db,
      "SELECT revision,snapshot,input_hash,created_at FROM region_lab_versions WHERE experiment_id=$1 AND revision<$2 ORDER BY revision DESC LIMIT $3",
      [id, q.beforeRevision ?? 2147483647, q.limit + 1],
    );
    return {
      items: rows
        .slice(0, q.limit)
        .map((r: any) => ({
          revision: r.revision,
          scenario: r.snapshot.scenario,
          name: r.snapshot.name,
          description: r.snapshot.description,
          inputHash: r.input_hash,
          createdAt: r.created_at.toISOString(),
        })),
      nextCursor:
        rows.length > q.limit ? String(rows[q.limit - 1].revision) : null,
    };
  }
  private async remember(m: EntityManager, experiment: string) {
    await sql(
      m,
      "UPDATE region_lab_requests q SET last_status=r.status FROM region_lab_runs r WHERE q.current_run_id=r.id AND r.experiment_id=$1",
      [experiment],
    );
  }
  async remove(owner: string, id: string, revision: number) {
    await this.locked(owner, async (m) => {
      const e = await this.owned(owner, id, m);
      this.revision(e.revision, revision);
      const [{ busy }] = await sql(
        m,
        "SELECT count(*)::int AS busy FROM region_lab_runs WHERE experiment_id=$1 AND status IN ('queued','running')",
        [id],
      );
      if (busy) throw conflict("ACTIVE_RUN");
      await this.remember(m, id);
      await sql(
        m,
        "DELETE FROM region_lab_experiments WHERE id=$1 AND owner_id=$2",
        [id, owner],
      );
    });
  }
  async catalog(owner: string, raw: unknown) {
    await this.active(owner);
    const q = this.query(
      z.strictObject({
        component: z.string().max(20).optional(),
        limit: z.coerce.number().int().min(1).max(36).default(36),
      }),
      raw,
    );
    const all = profiles();
    if (q.component && !all.some((p) => p.component === q.component))
      throw new AppException(
        "VALIDATION_FAILED",
        "Unknown reference component",
      );
    return {
      items: all
        .filter((p) => !q.component || p.component === q.component)
        .slice(0, q.limit),
      nextCursor: null,
      calibration: "uncalibrated",
    };
  }
  async validate(owner: string, raw: unknown) {
    await this.active(owner);
    const s = resolveScenario(raw);
    return {
      valid: true,
      inputHash: s.inputHash,
      estimatedEvents: s.estimatedEvents,
      calibration: "uncalibrated",
      engineCapabilities: [
        "regional-network",
        "observed-routing",
        "application-outage",
        "bounded-retries",
      ],
      issues: [],
    };
  }
  query<T>(schema: z.ZodType<T>, raw: unknown): T {
    const q = schema.safeParse(raw);
    if (!q.success)
      throw new AppException("VALIDATION_FAILED", "Invalid Region Lab query");
    return q.data;
  }
  runView(r: RunRow) {
    return {
      id: r.id,
      experimentId: r.experiment_id,
      experimentRevision: r.experiment_revision,
      experimentName:r.snapshot.metadata?.name??null,
      inputHash: r.input_hash,
      engineVersion: r.engine_version,
      status: r.status,
      progressRatio: r.status === "completed" ? 1 : 0,
      repetitions:r.snapshot.scenario.runOptions.repetitions,
      availableSides:r.snapshot.scenario.runOptions.mode==="paired"?["baseline","outage"]:[r.snapshot.scenario.runOptions.mode],
      createdAt: r.created_at.toISOString(),
      ...(r.started_at ? { startedAt: r.started_at.toISOString() } : {}),
      ...(r.finished_at ? { completedAt: r.finished_at.toISOString() } : {}),
      ...(r.failure ? { failure: r.failure } : {}),
      retained: true,
      calibration: "uncalibrated",
    };
  }
  async getRun(owner: string, id: string) {
    await this.active(owner);
    const [r] = await sql(
      this.db,
      "SELECT * FROM region_lab_runs WHERE id=$1 AND owner_id=$2",
      [id, owner],
    );
    if (!r) throw absent();
    return this.runView(r);
  }
  async submit(owner: string, id: string, dto: RunRegionDto) {
    return this.locked(owner, async (m) => {
      const [old] = await sql(
        m,
        "SELECT * FROM region_lab_requests WHERE owner_id=$1 AND request_id=$2",
        [owner, dto.requestId],
      );
      if (old) {
        if (
          old.experiment_id !== id ||
          old.experiment_revision !== dto.expectedRevision
        )
          throw conflict("REQUEST_ID_REUSED");
        const [r] = old.current_run_id
          ? await sql(
              m,
              "SELECT * FROM region_lab_runs WHERE id=$1 AND owner_id=$2",
              [old.current_run_id, owner],
            )
          : [];
        return {
          replayed: true,
          run: r
            ? this.runView(r)
            : {
                id: old.original_run_id,
                experimentId: id,
                experimentRevision: old.experiment_revision,
                inputHash: old.input_hash,
                status: old.last_status,
                retained: false,
                resultExpired: true,
              },
          statusUrl: "/v1/region-lab/runs/" + old.original_run_id,
        };
      }
      const e = await this.owned(owner, id, m);
      this.revision(e.revision, dto.expectedRevision);
      const v = await this.version(m, id, e.revision);
      const snapshot = {...frozenSnapshot(v.snapshot.scenario),metadata:{name:e.name,description:e.description,sourceDesign:v.snapshot.sourceDesign??null}};
      const [{ queued }] = await sql(
        m,
        "SELECT count(*)::int AS queued FROM region_lab_runs WHERE owner_id=$1 AND status='queued'",
        [owner],
      );
      const [{ global }] = await sql(
        m,
        "SELECT count(*)::int AS global FROM region_lab_runs WHERE status='queued'",
      );
      if (
        queued >= REGION_POLICY.ownerQueued ||
        global >= REGION_POLICY.globalQueued
      )
        throw new AppException("RATE_LIMITED", "Region Lab queue is full", {
          reason: "REGION_QUEUE_FULL",
        });
      const [{ count }] = await sql(
        m,
        "SELECT count(*)::int AS count FROM region_lab_runs WHERE experiment_id=$1",
        [id],
      );
      if (count >= REGION_POLICY.maxRuns) {
        await this.remember(m, id);
        const pruned = await sql(
          m,
          "DELETE FROM region_lab_runs WHERE id=(SELECT id FROM region_lab_runs WHERE experiment_id=$1 AND status IN ('completed','failed','cancelled') ORDER BY created_at,id LIMIT 1) RETURNING id",
          [id],
        );
        if (!pruned.length)
          throw new AppException("RATE_LIMITED", "Retained run limit reached");
      }
      const [r] = await sql(
        m,
        "INSERT INTO region_lab_runs(owner_id,experiment_id,experiment_revision,request_id,input_hash,engine_version,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [
          owner,
          id,
          e.revision,
          dto.requestId,
          snapshot.inputHash,
          snapshot.engineVersion,
          snapshot,
        ],
      );
      await sql(
        m,
        "INSERT INTO region_lab_requests(owner_id,request_id,experiment_id,experiment_revision,input_hash,original_run_id,current_run_id) VALUES($1,$2,$3,$4,$5,$6,$6)",
        [owner, dto.requestId, id, e.revision, snapshot.inputHash, r.id],
      );
      return {
        replayed: false,
        run: this.runView(r),
        statusUrl: "/v1/region-lab/runs/" + r.id,
      };
    });
  }
  async cancel(owner: string, id: string) {
    return this.locked(owner, async (m) => {
      const [r] = await sql(
        m,
        "SELECT * FROM region_lab_runs WHERE id=$1 AND owner_id=$2",
        [id, owner],
      );
      if (!r) throw absent();
      if (!["queued", "running"].includes(r.status)) return this.runView(r);
      const [updated] = await sql(
        m,
        "UPDATE region_lab_runs SET status='cancelled',finished_at=now(),lease_token=NULL,lease_expires_at=NULL,worker_instance=NULL WHERE id=$1 AND status IN ('queued','running') RETURNING *",
        [id],
      );
      await sql(
        m,
        "UPDATE region_lab_requests SET last_status='cancelled' WHERE current_run_id=$1",
        [id],
      );
      return this.runView(updated);
    });
  }
  async claim(instance: string): Promise<ClaimedRegionRun | null> {
    return this.db.transaction(async (m) => {
      await sql(
        m,
        "SELECT pg_advisory_xact_lock(hashtext('sf-region-lab-admission'))",
      );
      const [slot] = await sql(
        m,
        "SELECT *,lease_expires_at>clock_timestamp() AS live FROM region_lab_execution_slot WHERE id=1 FOR UPDATE",
      );
      if (slot.run_id) {
        if (slot.live) return null;
        await sql(
          m,
          "UPDATE region_lab_runs SET status='failed',failure=$2,finished_at=now(),lease_token=NULL,lease_expires_at=NULL,worker_instance=NULL WHERE id=$1 AND status='running' AND lease_token=$3",
          [
            slot.run_id,
            {
              code: "WORKER_INTERRUPTED",
              message: "Execution lease expired; submit a new request to retry",
            },
            slot.lease_token,
          ],
        );
        await sql(
          m,
          "UPDATE region_lab_requests q SET last_status=r.status FROM region_lab_runs r WHERE q.current_run_id=r.id AND r.id=$1",
          [slot.run_id],
        );
        await sql(
          m,
          "UPDATE region_lab_execution_slot SET run_id=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=1",
        );
      }
      const [next] = await sql(
        m,
        "SELECT r.id,r.owner_id FROM region_lab_runs r JOIN users u ON u.id=r.owner_id WHERE r.status='queued' AND u.account_status='active' ORDER BY r.created_at,r.id LIMIT 1",
      );
      if (!next) return null;
      await this.active(next.owner_id, m, true);
      const token = randomUUID();
      const [r] = await sql(
        m,
        "UPDATE region_lab_runs SET status='running',started_at=now(),lease_token=$2,lease_expires_at=now()+interval '60 seconds',worker_instance=$3 WHERE id=$1 AND status='queued' RETURNING *",
        [next.id, token, instance],
      );
      if (!r) return null;
      await sql(
        m,
        "UPDATE region_lab_execution_slot SET run_id=$1,lease_token=$2,lease_expires_at=now()+interval '60 seconds' WHERE id=1",
        [r.id, token],
      );
      return r;
    });
  }
  async canContinue(id: string, token: string) {
    const [r] = await sql(
      this.db,
      "SELECT r.status,r.lease_token,u.account_status,r.lease_expires_at>clock_timestamp() AS lease_live FROM region_lab_runs r JOIN users u ON u.id=r.owner_id WHERE r.id=$1",
      [id],
    );
    return (
      !!r &&
      r.status === "running" &&
      r.lease_token === token &&
      r.account_status === "active" &&
      r.lease_live
    );
  }
  async finish(
    id: string,
    token: string,
    outcome: {
      result?: unknown;
      failure?: { code: string; message: string };
      cancelled?: boolean;
    },
  ) {
    return this.db.transaction(async (m) => {
      await sql(
        m,
        "SELECT pg_advisory_xact_lock(hashtext('sf-region-lab-admission'))",
      );
      const expired = () =>
        sql(
          m,
          "UPDATE region_lab_runs SET status='failed',failure=$3,finished_at=now(),lease_token=NULL,lease_expires_at=NULL,worker_instance=NULL WHERE id=$1 AND status='running' AND lease_token=$2 AND lease_expires_at<=clock_timestamp() RETURNING id",
          [
            id,
            token,
            {
              code: "WORKER_INTERRUPTED",
              message: "Execution lease expired; submit a new request to retry",
            },
          ],
        );
      const lost = await expired();
      const status = outcome.cancelled
        ? "cancelled"
        : outcome.failure
          ? "failed"
          : "completed";
      const rows = await sql(
        m,
        `UPDATE region_lab_runs SET status=$3,result=$4,failure=$5,finished_at=now(),lease_token=NULL,lease_expires_at=NULL,worker_instance=NULL WHERE id=$1 AND status='running' AND lease_token=$2 AND lease_expires_at>clock_timestamp() ${status === "completed" ? "AND EXISTS(SELECT 1 FROM users WHERE id=owner_id AND account_status='active')" : ""} RETURNING id`,
        [id, token, status, outcome.result ?? null, outcome.failure ?? null],
      );
      if (!rows.length) await expired();
      if (!rows.length)
        await sql(
          m,
          "UPDATE region_lab_runs SET status='cancelled',finished_at=now(),lease_token=NULL,lease_expires_at=NULL,worker_instance=NULL WHERE id=$1 AND status='running' AND lease_token=$2 AND NOT EXISTS(SELECT 1 FROM users WHERE id=owner_id AND account_status='active')",
          [id, token],
        );
      await sql(
        m,
        "UPDATE region_lab_requests q SET last_status=r.status FROM region_lab_runs r WHERE q.current_run_id=r.id AND r.id=$1",
        [id],
      );
      await sql(
        m,
        "UPDATE region_lab_execution_slot SET run_id=NULL,lease_token=NULL,lease_expires_at=NULL WHERE id=1 AND run_id=$1 AND lease_token=$2",
        [id, token],
      );
      return !lost.length && rows.length === 1;
    });
  }
}
