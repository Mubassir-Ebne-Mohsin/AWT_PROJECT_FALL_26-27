"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicChallenge = publicChallenge;
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const attempts_schema_1 = require("../../common/contracts/phase3/attempts.schema");
function publicChallenge(row) {
    const graph = graph_schema_1.graphSchema.safeParse(row.starting_graph);
    return attempts_schema_1.publicChallengeSchema.parse({
        id: row.id,
        title: row.title,
        summary: row.summary,
        goal: row.goal,
        ...(row.traffic ? { traffic: row.traffic } : {}),
        learning: row.learning ?? null,
        rules: row.exercise_rules ?? null,
        baseline: row.baseline ?? null,
        preview: graph.success
            ? {
                nodes: graph.data.nodes.map(({ id, type, label, x, y }) => ({
                    id,
                    type,
                    label,
                    x,
                    y,
                })),
                edges: graph.data.edges.map(({ id, from, to }) => ({ id, from, to })),
            }
            : null,
    });
}
