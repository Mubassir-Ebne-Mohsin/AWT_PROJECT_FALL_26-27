"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiMemory = void 0;
const common_1 = require("@nestjs/common");
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const node_os_1 = require("node:os");
const promises_1 = require("node:fs/promises");
const execute = (0, node_util_1.promisify)(node_child_process_1.execFile);
let AiMemory = class AiMemory {
    pending;
    cached;
    async sample() {
        if (this.cached && Date.now() - this.cached.at < 1000)
            return this.cached.value;
        if (this.pending)
            return this.pending;
        this.pending = this.read();
        try {
            const value = await this.pending;
            this.cached = { at: Date.now(), value };
            return value;
        }
        finally {
            this.pending = undefined;
        }
    }
    async read() {
        if ((0, node_os_1.platform)() === "win32") {
            const { stdout } = await execute("powershell.exe", [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "$snapshot=Get-CimInstance Win32_OperatingSystem; [Console]::Write(('{0},{1}' -f $snapshot.FreePhysicalMemory,$snapshot.FreeVirtualMemory))",
            ], { timeout: 3000, windowsHide: true, maxBuffer: 1024 });
            const [physical, commit] = stdout.trim().split(",").map(Number);
            if (![physical, commit].every((n) => Number.isFinite(n) && n >= 0))
                throw new Error("Memory telemetry unavailable");
            return { physicalMiB: physical / 1024, commitMiB: commit / 1024 };
        }
        if ((0, node_os_1.platform)() === "linux") {
            const text = await (0, promises_1.readFile)("/proc/meminfo", "utf8");
            const values = Object.fromEntries([...text.matchAll(/^(\w+):\s+(\d+) kB$/gm)].map((m) => [
                m[1],
                Number(m[2]),
            ]));
            if (!values.CommitLimit || !Number.isFinite(values.Committed_AS))
                throw new Error("Memory telemetry unavailable");
            return {
                physicalMiB: (values.MemAvailable ?? (0, node_os_1.freemem)() / 1024) / 1024,
                commitMiB: Math.max(0, values.CommitLimit - values.Committed_AS) / 1024,
            };
        }
        throw new Error("Memory telemetry unsupported on this host");
    }
};
exports.AiMemory = AiMemory;
exports.AiMemory = AiMemory = __decorate([
    (0, common_1.Injectable)()
], AiMemory);
