// Explicit M6 OS-containment test fixture. Production executor never chooses this path.
const { spawn } = require("node:child_process");

process.once("message", () => {
  const fs=require("node:fs"),path=require("node:path"),dir=process.env.SF_M6_FAULT_DIR;
  if(dir)fs.writeFileSync(path.join(dir,process.env.SF_M6_FAULT+"-started.json"),JSON.stringify({mode:process.env.SF_M6_FAULT,pid:process.pid,members:fs.readFileSync("/sys/fs/cgroup/cgroup.procs","utf8")}),{flag:"wx"});
  switch (process.env.SF_M6_FAULT) {
    case "native-oom": {
      // Allocate native C++ ArrayBuffer/Buffer memory OUTSIDE the V8 heap ceiling
      // to prove kernel cgroup memory.max=256m kills it even when V8 heap stays tiny.
      const chunks = [];
      for (let i = 0; i < 40; i += 1) {
        const buf = Buffer.alloc(16 * 1024 * 1024, (i + 1) & 0xff); // 16 MiB touched pages -> 640 MiB total
        chunks.push(buf);
      }
      // Keep referenced if somehow still alive
      setTimeout(() => console.log(chunks.length), 60000);
      break;
    }
    case "fork-bomb": {
      // Attempt to spawn 64 descendant sleep processes; kernel pids.max=32 must block spawns
      // and RegionExecutor process-group SIGKILL must terminate every spawned descendant.
      const children = [];
      let blocked = 0;
      for (let i = 0; i < 64; i += 1) {
        try {
          const c = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
            stdio: "ignore",
          });
          c.on("error", () => {
            blocked += 1;
          });
          children.push(c);
        } catch {
          blocked += 1;
        }
      }
      setTimeout(() => {
        process.exit(blocked > 0 ? 44 : 0);
      }, 60000);
      break;
    }
    case "spin-hang": {
      // Synchronous CPU hang — parent event loop and watchdog must stay responsive and kill -pgid.
      while (true) {}
    }
    case "abnormal-exit": {
      process.exit(42);
      break;
    }
    case "grandchild-linger": {
      // Spawns a child process then exits; RegionExecutor must kill -pgid and verify ESRCH.
      const descendant=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore",detached:true});
      descendant.once("spawn",()=>{if(dir)fs.writeFileSync(path.join(dir,"escaped-descendant.json"),JSON.stringify({root:process.pid,descendant:descendant.pid,members:fs.readFileSync("/sys/fs/cgroup/cgroup.procs","utf8")}),{flag:"wx"});setTimeout(()=>process.exit(19),50);});
      break;
    }
    default:
      process.exit(99);
  }
});
