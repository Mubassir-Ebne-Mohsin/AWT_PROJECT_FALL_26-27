const ts = require("typescript");

module.exports = {
  process(source, filename) {
    const fault = process.env.SF_OCCUPIED_V2_FAULT;
    if (
      fault &&
      filename.endsWith("occupied-cpu-review-v2-component-engine.ts")
    ) {
      const mutations = {
        drain_bug: [
          "for (const c of live)\n    if (c.slotOwned) c.node.busyMs += clipped(c.started, stop);",
          'for (const c of live)\n    if (c.state !== "queued") c.node.busyMs += clipped(c.started, stop);',
        ],
        skip_owned_drain: [
          "for (const c of live)\n    if (c.slotOwned) c.node.busyMs += clipped(c.started, stop);",
          "/* deliberate fault: omit end-of-drain owned slot accounting */",
        ],
        hold_children: [
          "if (calibration?.occupiedBindings[def.id]) releaseSlot(c, true);",
          "/* deliberate fault: hold occupied CPU slot across downstream child */",
        ],
        double_release: [
          "if (!c.slotOwned) return;",
          "/* deliberate fault: allow second slot release */",
        ],
      };
      if (mutations[fault]) {
        const [target, replacement] = mutations[fault];
        if (!source.includes(target)) {
          throw new Error("Fault anchor missing for " + fault);
        }
        source = source.replace(target, replacement);
        process.stderr.write("OCCUPIED_V2_FAULT_INJECTED:" + fault + "\n");
      }
    }
    return {
      code: ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
          sourceMap: true,
        },
        fileName: filename,
      }).outputText,
    };
  },
};
