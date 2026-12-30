/**
 * Compiles nest-boilerplate/nest-boilerplate/src to an isolated temporary output directory
 * (never touching frozen Stage 8 host dist/) and rewrites `@/` path aliases to relative requires
 * so the Phase C Linux container can execute pure-JS compiled worker modules with zero native addons.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const apiRoot = path.join(repoRoot, "nest-boilerplate/nest-boilerplate");

const outDirArg = process.argv[2];
if (!outDirArg) {
  console.error("Usage: node compile-isolated-dist.mjs <isolatedOutDir>");
  process.exit(1);
}
const outDir = path.resolve(outDirArg);
const frozenHostDist = path.resolve(apiRoot, "dist");
if (outDir === frozenHostDist || outDir.startsWith(frozenHostDist + path.sep)) {
  throw new Error("Refusing to write into frozen Stage 8 host dist/ directory");
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const tscBin = path.join(apiRoot, "node_modules/typescript/bin/tsc");
execFileSync(
  process.execPath,
  [
    tscBin,
    "-p",
    path.join(apiRoot, "tsconfig.build.json"),
    "--outDir",
    outDir,
    "--incremental",
    "false",
    "--sourceMap",
    "false",
    "--declaration",
    "false",
    "--module",
    "CommonJS",
    "--moduleResolution",
    "Node",
  ],
  { cwd: apiRoot, stdio: "inherit" },
);

// Rewrite `@/` imports in emitted .js files to relative paths
const aliasPrefixes = [
  { prefix: "@/src/", target: "" },
  { prefix: "@/types/", target: "@types/" },
  { prefix: "@/common/", target: "common/" },
  { prefix: "@/config/", target: "config/" },
  { prefix: "@/config", target: "config" },
  { prefix: "@/database/", target: "database/" },
  { prefix: "@/modules/", target: "modules/" },
  { prefix: "@/providers/", target: "providers/" },
];

function walkJs(dir) {
  let rewrittenFiles = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rewrittenFiles += walkJs(abs);
      continue;
    }
    if (!entry.name.endsWith(".js")) continue;
    const orig = fs.readFileSync(abs, "utf8");
    const next = orig.replace(/require\((["'])(@\/[^"']+)\1\)/g, (full, quote, spec) => {
      for (const { prefix, target } of aliasPrefixes) {
        if (spec === prefix || (prefix.endsWith("/") && spec.startsWith(prefix))) {
          const rest = spec.slice(prefix.length);
          const targetAbs = path.join(outDir, target + rest);
          let rel = path.relative(path.dirname(abs), targetAbs).replace(/\\/g, "/");
          if (!rel.startsWith(".")) rel = "./" + rel;
          return `require(${quote}${rel}${quote})`;
        }
      }
      return full;
    });
    if (next !== orig) {
      fs.writeFileSync(abs, next, "utf8");
      rewrittenFiles += 1;
    }
  }
  return rewrittenFiles;
}

const rewrittenFiles = walkJs(outDir);
console.log(JSON.stringify({ compiled: true, outDir, rewrittenFiles, hostDistUntouched: true }));
