"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("./demo-ai-env");
const demo_check_1 = require("../modules/ai/demo-check");
const problems = (0, demo_check_1.demoProblems)(process.env);
for (const line of (0, demo_check_1.demoSummary)(process.env))
    console.log(line);
if (problems.length) {
    console.error("\nThe demo is NOT started. Fix this first:\n- " + problems.join("\n- "));
    process.exit(2);
}
console.log("\nStarting the API with the three AI design tasks on.\n");
require("../main");
