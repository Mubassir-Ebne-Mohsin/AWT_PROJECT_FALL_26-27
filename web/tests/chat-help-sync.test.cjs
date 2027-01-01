const { test } = require("node:test");
const { check } = require("../scripts/export-chat-help.cjs");

test("chat matches the canonical Concept Help entries, lesson links and ranker", check);
