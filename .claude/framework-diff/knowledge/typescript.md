# TypeScript

## Stop

- `typescript >=7.0` Do not set `baseUrl`, `downlevelIteration`, `outFile`, `target: es5`,
  `moduleResolution: node|node10|classic`, `module: amd|umd|systemjs|none`, or `false` for
  `esModuleInterop`, `allowSyntheticDefaultImports` or `alwaysStrict`: they are
  errors. Use `bundler` or `nodenext`, and `paths` relative to the tsconfig.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ and https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ -->
- `typescript >=7.0` Do not call `ts.createProgram`, `ts.transpileModule` or a language service from
  `import ts from 'typescript'`: the compiler is a native Go binary and the package root exports only the version.
  <!-- verified: exports and lib/version.cjs in the npm packages typescript@7.0.2 and @7.1.2 -->
- `typescript >=7.1` Import the new compiler API from `typescript/sync`, `typescript/async`,
  `typescript/fs` or `typescript/ast`. The 7.0 paths `typescript/unstable/*` are gone.
  <!-- verified: exports in package.json of typescript@7.0.2 and @7.1.2; https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/ -->
- `typescript >=6.0` Do not pass file names to `tsc` in a folder with a `tsconfig.json`: it is an
  error. Use `-p`, or add `--ignoreConfig`.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ -->
- `typescript >=6.0` Do not expect globals from every `@types` package: `types` defaults to `[]`.
  Name each one, for example `"types": ["node"]`.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ -->

## Traps

- `typescript >=6.0` Keep `strict` and `target` written in a tsconfig that esbuild also reads, although
  `tsc` now defaults to strict and the newest ES version. Without `strict`, esbuild drops `"use strict"` from an
  iife. Without `target`, or with ES2022 and up, it emits class fields with define semantics; `useDefineForClassFields: false` prevents that.
  <!-- verified: esbuild 0.28.2 bundles compared per tsconfig in a container; defaults from https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ -->
- `typescript >=7.1` Do not pass `B` where `B extends A` is required inside a conditional type that
  distributes over `A`: "'A' has been distributed here". Drop the constraint, or test it with one more conditional type.
  <!-- documented: https://github.com/microsoft/TypeScript/pull/64237 -->
- `typescript >=7.1` When `infer` gives `unknown` through a generic type alias over a deeply nested
  type, but not inline, suspect an open 7.1 regression. Inline the conditional type, or infer one level per step.
  <!-- documented: open issue https://github.com/microsoft/TypeScript/issues/66019 -->
- `typescript >=7.1` A stack overflow of `tsc` can come from a generic call passed straight to a method
  typed with `this[K]`. Put the result in a typed variable first.
  <!-- documented: open issue https://github.com/microsoft/TypeScript/issues/66012 -->
- `typescript >=7.0` An error that comes and goes can depend on how files are divided over the type
  checkers. Compare runs with the same `--checkers` number, and use `--singleThreaded` to debug.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ and open issue https://github.com/microsoft/TypeScript/issues/65483 -->
- `typescript >=7.0` Do not install with `--omit=optional`: the compiler is in the optional package
  `@typescript/typescript-<os>-<cpu>`. It has no install script and the Linux binary is static, so `--ignore-scripts` and Alpine are fine.
  <!-- verified: package.json and lib/getExePath.js of typescript@7.1.2, ELF header of @typescript/typescript-linux-x64@7.1.2; 7.1.2 installed and run on Alpine -->
- `typescript >=7.1` Install and run as the same user: `tsc` stops with "Refusing to load ... owned
  by a different user" when its platform package belongs to someone else than the `typescript` package, you or root.
  <!-- verified: lib/getExePath.js of typescript@7.1.2; absent in 7.0.2 -->

## Use

- `typescript >=6.0` Write `"lib": [..., "DOM"]` alone: it includes `DOM.Iterable` and
  `DOM.AsyncIterable`, which are now empty files.
  <!-- verified: 7.0.2 run without DOM.Iterable; https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ -->
- `typescript >=7.1` Use `lib: ES2026` only for the types of `Uint8Array.fromBase64`, `Map.getOrInsert`,
  `Math.sumPrecise` and `Array.fromAsync`. Nothing adds them at run time, so check the browsers first.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/ -->
- `typescript >=7.1` Type imports by attribute instead of by extension when the bundler supports it:
  `declare module "*" with { type: "text" } { const s: string; export default s; }`. Such an import is not checked against the disk.
  <!-- documented: https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/ -->
- `typescript >=7.1` Use the DOM lib for `canvas.getContext('webgpu')` and the constants
  `GPUBufferUsage`, `GPUTextureUsage`, `GPUShaderStage` and `GPUMapMode`: no cast or own declaration is needed.
  <!-- verified: lib.dom.d.ts of @typescript/typescript-linux-x64@7.1.2; 7.0.2 has neither -->
