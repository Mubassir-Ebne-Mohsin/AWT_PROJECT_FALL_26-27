"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TEMPLATES = void 0;
exports.getTemplates = getTemplates;
exports.getCatalog = getCatalog;
const api_schema_1 = require("../../../common/contracts/phase2/api.schema");
const graph_schema_1 = require("../../../common/contracts/phase2/graph.schema");
const builders_1 = require("./builders");
const catalog_1 = require("./catalog");
const graph_schema_2 = require("../../../common/contracts/phase2/graph.schema");
exports.TEMPLATES = [
    {
        id: "three-tier",
        name: "Classic three-tier web app",
        blurb: "A load balancer, a pool of app servers, a cache and one database. The usual starting point.",
        spec: {
            lb: true,
            appReplicas: 3,
            cache: { hitRatio: 0.8 },
            dbLabel: "Postgres",
        },
        traffic: {
            preset: "evening",
            rps: 800,
            burst: 1.5,
            readRatio: 0.85,
            sloP95: 300,
            shape: "steady",
        },
    },
    {
        id: "content",
        name: "Read-heavy content site",
        blurb: "CDN at the edge, a cache and a read replica. Built for feeds, blogs and catalogs.",
        spec: {
            cdn: { hitRatio: 0.8 },
            lb: true,
            appReplicas: 3,
            cache: { label: "Redis", hitRatio: 0.9 },
            replicas: 1,
            dbLabel: "Postgres",
        },
        traffic: {
            preset: "evening",
            rps: 2000,
            burst: 1.5,
            readRatio: 0.92,
            sloP95: 300,
            shape: "steady",
        },
    },
    {
        id: "ingest",
        name: "Write-heavy ingest pipeline",
        blurb: "An API gateway in front, a queue to soak up bursts, workers writing to the database.",
        spec: {
            gateway: true,
            appReplicas: 4,
            queue: { label: "Kafka", workers: 4 },
            dbLabel: "Time-series DB",
        },
        traffic: {
            preset: "ingest",
            rps: 600,
            burst: 1.3,
            readRatio: 0.15,
            sloP95: 250,
            shape: "steady",
        },
    },
    {
        id: "checkout",
        name: "E-commerce checkout",
        blurb: "A payments API on the request path, order emails sent by background workers.",
        spec: {
            cdn: { hitRatio: 0.5 },
            lb: true,
            appReplicas: 4,
            cache: { label: "Redis", hitRatio: 0.8 },
            queue: {
                workers: 2,
                external: [{ label: "Email API", share: 1, capacity: 800 }],
            },
            external: [{ label: "Payments API", share: 0.06, capacity: 400 }],
            dbLabel: "Postgres",
        },
        traffic: {
            preset: "flash",
            rps: 600,
            burst: 3,
            readRatio: 0.6,
            sloP95: 400,
            shape: "spike",
        },
    },
    {
        id: "mvp",
        name: "Single-server MVP",
        blurb: "One app server and one database. Cheap and simple, and a quick way to see what breaks first.",
        spec: { appReplicas: 1 },
        traffic: {
            preset: "steady",
            rps: 300,
            burst: 1.2,
            readRatio: 0.8,
            sloP95: 300,
            shape: "steady",
        },
    },
    {
        id: "media",
        name: "Photo sharing",
        blurb: "Uploads go to object storage and images are served from a CDN.",
        spec: {
            cdn: { hitRatio: 0.75 },
            lb: true,
            appReplicas: 2,
            cache: { hitRatio: 0.8 },
            storage: { share: 0.25 },
        },
        traffic: {
            preset: "custom",
            rps: 800,
            burst: 1.5,
            readRatio: 0.9,
            sloP95: 300,
            shape: "steady",
        },
    },
];
function getTemplates() {
    return exports.TEMPLATES.map((t) => api_schema_1.templateSchema.parse({
        id: t.id,
        name: t.name,
        blurb: t.blurb,
        ...graph_schema_1.snapshotSchema.parse({
            schemaVersion: 1,
            graph: (0, builders_1.buildFromSpec)(t.spec),
            traffic: { ...catalog_1.TRAFFIC_DEFAULTS, ...t.traffic },
        }),
    }));
}
function getCatalog() {
    return api_schema_1.catalogSchema.parse({
        engineVersion: graph_schema_2.MODEL_VERSION,
        components: Object.entries(catalog_1.CATALOG).map(([type, c]) => ({
            type,
            label: c.label,
            short: c.short,
            category: c.category,
            capacity: Number.isFinite(c.capacity)
                ? { kind: "finite", value: c.capacity }
                : { kind: "unbounded" },
            latency: c.latency,
            behavior: c.behavior,
            blurb: c.blurb,
            defaults: { replicas: 1, ...c.defaults },
            editableProperties: Object.keys(graph_schema_2.graphNode.options.find((n) => n.shape.type.value === type).shape.props
                .shape),
        })),
        regions: Object.entries(catalog_1.REGIONS).map(([id, label]) => ({ id, label })),
        trafficDefaults: catalog_1.TRAFFIC_DEFAULTS,
        presets: catalog_1.PRESETS.map((p) => {
            const { id, name, note, ...traffic } = p;
            return {
                id,
                name,
                note,
                traffic: { ...catalog_1.TRAFFIC_DEFAULTS, ...traffic, preset: id },
            };
        }),
    });
}
