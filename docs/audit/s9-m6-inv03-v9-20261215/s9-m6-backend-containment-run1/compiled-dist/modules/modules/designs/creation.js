"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareDesign = prepareDesign;
const zod_1 = require("zod");
const errors_1 = require("../../common/errors");
const import_design_1 = require("../simulation/engine/import-design");
const scripted_draft_1 = require("./scripted-draft");
const templates_1 = require("../simulation/engine/templates");
const creation_schema_1 = require("./creation.schema");
function prepareDesign(input) {
    try {
        if (input.source === "import") {
            const value = (0, import_design_1.importDesign)(input.text);
            return creation_schema_1.preparedDesignSchema.parse({
                assumptions: [],
                design: {
                    ...value.snapshot,
                    name: value.name,
                    description: value.description,
                    source: "import",
                    templateId: null,
                },
            });
        }
        if (input.source === "blank") {
            const preset = (0, templates_1.getCatalog)().presets.find((p) => p.id === input.preset);
            return creation_schema_1.preparedDesignSchema.parse({
                assumptions: [],
                design: {
                    schemaVersion: 1,
                    name: input.name,
                    description: "",
                    source: "blank",
                    templateId: null,
                    graph: {
                        nodes: input.start === "clients"
                            ? [
                                {
                                    id: "n1",
                                    type: "client",
                                    label: "Users",
                                    x: 80,
                                    y: 220,
                                    props: { region: input.region },
                                },
                            ]
                            : [],
                        edges: [],
                    },
                    traffic: preset.traffic,
                },
            });
        }
        const draft = (0, scripted_draft_1.scriptedDraft)(input.text);
        const assumptions = [
            "Scripted mock: keyword rules only; no AI model was called.",
            ...draft.assumptions,
        ];
        return creation_schema_1.preparedDesignSchema.parse({
            assumptions,
            design: {
                schemaVersion: 1,
                source: "scripted",
                templateId: null,
                name: draft.name,
                graph: draft.design,
                traffic: draft.traffic,
                description: input.text +
                    "\n\nScripted mock assumptions:\n" +
                    assumptions.map((a) => "- " + a).join("\n"),
            },
        });
    }
    catch (error) {
        if (error instanceof zod_1.z.ZodError)
            throw new errors_1.AppException("VALIDATION_FAILED", "Check the design fields", {
                issues: creationIssues(error.issues).slice(0, 20),
            });
        if (error instanceof RangeError || error instanceof SyntaxError)
            throw new errors_1.AppException("VALIDATION_FAILED", error.message);
        throw error;
    }
}
function creationIssues(issues) {
    return issues.flatMap((issue) => {
        if (issue.code !== "invalid_union")
            return [{ path: issue.path.join("."), message: issue.message }];
        const branches = issue.errors.filter((branch) => !branch.some((e) => e.code === "invalid_value" && e.path.at(-1) === "type"));
        if (!branches.length)
            return [
                {
                    path: issue.path.join("."),
                    message: "Unknown component type. Use client, cdn, lb, gateway, app, worker, cache, db, replica, queue, storage or external.",
                },
            ];
        const best = [...branches].sort((a, b) => a.length - b.length)[0];
        return creationIssues(best);
    });
}
