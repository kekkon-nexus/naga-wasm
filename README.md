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

`parseOptions` holds the frontend's options and `writeOptions` the backend's,
both listed under [Frontends](#frontends) and [Backends](#backends). Only GLSL
needs `parseOptions`.

`translate` returns what the backend's writer returns: a `string` for WGSL, a
`Uint32Array` for SPIR-V, and `{ code, reflection }` for GLSL, HLSL and MSL.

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

Each frontend returns a `Module`. `validate(module)` checks it and returns the
`ModuleInfo` every writer takes alongside it.

| Function                     | Input                                            |
| ---------------------------- | ------------------------------------------------ |
| `parseWgsl(source)`          | WGSL source as a `string`                        |
| `parseGlsl(source, options)` | GLSL source as a `string`                        |
| `parseSpirv(words)`          | SPIR-V binary as a `Uint8Array` or `Uint32Array` |

`parseGlsl` options:

| Option    | Effect                                      |
| --------- | ------------------------------------------- |
| `stage`   | `"vertex"`, `"fragment"` or `"compute"`     |
| `defines` | Preprocessor defines as `{ NAME: "value" }` |

### Backends

Options mirror naga's in camelCase and keep naga's defaults. A flag left out
keeps its default, so `flags: { forcePointSize: true }` only turns that one
on.

#### `writeWgsl(module, info, options?)`

Returns a `string`.

| Option                | Default | Effect                                      |
| --------------------- | ------- | ------------------------------------------- |
| `flags.explicitTypes` | `false` | Annotate every type instead of inferring it |

#### `writeGlsl(module, info, options)`

Returns `{ code, reflection }`.

| Option                          | Default | Effect                                                                      |
| ------------------------------- | ------- | --------------------------------------------------------------------------- |
| `version`                       |         | Target version, e.g. `"330"` or `"300 es"`                                  |
| `stage`, `entryPoint`           |         | The entry point to write; GLSL holds one per output                         |
| `bindingMap`                    |         | `layout(binding = N)` slots, see [GLSL reflection](#glsl)                   |
| `zeroInitializeWorkgroupMemory` | `true`  | Zero workgroup variables at the start of compute shaders, as WGSL requires  |
| `multiview`                     |         | How many views to render to                                                 |
| `flags.adjustCoordinateSpace`   | `true`  | Flip output Y and extend Z from (0, 1) to (-1, 1)                           |
| `flags.forcePointSize`          | `false` | Write `gl_PointSize`, needed to draw points                                 |
| `flags.textureShadowLod`        | `false` | Use `GL_EXT_texture_shadow_lod` for shadow sampling                         |
| `flags.drawParameters`          | `false` | Use `ARB_shader_draw_parameters` for base vertex, base instance and draw ID |
| `flags.includeUnusedItems`      | `false` | Keep globals, constants and functions the entry point doesn't use           |

#### `writeHlsl(module, info, options?)`

Returns `{ code, reflection }`.

| Option                          | Default | Effect                                                                     |
| ------------------------------- | ------- | -------------------------------------------------------------------------- |
| `shaderModel`                   | `"5_1"` | Target shader model, `"5_0"` to `"6_9"`                                    |
| `stage`, `entryPoint`           |         | Write only this entry point instead of all of them                         |
| `zeroInitializeWorkgroupMemory` | `true`  | Zero workgroup variables at the start of compute shaders, as WGSL requires |
| `restrictIndexing`              | `true`  | Clamp vector, matrix and array indices to their bounds                     |
| `forceLoopBounding`             | `true`  | Add a counter to every loop so the compiler can't assume it never ends     |

#### `writeMsl(module, info, options?)`

Returns `{ code, reflection }`.

| Option                          | Default  | Effect                                                                     |
| ------------------------------- | -------- | -------------------------------------------------------------------------- |
| `langVersion`                   | `[1, 0]` | Target Metal version as `[major, minor]`                                   |
| `stage`, `entryPoint`           |          | Write only this entry point instead of all of them                         |
| `zeroInitializeWorkgroupMemory` | `true`   | Zero workgroup variables at the start of compute shaders, as WGSL requires |
| `forceLoopBounding`             | `true`   | Add a counter to every loop so the compiler can't assume it never ends     |
| `allowAndForcePointSize`        | `false`  | Write `[[point_size]]` from vertex shaders, needed to draw points          |

#### `writeSpirv(module, info, options?)`

Returns a `Uint32Array`.

| Option                        | Default  | Effect                                                       |
| ----------------------------- | -------- | ------------------------------------------------------------ |
| `langVersion`                 | `[1, 0]` | Target SPIR-V version as `[major, minor]`                    |
| `flags.adjustCoordinateSpace` | `true`   | Flip output Y                                                |
| `flags.labelVaryings`         | `true`   | Name the input and output locations                          |
| `flags.clampFragDepth`        | `true`   | Clamp fragment depth output between 0 and 1                  |
| `flags.forcePointSize`        | `false`  | Write `PointSize` from vertex shaders, needed to draw points |
| `flags.debug`                 | `false`  | Add debug labels for everything                              |

## Reflection

### GLSL

naga merges each texture and sampler pair into one `sampler2D` and wraps
uniform buffers in blocks, all with generated names. `reflection` maps them
back to their WGSL bindings, so a WebGL host can look up uniform locations:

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

`reflection.entryPoints` maps each WGSL entry point to its name in the output,
or to an error when naga couldn't write it. With `stage` and `entryPoint` set,
it only holds that one.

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

This project is licensed under either of:

- Apache License, Version 2.0, ([LICENSE-APACHE](LICENSE-APACHE) or
  <http://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or
  <http://opensource.org/licenses/MIT>)

at your option.
