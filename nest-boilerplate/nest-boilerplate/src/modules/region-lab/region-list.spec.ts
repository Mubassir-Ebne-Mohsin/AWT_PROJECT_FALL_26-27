import { DataSource } from "typeorm";
import { AppException } from "@/common/errors";
import { RegionStore } from "@/modules/region-lab/region-store.service";
import {
  cursor as legacyCursor,
  parseCursor as parseLegacyCursor,
} from "@/modules/region-lab/region-policy";
import type { Scenario } from "@/modules/region-lab/region-policy";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Unit regression suite for RegionStore.list(owner, raw) search, sorting,
 * authoritative schema filtering, summary counts, and keyset cursor pagination.
 *
 * BOUNDARY NOTE: This test verifies SQL structure, parameter binding, escaping,
 * filtering, tie-breaking, and cursor validation against an in-memory SQL-faithful
 * mocked DataSource. Real PostgreSQL execution (planner behavior, collation,
 * jsonb operators, advisory locks, and concurrent writes) remains a separate
 * isolated-DB verification boundary.
 */

const STARTER: Scenario = JSON.parse(
  readFileSync(
    resolve(__dirname, "../../../../../web/src/lib/region-lab-starter.json"),
    "utf8",
  ),
);

function makeScenario(opts: {
  schemaVersion: 1 | 2;
  baselineRps: number;
  extraApp?: boolean;
  regions?: ("us-east" | "eu-west" | "ap-south")[];
}): Scenario {
  const s: any = structuredClone(STARTER);
  s.schemaVersion = opts.schemaVersion;
  s.engineContract =
    opts.schemaVersion === 2
      ? "region-lab-event-v2-draft"
      : "region-lab-event-v1-draft";
  s.workload.baselineRps = opts.baselineRps;
  if (opts.regions) s.regions = opts.regions;
  if (opts.extraApp) {
    s.graph.nodes.push({
      id: "us_app_2",
      label: "US app 2",
      type: "app",
      region: "us-east",
      x: 250,
      y: 90,
      profileId: "app_reference",
      profileVersion: 1,
      replicas: 1,
    });
    s.graph.edges.push({
      id: "us_db_2",
      from: "us_app_2",
      to: "primary",
      operationIds: ["browse"],
      dispatch: "all",
      weight: 1,
      mode: "sync",
    });
  }
  return s;
}

interface ExpRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

interface VerRow {
  experiment_id: string;
  revision: number;
  snapshot: {
    scenario: any;
    engineVersion: string;
    sourceDesign?: unknown;
  };
  input_hash: string;
}

function sqlLikeToRegex(pattern: string, escapeChar = "\\"): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === escapeChar && i + 1 < pattern.length) {
      const next = pattern[++i];
      out += next.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "%") {
      out += ".*";
    } else if (ch === "_") {
      out += ".";
    } else {
      out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  out += "$";
  return new RegExp(out, "is");
}

function comparePgIso(a: Date, bIso: string): number {
  const aMs = a.getTime();
  const bMs = Date.parse(bIso);
  if (aMs !== bMs) return aMs < bMs ? -1 : 1;
  // Microsecond fallback when encoded with 6 fractional digits
  const bMatch = bIso.match(/\.(\d+)Z$/);
  const bUs = bMatch ? Number(bMatch[1].padEnd(6, "0").slice(0, 6)) : a.getUTCMilliseconds() * 1000;
  const aUs = a.getUTCMilliseconds() * 1000;
  return aUs === bUs ? 0 : aUs < bUs ? -1 : 1;
}

function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function uuidFor(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

class InMemoryRegionDb {
  users = new Set<string>();
  experiments: ExpRow[] = [];
  versions: VerRow[] = [];
  recordedQueries: Array<{ text: string; values?: any[] }> = [];
  clock = Date.parse("2026-12-20T00:00:00.000Z");

  nextId = 900;

  query = async (text: string, values: any[] = []): Promise<any[]> => {
    this.recordedQueries.push({ text, values });

    if (text.includes("pg_advisory_xact_lock")) return [];

    if (text.startsWith("SELECT id FROM users WHERE id=$1")) {
      return this.users.has(values[0]) ? [{ id: values[0] }] : [];
    }

    if (text.startsWith("SELECT * FROM region_lab_experiments WHERE id=$1 AND owner_id=$2")) {
      const row = this.experiments.find(
        (e) => e.id === values[0] && e.owner_id === values[1],
      );
      return row ? [row] : [];
    }

    if (text.startsWith("SELECT * FROM region_lab_versions WHERE experiment_id=$1 AND revision=$2")) {
      const row = this.versions.find(
        (v) => v.experiment_id === values[0] && v.revision === values[1],
      );
      return row ? [row] : [];
    }

    if (text.startsWith("UPDATE region_lab_experiments SET revision=revision+1")) {
      const [id, name, description] = values;
      const row = this.experiments.find((e) => e.id === id);
      if (!row) return [];
      row.revision += 1;
      row.name = name;
      row.description = description;
      this.clock += 5000;
      row.updated_at = new Date(this.clock);
      return [row];
    }

    if (text.startsWith("INSERT INTO region_lab_versions")) {
      const [experiment_id, revision, snapshot, input_hash] = values;
      this.versions.push({ experiment_id, revision, snapshot, input_hash });
      return [];
    }

    // List summary query
    if (text.includes("AS total_experiments") && text.includes("AS v1_count")) {
      const owner = values[0];
      const joined = this.joinedForOwner(owner);
      return [
        {
          total_experiments: joined.length,
          total_revisions: joined.reduce((s, r) => s + r.e.revision, 0),
          v1_count: joined.filter((r) => r.schemaVersion === 1).length,
          v2_count: joined.filter((r) => r.schemaVersion === 2).length,
          total_nodes: joined.reduce((s, r) => s + r.nodeCount, 0),
          total_edges: joined.reduce((s, r) => s + r.edgeCount, 0),
        },
      ];
    }

    // List filtered count query
    if (text.includes("AS filtered_count")) {
      const filtered = this.applyFilters(text, values);
      return [{ filtered_count: filtered.length }];
    }

    // List main page query
    if (text.includes("AS schema_version") && text.includes("AS node_count")) {
      expect(text).not.toContain("DELETE ");
      const filtered = this.applyFilters(text, values);
      const after = this.applyCursor(text, values, filtered);

      if (text.includes("ORDER BY e.updated_at DESC,e.id DESC")) {
        after.sort(
          (a, b) =>
            b.e.updated_at.getTime() - a.e.updated_at.getTime() ||
            compareStrings(b.e.id, a.e.id),
        );
      } else if (text.includes("ORDER BY LOWER(e.name) ASC,e.name ASC,e.id ASC")) {
        after.sort(
          (a, b) =>
            compareStrings(a.e.name.toLowerCase(), b.e.name.toLowerCase()) ||
            compareStrings(a.e.name, b.e.name) ||
            compareStrings(a.e.id, b.e.id),
        );
      } else if (text.includes("ORDER BY e.revision DESC,e.updated_at DESC,e.id DESC")) {
        after.sort(
          (a, b) =>
            b.e.revision - a.e.revision ||
            b.e.updated_at.getTime() - a.e.updated_at.getTime() ||
            compareStrings(b.e.id, a.e.id),
        );
      } else if (text.includes("ORDER BY e.created_at DESC,e.id DESC")) {
        after.sort(
          (a, b) =>
            b.e.created_at.getTime() - a.e.created_at.getTime() ||
            compareStrings(b.e.id, a.e.id),
        );
      } else {
        throw new Error(`Unexpected ORDER BY in query: ${text}`);
      }

      const limitMatch = text.match(/LIMIT \$(\d+)/);
      const limit = limitMatch ? Number(values[Number(limitMatch[1]) - 1]) : 21;
      const useCreatedCursor = text.includes("to_char(e.created_at AT TIME ZONE 'UTC'");
      return after.slice(0, limit).map((r) => ({
        ...r.e,
        cursor_at: (useCreatedCursor ? r.e.created_at : r.e.updated_at)
          .toISOString()
          .replace(/\.(\d{3})Z$/, ".$1000Z"),
        name_lower: r.e.name.toLowerCase(),
        engine_version: r.v.snapshot.engineVersion,
        schema_version: r.schemaVersion,
        node_count: r.nodeCount,
        edge_count: r.edgeCount,
        regions: r.regions,
        baseline_rps: r.baselineRps,
      }));
    }

    throw new Error(`Unhandled mock SQL: ${text}`);
  };

  private joinedForOwner(owner: string) {
    return this.experiments
      .filter((e) => e.owner_id === owner)
      .map((e) => {
        const v = this.versions.find(
          (ver) => ver.experiment_id === e.id && ver.revision === e.revision,
        )!;
        const sc = v.snapshot.scenario;
        const schemaVersion = sc?.schemaVersion === 2 ? 2 : 1;
        return {
          e,
          v,
          schemaVersion,
          nodeCount: sc?.graph?.nodes?.length ?? 0,
          edgeCount: sc?.graph?.edges?.length ?? 0,
          regions: Array.isArray(sc?.regions) ? sc.regions : [],
          baselineRps:
            typeof sc?.workload?.baselineRps === "number"
              ? sc.workload.baselineRps
              : null,
        };
      });
  }

  private applyFilters(text: string, values: any[]) {
    const owner = values[0];
    let rows = this.joinedForOwner(owner);

    const ilikeMatch = text.match(
      /\(e\.name ILIKE \$(\d+) ESCAPE '\\' OR e\.description ILIKE \$\1 ESCAPE '\\'\)/,
    );
    if (ilikeMatch) {
      const pattern = String(values[Number(ilikeMatch[1]) - 1]);
      const re = sqlLikeToRegex(pattern, "\\");
      rows = rows.filter((r) => re.test(r.e.name) || re.test(r.e.description));
    } else if (text.includes("ILIKE")) {
      throw new Error(`Unexpected ILIKE clause (must use ESCAPE '\\'): ${text}`);
    }

    const schemaMatch = text.match(
      /COALESCE\(\(v\.snapshot->'scenario'->>'schemaVersion'\)::int,1\)=\$(\d+)::int/,
    );
    if (schemaMatch) {
      const target = Number(values[Number(schemaMatch[1]) - 1]);
      rows = rows.filter((r) => r.schemaVersion === target);
    }
    return rows;
  }

  private applyCursor(
    text: string,
    values: any[],
    rows: ReturnType<InMemoryRegionDb["joinedForOwner"]>,
  ) {
    const createdCursor = text.match(/\(e\.created_at,e\.id\)<\(\$(\d+)::timestamptz,\$(\d+)::uuid\)/);
    if (createdCursor) {
      const at = String(values[Number(createdCursor[1]) - 1]);
      const id = String(values[Number(createdCursor[2]) - 1]);
      return rows.filter((r) => {
        const cmp = comparePgIso(r.e.created_at, at);
        return cmp < 0 || (cmp === 0 && compareStrings(r.e.id, id) < 0);
      });
    }

    const updatedCursor = text.match(/\(e\.updated_at,e\.id\)<\(\$(\d+)::timestamptz,\$(\d+)::uuid\)/);
    if (updatedCursor) {
      const at = String(values[Number(updatedCursor[1]) - 1]);
      const id = String(values[Number(updatedCursor[2]) - 1]);
      return rows.filter((r) => {
        const cmp = comparePgIso(r.e.updated_at, at);
        return cmp < 0 || (cmp === 0 && compareStrings(r.e.id, id) < 0);
      });
    }

    const nameCursor = text.match(
      /\(LOWER\(e\.name\),e\.name,e\.id\)>\(\$(\d+)::text,\$(\d+)::text,\$(\d+)::uuid\)/,
    );
    if (nameCursor) {
      const nl = String(values[Number(nameCursor[1]) - 1]);
      const n = String(values[Number(nameCursor[2]) - 1]);
      const id = String(values[Number(nameCursor[3]) - 1]);
      return rows.filter((r) => {
        const c1 = compareStrings(r.e.name.toLowerCase(), nl);
        if (c1 !== 0) return c1 > 0;
        const c2 = compareStrings(r.e.name, n);
        if (c2 !== 0) return c2 > 0;
        return compareStrings(r.e.id, id) > 0;
      });
    }

    const revCursor = text.match(
      /\(e\.revision,e\.updated_at,e\.id\)<\(\$(\d+)::int,\$(\d+)::timestamptz,\$(\d+)::uuid\)/,
    );
    if (revCursor) {
      const rev = Number(values[Number(revCursor[1]) - 1]);
      const at = String(values[Number(revCursor[2]) - 1]);
      const id = String(values[Number(revCursor[3]) - 1]);
      return rows.filter((r) => {
        if (r.e.revision !== rev) return r.e.revision < rev;
        const cmp = comparePgIso(r.e.updated_at, at);
        return cmp < 0 || (cmp === 0 && compareStrings(r.e.id, id) < 0);
      });
    }

    return rows;
  }

  manager = { query: this.query };

  async transaction<T>(fn: (m: any) => Promise<T>): Promise<T> {
    return fn(this.manager);
  }
}

function buildFixture() {
  const db = new InMemoryRegionDb();
  const ownerA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const ownerB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  db.users.add(ownerA);
  db.users.add(ownerB);

  const baseMs = Date.parse("2026-12-01T10:00:00.000Z");

  // Seed 26 experiments for owner A covering:
  // - older items beyond original page 1 (20)
  // - equal created_at & updated_at timestamps
  // - duplicate & mixed-case names
  // - equal revisions
  // - mixed V1 and V2 schemaVersion (with varying node/edge counts & baselineRps)
  // - literal SQL wildcard characters % and _
  const seedA: Array<{
    n: number;
    name: string;
    description: string;
    rev: number;
    createdOffset: number;
    updatedOffset: number;
    schemaVersion: 1 | 2;
    baselineRps: number;
    extraApp?: boolean;
  }> = [];

  for (let i = 1; i <= 26; i++) {
    let name = `Experiment ${String(i).padStart(2, "0")}`;
    let description = `Synthetic topology #${i}`;
    let rev = (i % 4) + 1;
    let createdOffset = i * 10_000;
    let updatedOffset = i * 10_000;
    let schemaVersion: 1 | 2 = i % 3 === 0 ? 2 : 1;
    let extraApp = i % 5 === 0;

    if (i === 1) {
      name = "Needle Exact Beyond Twenty";
      description = "Oldest item so it sits past page 1 under default created DESC";
      rev = 1;
      createdOffset = 1_000;
      updatedOffset = 1_000;
      schemaVersion = 2;
    } else if (i === 2) {
      name = "Archive Node";
      description = "Contains hidden-description-token only in description";
      rev = 1;
      createdOffset = 2_000;
      updatedOffset = 2_000;
      schemaVersion = 1;
    } else if (i === 3) {
      name = "100% literal_match check";
      description = "Tests escaping of percent and underscore wildcards";
      schemaVersion = 2;
    } else if (i === 4) {
      name = "1000 literalXmatch decoy";
      description = "Must NOT match escaped percent or underscore searches";
      schemaVersion = 1;
    } else if (i === 5 || i === 6) {
      name = "Shared Tiebreaker";
      createdOffset = 50_000;
      updatedOffset = 50_000;
      rev = 3;
    } else if (i === 7) {
      name = "alpha case";
      createdOffset = 60_000;
      updatedOffset = 60_000;
      rev = 3;
    } else if (i === 8) {
      name = "Alpha case";
      createdOffset = 60_000;
      updatedOffset = 60_000;
      rev = 3;
    } else if (i === 9) {
      name = "Edit To Bubble First";
      description = "Will be patched to test sort=updated";
      createdOffset = 3_000;
      updatedOffset = 3_000;
      rev = 2;
    }

    seedA.push({
      n: i,
      name,
      description,
      rev,
      createdOffset,
      updatedOffset,
      schemaVersion,
      baselineRps: 100 + i * 10,
      extraApp,
    });
  }

  for (const item of seedA) {
    const id = uuidFor(item.n);
    const sc = makeScenario({
      schemaVersion: item.schemaVersion,
      baselineRps: item.baselineRps,
      extraApp: item.extraApp,
    });
    db.experiments.push({
      id,
      owner_id: ownerA,
      name: item.name,
      description: item.description,
      revision: item.rev,
      created_at: new Date(baseMs + item.createdOffset),
      updated_at: new Date(baseMs + item.updatedOffset),
    });
    db.versions.push({
      experiment_id: id,
      revision: item.rev,
      snapshot: {
        scenario: sc,
        engineVersion: item.schemaVersion === 2 ? "region-v2" : "region-v1",
      },
      input_hash: `hash-${item.n}`,
    });
  }

  // Owner B: 3 isolated records including matching name/description text
  for (let i = 1; i <= 3; i++) {
    const id = uuidFor(100 + i);
    const sc = makeScenario({ schemaVersion: i === 1 ? 2 : 1, baselineRps: 500 });
    db.experiments.push({
      id,
      owner_id: ownerB,
      name: `Needle Exact Beyond Twenty B${i}`,
      description: "hidden-description-token 100% literal_match",
      revision: 10,
      created_at: new Date(baseMs + 999_000 + i * 1000),
      updated_at: new Date(baseMs + 999_000 + i * 1000),
    });
    db.versions.push({
      experiment_id: id,
      revision: 10,
      snapshot: {
        scenario: sc,
        engineVersion: i === 1 ? "region-v2" : "region-v1",
      },
      input_hash: `hash-b-${i}`,
    });
  }

  const store = new RegionStore(db as unknown as DataSource);
  return { db, store, ownerA, ownerB, seedA };
}

async function drainAll(
  store: RegionStore,
  owner: string,
  params: Record<string, unknown>,
) {
  const seen: any[] = [];
  let cursor: string | undefined;
  let pages = 0;
  while (true) {
    pages++;
    const page = await store.list(owner, {
      ...params,
      ...(cursor ? { cursor } : {}),
    });
    seen.push(...page.items);
    if (!page.nextCursor) return { seen, pages, lastPage: page };
    cursor = page.nextCursor;
    if (pages > 50) throw new Error("Infinite pagination loop detected");
  }
}

describe("RegionStore.list server-side search, sorting, filtering & cursor pagination (mocked DataSource)", () => {
  it("1. finds exact-name match stored beyond original first 20 items", async () => {
    const { store, ownerA } = buildFixture();
    const defaultPage1 = await store.list(ownerA, { limit: 20 });
    expect(defaultPage1.items).toHaveLength(20);
    expect(
      defaultPage1.items.some((e) => e.name === "Needle Exact Beyond Twenty"),
    ).toBe(false);

    const searchRes = await store.list(ownerA, {
      q: "Needle Exact Beyond Twenty",
      limit: 20,
    });
    expect(searchRes.items.map((e) => e.name)).toEqual([
      "Needle Exact Beyond Twenty",
    ]);
    expect(searchRes.filteredCount).toBe(1);
    expect(searchRes.totalCount).toBe(26);
    expect(searchRes.nextCursor).toBeNull();
  });

  it("2. matches description-only text on a later page, trims whitespace, and escapes % and _ wildcards", async () => {
    const { store, ownerA } = buildFixture();

    const descRes = await store.list(ownerA, {
      q: "  hidden-description-token  ",
    });
    expect(descRes.items.map((e) => e.name)).toEqual(["Archive Node"]);
    expect(descRes.filteredCount).toBe(1);

    const pctRes = await store.list(ownerA, { q: "100%" });
    expect(pctRes.items.map((e) => e.name)).toEqual([
      "100% literal_match check",
    ]);

    const underscoreRes = await store.list(ownerA, { q: "literal_match" });
    expect(underscoreRes.items.map((e) => e.name)).toEqual([
      "100% literal_match check",
    ]);

    // Whitespace-only query behaves identically to no search filter
    const wsRes = await store.list(ownerA, { q: "    " });
    expect(wsRes.filteredCount).toBe(26);
    expect(wsRes.items).toHaveLength(20);
  });

  it("3. moves an older experiment to the top under sort=updated after patch()", async () => {
    const { store, ownerA } = buildFixture();
    const targetId = uuidFor(9);

    const before = await store.list(ownerA, { sort: "updated", limit: 5 });
    expect(before.items.some((e) => e.id === targetId)).toBe(false);

    await store.patch(ownerA, targetId, {
      expectedRevision: 2,
      name: "Edit To Bubble First (patched)",
    });

    const after = await store.list(ownerA, { sort: "updated", limit: 5 });
    expect(after.items[0].id).toBe(targetId);
    expect(after.items[0].revision).toBe(3);
  });

  it("4. applies authoritative V1-only and V2-only filters and returns accurate full-collection summary", async () => {
    const { store, ownerA, seedA } = buildFixture();
    const expectedV1 = seedA.filter((s) => s.schemaVersion === 1).length;
    const expectedV2 = seedA.filter((s) => s.schemaVersion === 2).length;
    const expectedRevs = seedA.reduce((sum, s) => sum + s.rev, 0);

    const v1All = await drainAll(store, ownerA, {
      schemaVersion: "1",
      limit: 7,
    });
    expect(v1All.seen).toHaveLength(expectedV1);
    expect(v1All.seen.every((e) => e.schemaVersion === 1)).toBe(true);
    expect(v1All.lastPage.filteredCount).toBe(expectedV1);
    expect(v1All.lastPage.totalCount).toBe(26);
    expect(v1All.lastPage.summary.v1Count).toBe(expectedV1);
    expect(v1All.lastPage.summary.v2Count).toBe(expectedV2);
    expect(v1All.lastPage.summary.totalExperiments).toBe(26);
    expect(v1All.lastPage.summary.totalRevisions).toBe(expectedRevs);

    const v2All = await drainAll(store, ownerA, {
      schemaVersion: "2",
      limit: 5,
    });
    expect(v2All.seen).toHaveLength(expectedV2);
    expect(v2All.seen.every((e) => e.schemaVersion === 2)).toBe(true);
    expect(v2All.lastPage.filteredCount).toBe(expectedV2);

    // Every returned item carries authoritative topology metadata
    const sample = v2All.seen[0];
    expect(sample.nodeCount).toBeGreaterThanOrEqual(5);
    expect(sample.edgeCount).toBeGreaterThanOrEqual(2);
    expect(sample.regions).toEqual(["us-east", "eu-west"]);
    expect(typeof sample.baselineRps).toBe("number");
  });

  it("5. paginates deterministically across equal timestamps, duplicate/mixed-case names, and equal revisions with zero gaps or duplicates", async () => {
    const { store, ownerA } = buildFixture();

    for (const sort of ["created", "updated", "name", "revision"] as const) {
      const { seen, pages } = await drainAll(store, ownerA, { sort, limit: 6 });
      expect(pages).toBe(5);
      expect(seen).toHaveLength(26);
      expect(new Set(seen.map((e) => e.id)).size).toBe(26);

      if (sort === "name") {
        // Verify case-insensitive primary, exact-case secondary, id tie-break
        for (let i = 1; i < seen.length; i++) {
          const prev = seen[i - 1];
          const curr = seen[i];
          const pLow = prev.name.toLowerCase();
          const cLow = curr.name.toLowerCase();
          const valid =
            pLow < cLow ||
            (pLow === cLow && prev.name < curr.name) ||
            (pLow === cLow && prev.name === curr.name && prev.id < curr.id);
          expect(valid).toBe(true);
        }
      } else if (sort === "revision") {
        for (let i = 1; i < seen.length; i++) {
          const prev = seen[i - 1];
          const curr = seen[i];
          const pUp = Date.parse(prev.updatedAt);
          const cUp = Date.parse(curr.updatedAt);
          const valid =
            prev.revision > curr.revision ||
            (prev.revision === curr.revision && pUp > cUp) ||
            (prev.revision === curr.revision && pUp === cUp && prev.id > curr.id);
          expect(valid).toBe(true);
        }
      }
    }
  });

  it("6. rejects cursors reused across owners, sorts, search queries, schema filters, or tampered tokens", async () => {
    const { store, ownerA, ownerB } = buildFixture();
    const page1 = await store.list(ownerA, {
      limit: 5,
      sort: "name",
      q: "Experiment",
      schemaVersion: "1",
    });
    expect(page1.nextCursor).toBeTruthy();

    const cases: Array<[string, Record<string, unknown>]> = [
      [ownerB, { limit: 5, sort: "name", q: "Experiment", schemaVersion: "1", cursor: page1.nextCursor }],
      [ownerA, { limit: 5, sort: "updated", q: "Experiment", schemaVersion: "1", cursor: page1.nextCursor }],
      [ownerA, { limit: 5, sort: "name", q: "Other", schemaVersion: "1", cursor: page1.nextCursor }],
      [ownerA, { limit: 5, sort: "name", q: "Experiment", schemaVersion: "2", cursor: page1.nextCursor }],
      [ownerA, { limit: 5, sort: "name", q: "Experiment", schemaVersion: "all", cursor: page1.nextCursor }],
      [ownerA, { limit: 5, cursor: "not-a-valid-cursor" }],
      [ownerA, { limit: 5, cursor: "x".repeat(1537) }],
    ];

    for (const [owner, params] of cases) {
      await expect(store.list(owner, params)).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
    }
  });

  it("7. preserves backward compatibility when called with no new params (created_at DESC, id DESC)", async () => {
    const { store, ownerA } = buildFixture();
    const page = await store.list(ownerA, {});
    expect(page.items).toHaveLength(20);
    expect(page.nextCursor).toBeTruthy();
    for (let i = 1; i < page.items.length; i++) {
      const prev = page.items[i - 1];
      const curr = page.items[i];
      const pTime = Date.parse(prev.createdAt);
      const cTime = Date.parse(curr.createdAt);
      expect(pTime > cTime || (pTime === cTime && prev.id > curr.id)).toBe(true);
    }

    // Also confirm legacy cursor/parseCursor helper remains intact for non-experiment scopes
    const tok = legacyCursor(ownerA, "runs", {
      created_at: new Date("2026-12-01T00:00:00.000Z"),
      id: uuidFor(1),
    });
    expect(parseLegacyCursor(tok, ownerA, "runs")?.scope).toBe("runs");
  });

  it("8. isolates owners strictly and validates query bounds", async () => {
    const { store, ownerB } = buildFixture();
    const resB = await store.list(ownerB, { q: "Needle Exact Beyond Twenty" });
    expect(resB.totalCount).toBe(3);
    expect(resB.filteredCount).toBe(3);
    expect(resB.summary.totalExperiments).toBe(3);
    expect(resB.summary.totalRevisions).toBe(30);
    expect(resB.items.every((e) => e.name.includes(" B"))).toBe(true);

    await expect(store.list(ownerB, { sort: "bogus" })).rejects.toBeInstanceOf(
      AppException,
    );
    await expect(store.list(ownerB, { schemaVersion: "3" })).rejects.toBeInstanceOf(
      AppException,
    );
    await expect(store.list(ownerB, { limit: 21 })).rejects.toBeInstanceOf(
      AppException,
    );
    await expect(store.list(ownerB, { q: "a".repeat(101) })).rejects.toBeInstanceOf(
      AppException,
    );
    await expect(store.list(ownerB, { unexpected: "1" })).rejects.toBeInstanceOf(
      AppException,
    );
  });

  it("9. paginates across 100-char UTF-8/quoted names under sort=name (cursor > 512 and <= 1536) and uses jsonb_typeof array guards", async () => {
    const { db, store, ownerA } = buildFixture();
    // 100-char name combining multi-byte UTF-8 and quotes so base64url(nl + n + metadata) exceeds 512 chars
    const utf8Name = ('"Ém—' + "á".repeat(95) + '"').slice(0, 100);
    expect(utf8Name.length).toBe(100);
    const id1 = uuidFor(201);
    const id2 = uuidFor(202);
    const sc = makeScenario({ schemaVersion: 1, baselineRps: 50 });
    const ts = new Date("2026-12-05T00:00:00.000Z");
    for (const [id, name] of [
      [id1, utf8Name],
      [id2, "zzzz-after-utf8"],
    ] as const) {
      db.experiments.push({
        id,
        owner_id: ownerA,
        name,
        description: "UTF-8 cursor boundary check",
        revision: 1,
        created_at: ts,
        updated_at: ts,
      });
      db.versions.push({
        experiment_id: id,
        revision: 1,
        snapshot: { scenario: sc, engineVersion: "region-v1" },
        input_hash: `hash-${id}`,
      });
    }

    db.recordedQueries.length = 0;
    const page1 = await store.list(ownerA, {
      sort: "name",
      q: "UTF-8 cursor boundary check",
      limit: 1,
    });
    expect(page1.items.map((e) => e.id)).toEqual([id1]);
    expect(page1.nextCursor).toBeTruthy();
    expect(page1.nextCursor!.length).toBeGreaterThan(512);
    expect(page1.nextCursor!.length).toBeLessThanOrEqual(1536);

    const page2 = await store.list(ownerA, {
      sort: "name",
      q: "UTF-8 cursor boundary check",
      limit: 1,
      cursor: page1.nextCursor!,
    });
    expect(page2.items.map((e) => e.id)).toEqual([id2]);
    expect(page2.nextCursor).toBeNull();

    // Verify jsonb_typeof(... )='array' guards are present in both page SELECT and summary SELECT
    const pageSql = db.recordedQueries.find((q) => q.text.includes("AS node_count"))?.text ?? "";
    const summarySql = db.recordedQueries.find((q) => q.text.includes("AS total_nodes"))?.text ?? "";
    expect(pageSql).toContain("jsonb_typeof(v.snapshot->'scenario'->'graph'->'nodes')='array'");
    expect(pageSql).toContain("jsonb_typeof(v.snapshot->'scenario'->'graph'->'edges')='array'");
    expect(pageSql).toContain("jsonb_typeof(v.snapshot->'scenario'->'regions')='array'");
    expect(summarySql).toContain("jsonb_typeof(v.snapshot->'scenario'->'graph'->'nodes')='array'");
    expect(summarySql).toContain("jsonb_typeof(v.snapshot->'scenario'->'graph'->'edges')='array'");
  });
});
