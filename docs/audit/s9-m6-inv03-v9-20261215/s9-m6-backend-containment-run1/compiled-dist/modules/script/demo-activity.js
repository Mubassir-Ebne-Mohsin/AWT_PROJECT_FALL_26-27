"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_crypto_1 = require("node:crypto");
const typeorm_1 = require("typeorm");
const database_config_1 = require("../config/database.config");
const templates_1 = require("../modules/simulation/engine/templates");
const DEMO_DOMAIN = "demo.stressforge.test";
const api = (process.env.SF_API_URL ?? "http://localhost:5001/v1").replace(/\/$/, "");
const arg = (name, fallback) => {
    const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
    const n = hit ? Number(hit.split("=")[1]) : fallback;
    return Number.isInteger(n) && n > 0 ? n : fallback;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => console.log(text);
async function call(path, init = {}) {
    const res = await fetch(api + path, {
        method: init.method ?? "GET",
        headers: { "content-type": "application/json", ...(init.token ? { authorization: "Bearer " + init.token } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const json = (await res.json().catch(() => ({})));
    return { status: res.status, data: json.data };
}
async function clean(db) {
    const rows = await db.query("SELECT id FROM users WHERE email LIKE $1", [`%@${DEMO_DOMAIN}`]);
    if (rows.length === 0)
        return say("No demo accounts to remove.");
    const ids = rows.map((r) => r.id);
    await db.transaction(async (m) => {
        await m.query("DELETE FROM ai_task_calls WHERE owner_id = ANY($1)", [ids]);
        await m.query("DELETE FROM challenge_attempts WHERE learner_id = ANY($1)", [ids]);
        await m.query("DELETE FROM users WHERE id = ANY($1) AND email LIKE $2", [ids, `%@${DEMO_DOMAIN}`]);
    });
    say(`Removed ${ids.length} demo account${ids.length === 1 ? "" : "s"} and everything that belonged to them.`);
}
async function simulate(token, design) {
    const started = await call(`/designs/${design.id}/simulate`, { method: "POST", token, body: { expectedRevision: design.revision, requestId: (0, node_crypto_1.randomUUID)() } });
    if (started.status !== 202)
        return false;
    for (let i = 0; i < 100; i++) {
        const r = await call(started.data.statusUrl.replace(/^.*\/v1/, ""), { token });
        if (r.data?.status && r.data.status !== "pending")
            return r.data.status === "completed";
        await sleep(100);
    }
    return false;
}
async function activity(db) {
    const people = Math.min(arg("accounts", 4), 8);
    const rounds = arg("rounds", 20);
    const pace = arg("pace-ms", 3000);
    const templates = (0, templates_1.getTemplates)();
    const accounts = [];
    const stamp = Date.now().toString(36);
    for (let i = 1; i <= people; i++) {
        const email = `demo-${i}-${stamp}@${DEMO_DOMAIN}`;
        const res = await call("/auth/register", {
            method: "POST",
            body: { email, password: (0, node_crypto_1.randomBytes)(12).toString("base64url") + "aA1!", displayName: `Demo person ${i}` },
        });
        if (res.status !== 201)
            throw new Error(`Could not register a demo account (HTTP ${res.status}). Is the API running at ${api}?`);
        accounts.push({ id: res.data.user.id, token: res.data.accessToken });
        say(`Registered ${email}`);
        await sleep(pace / 2);
    }
    for (let round = 1; round <= rounds; round++) {
        const who = accounts[round % accounts.length];
        const t = templates[round % templates.length];
        const made = await call("/designs", {
            method: "POST",
            token: who.token,
            body: { schemaVersion: 1, name: `${t.name} (demo ${round})`, description: "Demo activity. Safe to delete.", source: "template", templateId: t.id, graph: t.graph, traffic: t.traffic },
        });
        if (made.status !== 201) {
            say(`Round ${round}: could not create a design (HTTP ${made.status}).`);
            continue;
        }
        const ran = await simulate(who.token, made.data);
        if (round % 3 === 0)
            await call(`/designs/${made.data.id}/shares`, { method: "POST", token: who.token, body: { scope: "design" } });
        if (round % 2 === 0) {
            const outcome = round % 8 === 0 ? "PROVIDER_RATE_LIMITED" : round % 6 === 0 ? "INVALID_OUTPUT" : "completed";
            await db.query(`INSERT INTO ai_task_calls (id, owner_id, task, provider, model, outcome, total_tokens, latency_ms, input_length, input_hash, created_at)
         VALUES ($1,$2,$3,'demo','demo-fake',$4,$5,$6,40,$7,now())`, [(0, node_crypto_1.randomUUID)(), who.id, ["describe", "whatif", "fixes"][round % 3], outcome, outcome === "completed" ? 400 + round * 7 : null, outcome === "completed" ? 300 + round * 11 : null, (0, node_crypto_1.randomBytes)(32).toString("hex")]);
        }
        say(`Round ${round}/${rounds}: design "${t.name}" ${ran ? "simulated" : "created (simulation did not finish)"}${round % 3 === 0 ? ", shared" : ""}`);
        await sleep(pace);
    }
    say(`Done. Remove everything with: pnpm demo:activity:clean`);
}
async function main() {
    if (process.env.NODE_ENV === "production")
        throw new Error("Demo activity is for development only and will not run in production.");
    const db = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await db.initialize();
    try {
        if (process.argv.includes("--clean"))
            await clean(db);
        else
            await activity(db);
    }
    finally {
        await db.destroy();
    }
}
main().catch((error) => {
    console.error(`Not done: ${error.message ?? error}`);
    process.exit(1);
});
