# naga-wasm

[![npm](https://img.shields.io/npm/v/naga-wasm?logo=npm)](https://www.npmjs.com/package/naga-wasm)
[![CI](https://github.com/kekkon-nexus/naga-wasm/actions/workflows/ci.yaml/badge.svg)](https://github.com/kekkon-nexus/naga-wasm/actions/workflows/ci.yaml)

[naga](https://github.com/gfx-rs/wgpu/tree/trunk/naga), the shader translator
from wgpu, compiled to WebAssembly for Node and the browser.

- Frontends (parse): WGSL, GLSL, SPIR-V
- Backends (write): WGSL, GLSL, SPIR-V, HLSL, MSL

Every frontend converts to every backend.

## Install

```sh
npm install naga-wasm
```

In Node the WebAssembly module loads on import. In the browser, call `init()`
once first:

```ts
import { init } from "naga-wasm";

await init();
```

`init()` loads `naga_bg.wasm` next to the module, which Vite and webpack 5
resolve. The binary is also exported as `naga-wasm/naga_bg.wasm` if you host
it yourself:

```ts
await init({ module_or_path: new URL("/naga_bg.wasm", location.href) });
```

## Translate

```ts
import { translate } from "naga-wasm";

const { code, reflection } = translate({
	from: "wgsl",
	to: "glsl",
	source: wgsl,
	writeOptions: { version: "300 es", stage: "fragment", entryPoint: "main" },
});
```

`parseOptions` takes the frontend's options and `writeOptions` the backend's,
as listed below. The result is the same as the backend's writer.

## Handles

`translate` parses, validates and writes in one go. To write one module to
several targets, use the handles directly:

```ts
import { parseWgsl, validate, writeGlsl, writeHlsl } from "naga-wasm";

using module = parseWgsl(source);
using info = validate(module);

const glsl = writeGlsl(module, info, {
	version: "300 es",
	stage: "fragment",
	entryPoint: "fs_main",
});
const hlsl = writeHlsl(module, info, { shaderModel: "6_0" });
```

Handles hold WebAssembly memory. Release them with `using` or `free()`.

### Frontends

- `parseWgsl(source)`
- `parseGlsl(source, { stage, defines? })`
- `parseSpirv(words)`, with `words` as a `Uint8Array` or `Uint32Array`

Each returns a `Module`. `validate(module)` returns the `ModuleInfo` every
writer takes.

### Backends

Options mirror naga's in camelCase and keep naga's defaults.

`writeWgsl(module, info, options?)` returns a `string`.

- `flags.explicitTypes`

`writeGlsl(module, info, options)` returns `{ code, reflection }`.

- `version`: `"330"`, `"300 es"` and so on
- `stage` and `entryPoint`: the one entry point to write
- `bindingMap`: explicit `layout(binding = N)` slots, see
  [GLSL reflection](#glsl)
- `zeroInitializeWorkgroupMemory`, default `true`
- `multiview`: the view count
- `flags.adjustCoordinateSpace` (default `true`), `flags.forcePointSize`,
  `flags.textureShadowLod`, `flags.drawParameters`, `flags.includeUnusedItems`

`writeHlsl(module, info, options?)` returns `{ code, reflection }`.

- `shaderModel`: `"5_0"` to `"6_9"`, default `"5_1"`
- `stage` and `entryPoint`: write only this entry point
- `zeroInitializeWorkgroupMemory`, `restrictIndexing`, `forceLoopBounding`,
  all default `true`

`writeMsl(module, info, options?)` returns `{ code, reflection }`.

- `langVersion`: `[major, minor]`, default `[1, 0]`
- `stage` and `entryPoint`: write only this entry point
- `zeroInitializeWorkgroupMemory`, `forceLoopBounding`, both default `true`
- `allowAndForcePointSize`

`writeSpirv(module, info, options?)` returns a `Uint32Array`.

- `langVersion`: `[major, minor]`, default `[1, 0]`
- `flags.adjustCoordinateSpace`, `flags.labelVaryings` and
  `flags.clampFragDepth` (all default `true`), `flags.forcePointSize`,
  `flags.debug`

A flag left out keeps its default, so `flags: { forcePointSize: true }` only
turns that one on.

## Reflection

### GLSL

naga merges each texture and sampler pair into one `sampler2D` and wraps
uniform buffers in blocks, all with generated names. `reflection` maps them
back to their WGSL bindings, so a WebGL host can look up uniform locations:

```ts
reflection.textures;
// { _group_1_binding_0_fs: { texture: { group: 1, binding: 0 }, sampler: { group: 1, binding: 1 } } }
reflection.uniforms;
// { Globals_block_0Fragment: { group: 0, binding: 0 } }
```

On GLSL versions with `layout(binding = N)`, `bindingMap` picks the slots:

```ts
writeGlsl(module, info, {
	version: "310 es",
	stage: "fragment",
	entryPoint: "fs_main",
	bindingMap: [{ group: 1, binding: 0, slot: 3 }],
});
```

### HLSL and MSL

`reflection.entryPoints` maps each written WGSL entry point to its name in the
output, or to an error when naga couldn't write it:

```ts
writeMsl(module, info).reflection.entryPoints;
// { vs_main: { name: "vs_main" }, fs_main: { name: "fs_main" } }
```

## Errors

Failures throw a `NagaError`:

- `kind`: `"parse"`, `"validation"` or `"write"`
- `message`: the first line of naga's report
- `formatted`: naga's full report, with source spans

```ts
import { NagaError, parseWgsl } from "naga-wasm";

try {
	parseWgsl("fn main( {");
} catch (error) {
	if (error instanceof NagaError) console.error(error.formatted);
}
```

```
error: expected identifier, found "{"
  ┌─ wgsl:1:10
  │
1 │ fn main( {
  │          ^ expected identifier
```

## Versioning

The major version follows naga's. Minor and patch releases belong to this
package. `nagaVersion` exports the bundled naga version.

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or
[MIT license](LICENSE-MIT) at your option.
