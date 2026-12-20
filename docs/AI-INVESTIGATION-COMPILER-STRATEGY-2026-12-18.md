# Compiler memory strategy investigation

Verdict: source-only investigation completed. Recommend an isolated, cache-disabled Turbopack build profile for source integration and review; no lower-memory result or executable packet is claimed.

## What W4 establishes

Preparation passed before compilation started. At the last compiler sample, process RSS was381.171875MiB, main-thread heap used34.158569MiB, heap total60.433594MiB, external memory4.117200MiB. The subsequent parent sample crossed the unchanged2048MiB floor at1953.33203125MiB available. These observations do not attribute every RSS byte: RSS includes native, mapped/shared allocations and potentially other threads' heaps. They do not justify lowering the V8 heap cap as the first fix or treating that cap as a total-memory bound. No completed compiler peak exists.

## Recommended first candidate: cache-disabled Turbopack

Installed Next.js is16.4.6. Its bundled FileSystem Caching guide and config defaults show turbopackFileSystemCacheForBuild:true. The installed build implementation passes this flag through as isPersistentCachingEnabled. Our snapshots deliberately exclude .next/cache; therefore they cannot reuse the persistent build cache across attempts. The same installed guide recommends disabling this cache when it will not be reused. Public reference: https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackFileSystemCache . The public page currently describes a newer release; the bundled16.4.6 documentation and source were checked for the actual installed behavior.

Candidate for a future isolated snapshot only:

    experimental: {
      ...existingExperimental,
      cpus: 1,
      turbopackFileSystemCacheForBuild: false,
    }
    typescript: { ...existingTypeScript, ignoreBuildErrors: false }

The explicit type-check setting documents the existing default behavior; it does not replace TypeScript validation with a syntax-only check. Keep the compiler command/768MiB V8 heap, native supervision, every source hash check, preparation attribution,500ms observers,2048MiB RAM floor, >=4 CPUs, AC checks, wall/cleanup deadlines, evidence bounds and no-retry rules. Preserve headers, current Tailwind/Turbopack rules and complete route coverage. Do not alter the local working next.config.ts or any frozen W4 source: derive and hash the future snapshot configuration as a fresh reviewed change.

Feasibility: the candidate was created only as an in-memory object from the current config, evaluated with a fixture-only environment (no owner .env), and accepted by the installed Next config schema. TypeScript transpilation diagnostics reported no syntax errors. Existing CSS rules and header function references were retained; worker count remained1 and ignoreBuildErrors was false. These checks are not semantic project typechecking, CSS/browser parity or a successful production build. Disk-cache avoidance is supported; a specific RAM saving or fit on8GiB is not established. Disabling persistent cache also disables cache-dependent Turbopack GC; the candidate intentionally does not combine those settings.

## Alternatives assessed

1. Webpack: installed CLI supports --webpack; installed config types support webpackMemoryOptimizations and webpackBuildWorker. Official memory guidance documents these as memory-reduction options: https://nextjs.org/docs/app/guides/memory-usage . Our app's CSS path is configured under turbopack.rules using @tailwindcss/turbopack4.3.3. Merely changing the CLI would not qualify CSS output. The loader exposes Webpack types, so compatibility is possible, but must be explicitly integrated and proved; absence of a PostCSS configuration is not proof that no compatible loader path exists. A Webpack candidate needs CSS/asset/route parity, explicit worker strategy, unchanged typechecking and bounded worker evidence before any run. No dependency changes or installs were attempted. Prefer this only if the smaller Turbopack change is insufficient or a source review provides stronger justification.
2. Turbopack memory eviction: installed documentation says this setting affects next dev with persistent cache. It is not a supported remedy for this production build.
3. Turbopack GC: available in installed16.4.6, but requires persistent cache and reclaims unreachable work. It is not a bound on the live cold-build graph, and no evidence says it helps this early startup spike. Not the first candidate; incompatible with the cache-disabled proposal.
4. Worker or heap tweaks: existing cpus:1 already applies. No supported total native-thread/memory cap was established from the inspected JavaScript source, so no undocumented environment variables are recommended. Do not lower the physical RAM floor, change pagefile settings as a substitute, disable typechecking, raise deadlines, remove observers or enable heavy heap-snapshot/debug-memory modes that alter the measurement budget.

## Preservation and next work

Read-only validation passed: hypothetical config syntax/schema and preservation checks; R5 saved verifier12checks; all18sealed W4 hashes. No actual typecheck/build, native tool, host preflight, PostgreSQL, Docker, browser, model call or physical campaign ran. No application, frozen source, existing test, receipt or evidence file was edited. Assessment JSON includes source/document hashes and detailed limits.

Next: implement the isolated snapshot derivation and explicit strategy identity, add regression/fault checks for accidental cache enablement or skipped typechecking, and review a fresh inactive packet that preserves streamed integrity and all W4 safety gates. Build success must still require complete source/config lineage, generated-build hashes, mandatory typecheck success, valid resource/cleanup evidence and the unchanged acceptance rules. Do not retry W4. Any physical attempt requires separate exact authorization after packet review.

AI Investigation remains incomplete; live model calls stay disabled. No commit or push.
