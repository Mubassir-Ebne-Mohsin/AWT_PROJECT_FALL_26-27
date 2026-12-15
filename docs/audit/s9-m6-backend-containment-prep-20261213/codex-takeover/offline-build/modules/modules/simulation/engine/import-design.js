"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.importDesign = importDesign;
const graph_schema_1 = require("../../../common/contracts/phase2/graph.schema");
const import_text_1 = require("../../../common/contracts/phase2/import-text");
const catalog_1 = require("./catalog");
const builders_1 = require("./builders");
function importDesign(text) {
    const parsed = (0, import_text_1.parseImportText)(text);
    const graph = {
        nodes: parsed.nodes.map((n) => ({
            id: n.id,
            type: n.type,
            label: n.label ?? catalog_1.CATALOG[n.type].label,
            x: n.x ?? 0,
            y: n.y ?? 0,
            props: n.props ?? {},
        })),
        edges: [],
    };
    const used = new Set([
        ...graph.nodes.map((n) => n.id),
        ...(parsed.edges ?? []).flatMap((e) => (e.id ? [e.id] : [])),
    ]);
    let next = 1;
    graph.edges = (parsed.edges ?? []).map((e) => {
        let id = e.id;
        if (!id) {
            while (used.has("e" + next))
                next++;
            id = "e" + next++;
            used.add(id);
        }
        return { id, from: e.from, to: e.to };
    });
    if (parsed.nodes.some((n) => n.x === undefined || n.y === undefined))
        (0, builders_1.layout)(graph);
    return {
        name: parsed.name ?? "Imported design",
        description: parsed.description ?? "",
        snapshot: graph_schema_1.snapshotSchema.parse({
            schemaVersion: 1,
            graph: graph_schema_1.graphSchema.parse(graph),
            traffic: { ...graph_schema_1.TRAFFIC_DEFAULTS, ...parsed.traffic },
        }),
    };
}
