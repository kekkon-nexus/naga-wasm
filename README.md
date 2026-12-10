# naga-wasm

[![npm](https://img.shields.io/npm/v/naga-wasm?logo=npm)](https://www.npmjs.com/package/naga-wasm)
[![CI](https://github.com/kekkon-nexus/naga-wasm/actions/workflows/ci.yaml/badge.svg)](https://github.com/kekkon-nexus/naga-wasm/actions/workflows/ci.yaml)
[![node](https://img.shields.io/node/v/naga-wasm?logo=nodedotjs)](https://nodejs.org)

The [naga](https://github.com/gfx-rs/wgpu/tree/trunk/naga) shader translator
from wgpu, compiled to WebAssembly.

Translate between WGSL, GLSL, SPIR-V, HLSL and MSL from JavaScript, in Node or
the browser, without shelling out to the naga CLI.

- Frontends: WGSL, GLSL, SPIR-V
- Backends: WGSL, GLSL, SPIR-V, HLSL, MSL

## Install

```sh
npm install naga-wasm
```

## Usage

```ts
import { translate } from "naga-wasm";

const { code } = translate({
	from: "wgsl",
	to: "glsl",
	source: wgsl,
	writeOptions: { version: "300 es", stage: "fragment", entryPoint: "main" },
});
```

In Node the WebAssembly module loads on import. In the browser, call `init()`
once before anything else:

```ts
import { init, translate } from "naga-wasm";

await init();
```

`init()` resolves the binary next to the module, which Vite and webpack 5
handle. To host it yourself, pass a URL, `Response` or bytes:

```ts
await init({ module_or_path: new URL("/naga_bg.wasm", location.href) });
```

The binary is exported as `naga-wasm/naga_bg.wasm`.

### Handles

`translate` is a shortcut for the handle API. Parse once to write several
outputs:

```ts
import { parseWgsl, validate, writeGlsl, writeHlsl } from "naga-wasm";

using module = parseWgsl(source);
using info = validate(module);

const glsl = writeGlsl(module, info, {
	version: "300 es",
	stage: "fragment",
	entryPoint: "fs_main",
}).code;
const hlsl = writeHlsl(module, info, { shaderModel: "6_0" }).code;
```

Handles hold WebAssembly memory. Release them with `using` or `free()`.

| Function                                                                                                                                     | Returns                |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `parseWgsl(source)`                                                                                                                          | `Module`               |
| `parseGlsl(source, { stage, defines? })`                                                                                                     | `Module`               |
| `parseSpirv(words)`                                                                                                                          | `Module`               |
| `validate(module)`                                                                                                                           | `ModuleInfo`           |
| `writeWgsl(module, info, { flags? })`                                                                                                        | `string`               |
| `writeGlsl(module, info, { version, stage, entryPoint, bindingMap?, zeroInitializeWorkgroupMemory?, multiview?, flags? })`                   | `{ code, reflection }` |
| `writeHlsl(module, info, { shaderModel?, stage?, entryPoint?, zeroInitializeWorkgroupMemory?, restrictIndexing?, forceLoopBounding? })`      | `{ code, reflection }` |
| `writeMsl(module, info, { langVersion?, stage?, entryPoint?, zeroInitializeWorkgroupMemory?, forceLoopBounding?, allowAndForcePointSize? })` | `{ code, reflection }` |
| `writeSpirv(module, info, { langVersion?, flags? })`                                                                                         | `Uint32Array`          |

`parseSpirv` accepts a `Uint8Array` or `Uint32Array`.

### GLSL reflection

naga merges each texture and sampler pair into one `sampler2D` and wraps
uniform buffers in blocks, both with generated names. `writeGlsl` returns
those names mapped back to their WGSL bindings, so a WebGL host can look up
uniform locations:

```ts
const { code, reflection } = writeGlsl(module, info, {
	version: "300 es",
	stage: "fragment",
	entryPoint: "fs_main",
});

reflection.textures;
// { _group_1_binding_0_fs: { texture: { group: 1, binding: 0 }, sampler: { group: 1, binding: 1 } } }
reflection.uniforms;
// { Globals_block_0Fragment: { group: 0, binding: 0 } }
```

`bindingMap` assigns explicit `layout(binding = N)` slots on GLSL versions
that support them:

```ts
writeGlsl(module, info, {
	version: "310 es",
	stage: "fragment",
	entryPoint: "fs_main",
	bindingMap: [{ group: 1, binding: 0, slot: 3 }],
});
```

### HLSL and MSL reflection

`writeHlsl` and `writeMsl` return `{ code, reflection }` where
`reflection.entryPoints` maps each WGSL entry point to its written name, or to
an error when naga could not write it:

```ts
const { reflection } = writeMsl(module, info);
reflection.entryPoints;
// { vs_main: { name: "vs_main" }, fs_main: { name: "fs_main" } }
```

`translate` returns the same output as the writer for its target.

### Writer flags

`flags` override naga's writer flags one at a time and keep the rest at their
defaults:

```ts
writeGlsl(module, info, {
	version: "300 es",
	stage: "vertex",
	entryPoint: "vs_main",
	flags: { forcePointSize: true },
});
```

### Errors

Failures throw a `NagaError` with:

- `kind`: `"parse"`, `"validation"` or `"write"`
- `message`: a one-line summary
- `formatted`: naga's full report, including source spans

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

The major version follows naga's major version. Minor and patch releases
belong to this package. The bundled naga version is exported as `nagaVersion`
and noted in each release.

## License

This project is licensed under either of:

- Apache License, Version 2.0, ([LICENSE-APACHE](LICENSE-APACHE) or
  <http://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or
  <http://opensource.org/licenses/MIT>)

at your option.
