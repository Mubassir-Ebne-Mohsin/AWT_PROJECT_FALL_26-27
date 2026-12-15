"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.regionalFixture = regionalFixture;
exports.deploymentOutage = deploymentOutage;
const component_fixture_1 = require("./component.fixture");
function regionalFixture() {
    const c = (0, component_fixture_1.componentFixture)();
    const eu = (0, component_fixture_1.component)("app", "app_eu");
    eu.region = "eu-west";
    return {
        regionalVersion: 1,
        seed: c.seed,
        workload: {
            ...c.workload,
            origins: [
                ...c.workload.origins,
                {
                    id: "eu-west",
                    shareBps: 0,
                    clientNodeId: "users_eu",
                    entryNodeId: "app",
                },
            ],
        },
        nodes: [
            ...c.nodes,
            { id: "users_eu", type: "client", region: "eu-west" },
            eu,
        ],
        edges: [...c.edges, (0, component_fixture_1.edge)("app_eu", "db")],
        targets: c.targets,
        regionalTargets: [],
        outage: null,
        network: ["us-east", "eu-west"].flatMap((from) => ["us-east", "eu-west"].map((to) => ({
            from,
            to,
            oneWayDelay: {
                kind: "constant",
                valueMs: from === to ? 0 : from === "us-east" ? 10 : 20,
            },
            bandwidthMbps: 8,
            provenance: "Explicit synthetic test assumption",
        }))),
        routing: ["us-east", "eu-west"].map((originRegion) => ({
            originRegion,
            operationId: "browse",
            policy: "explicit",
            primaryEntryNodeId: "app",
            fallbackEntryNodeIds: ["app_eu"],
            detectionMs: 50,
            switchMs: 50,
            failbackMs: 50,
            returnOnRecovery: true,
        })),
    };
}
function deploymentOutage(s) {
    s.outage = {
        id: "outage",
        scope: "application_deployment",
        region: "us-east",
        affectedNodeIds: ["app"],
        startMs: 200,
        durationMs: 400,
        inFlightPolicy: "abort_at_failed_node",
    };
    return s;
}
