import { readFileSync } from "node:fs";

import {
	type GlslWriteOptions,
	type HlslWriteOptions,
	NagaError,
	parseGlsl,
	parseSpirv,
	parseWgsl,
	translate,
	validate,
	writeGlsl,
	writeHlsl,
	writeMsl,
	writeSpirv,
	writeWgsl,
} from "naga-wasm";
import { describe, expect, it } from "vite-plus/test";

const fixture = (name: string) =>
	readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

const triangle = fixture("triangle.wgsl");
const color = fixture("color.frag");

describe("backends", () => {
	const module = parseWgsl(triangle);
	const info = validate(module);

	it("writes wgsl", () => {
		expect(writeWgsl(module, info)).toMatchSnapshot();
	});

	it("writes glsl", () => {
		expect(
			writeGlsl(module, info, {
				version: "300 es",
				stage: "vertex",
				entryPoint: "vs_main",
			}),
		).toMatchSnapshot();
		expect(
			writeGlsl(module, info, {
				version: "330",
				stage: "fragment",
				entryPoint: "fs_main",
			}),
		).toMatchSnapshot();
		const textured = parseWgsl(fixture("textured.wgsl"));
		expect(
			writeGlsl(textured, validate(textured), {
				version: "300 es",
				stage: "fragment",
				entryPoint: "fs_main",
			}),
		).toMatchSnapshot();
	});

	it("writes hlsl", () => {
		expect(writeHlsl(module, info)).toMatchSnapshot();
		expect(writeHlsl(module, info, { shaderModel: "6_0" })).toMatchSnapshot();
	});

	it("writes msl", () => {
		expect(writeMsl(module, info)).toMatchSnapshot();
		expect(writeMsl(module, info, { langVersion: [2, 1] })).toMatchSnapshot();
	});

	it("writes spirv that parses back", () => {
		const words = writeSpirv(module, info);
		expect(words[0]).toBe(0x07_23_02_03);

		const roundtrip = parseSpirv(words);
		expect(writeWgsl(roundtrip, validate(roundtrip))).toMatchSnapshot();
	});
});

describe("glsl reflection", () => {
	const module = parseWgsl(fixture("textured.wgsl"));
	const info = validate(module);

	it("maps generated names back to bindings", () => {
		const { code, reflection } = writeGlsl(module, info, {
			version: "300 es",
			stage: "fragment",
			entryPoint: "fs_main",
		});
		for (const name of [
			...Object.keys(reflection.textures),
			...Object.keys(reflection.uniforms),
		]) {
			expect(code).toContain(name);
		}
	});

	it("applies the binding map", () => {
		const { code } = writeGlsl(module, info, {
			version: "310 es",
			stage: "fragment",
			entryPoint: "fs_main",
			bindingMap: [
				{ group: 0, binding: 0, slot: 1 },
				{ group: 1, binding: 0, slot: 3 },
			],
		});
		expect(code).toContain("binding = 1) uniform Globals_block_0Fragment");
		expect(code).toContain("layout(binding = 3) uniform highp sampler2D");
	});
});

describe("writer flags", () => {
	const module = parseWgsl(triangle);
	const info = validate(module);
	const vertex = (flags?: GlslWriteOptions["flags"]) =>
		writeGlsl(module, info, {
			version: "300 es",
			stage: "vertex",
			entryPoint: "vs_main",
			flags,
		}).code;

	it("overrides glsl defaults", () => {
		expect(vertex()).toContain("gl_Position.yz");
		expect(vertex({ adjustCoordinateSpace: false })).not.toContain(
			"gl_Position.yz",
		);
	});

	it("keeps glsl defaults that are not overridden", () => {
		const glsl = vertex({ forcePointSize: true });
		expect(glsl).toContain("gl_PointSize");
		expect(glsl).toContain("gl_Position.yz");
	});

	it("sets wgsl flags", () => {
		expect(writeWgsl(module, info)).toContain("let x = ");
		expect(
			writeWgsl(module, info, { flags: { explicitTypes: true } }),
		).toContain("let x: f32 = ");
	});

	it("sets spirv flags", () => {
		const words = writeSpirv(module, info);
		expect(
			writeSpirv(module, info, { flags: { adjustCoordinateSpace: false } }),
		).not.toEqual(words);
		expect(
			writeSpirv(module, info, { flags: { debug: true } }).length,
		).toBeGreaterThan(words.length);
	});

	it("accepts undefined flags", () => {
		expect(vertex(undefined)).toBe(vertex());
	});
});

describe("writer options", () => {
	const compute = parseWgsl(
		"var<workgroup> data: array<f32, 4>;\n@group(0) @binding(0) var<storage, read_write> out: array<f32>;\n@compute @workgroup_size(4) fn main(@builtin(local_invocation_index) i: u32) { data[i] = 1.0; for (var j = 0u; j < i; j++) { out[j] = data[j]; } }",
	);
	const computeInfo = validate(compute);

	it("zero initializes glsl workgroup memory", () => {
		const glsl = (zeroInitializeWorkgroupMemory?: boolean) =>
			writeGlsl(compute, computeInfo, {
				version: "310 es",
				stage: "compute",
				entryPoint: "main",
				zeroInitializeWorkgroupMemory,
			}).code;
		expect(glsl()).toContain("data = float[4](0.0, 0.0, 0.0, 0.0);");
		expect(glsl(false)).not.toContain("data = float[4](0.0, 0.0, 0.0, 0.0);");
	});

	it("writes glsl multiview", () => {
		const module = parseWgsl(triangle);
		expect(
			writeGlsl(module, validate(module), {
				version: "310 es",
				stage: "vertex",
				entryPoint: "vs_main",
				multiview: 2,
			}).code,
		).toContain("#extension GL_EXT_multiview : require");
	});

	it("selects one hlsl entry point", () => {
		const module = parseWgsl(triangle);
		const { code, reflection } = writeHlsl(module, validate(module), {
			stage: "vertex",
			entryPoint: "vs_main",
		});
		expect(code).not.toContain("fs_main");
		expect(Object.keys(reflection.entryPoints)).toEqual(["vs_main"]);
	});

	it("requires stage with the hlsl entry point", () => {
		const module = parseWgsl(triangle);
		expect(() =>
			writeHlsl(module, validate(module), {
				entryPoint: "vs_main",
			} as HlslWriteOptions),
		).toThrow("stage and entryPoint must be set together");
	});

	it.each([
		["zeroInitializeWorkgroupMemory", "GroupMemoryBarrierWithGroupSync"],
		["restrictIndexing", "min(uint("],
		["forceLoopBounding", "loop_bound"],
	] as const)("turns off hlsl %s", (option, text) => {
		expect(writeHlsl(compute, computeInfo).code).toContain(text);
		expect(
			writeHlsl(compute, computeInfo, { [option]: false }).code,
		).not.toContain(text);
	});

	it("selects one msl entry point", () => {
		const module = parseWgsl(triangle);
		const { code, reflection } = writeMsl(module, validate(module), {
			stage: "vertex",
			entryPoint: "vs_main",
		});
		expect(code).not.toContain("fs_main");
		expect(Object.keys(reflection.entryPoints)).toEqual(["vs_main"]);
	});

	it.each([
		["zeroInitializeWorkgroupMemory", "metal::threadgroup_barrier"],
		["forceLoopBounding", "loop_bound"],
	] as const)("turns off msl %s", (option, text) => {
		expect(writeMsl(compute, computeInfo).code).toContain(text);
		expect(
			writeMsl(compute, computeInfo, { [option]: false }).code,
		).not.toContain(text);
	});

	it("forces msl point size", () => {
		const module = parseWgsl(triangle);
		expect(
			writeMsl(module, validate(module), { allowAndForcePointSize: true }).code,
		).toContain("[[point_size]]");
	});

	it("sets the spirv version", () => {
		const module = parseWgsl(triangle);
		expect(
			writeSpirv(module, validate(module), { langVersion: [1, 3] })[1],
		).toBe(0x00_01_03_00);
	});
});

describe("frontends", () => {
	it("accepts undefined defines", () => {
		expect(() =>
			parseGlsl(color, { stage: "fragment", defines: undefined }),
		).not.toThrow();
	});

	it("parses glsl", () => {
		const module = parseGlsl(color, { stage: "fragment" });
		expect(writeWgsl(module, validate(module))).toMatchSnapshot();
	});
});

describe("translate", () => {
	it("matches the handle api", () => {
		const module = parseWgsl(triangle);
		expect(translate({ from: "wgsl", to: "hlsl", source: triangle })).toEqual(
			writeHlsl(module, validate(module)),
		);
	});

	it("returns spirv words", () => {
		const words = translate({ from: "wgsl", to: "spirv", source: triangle });
		expect(words).toBeInstanceOf(Uint32Array);
		expect(
			translate({ from: "spirv", to: "wgsl", source: words }),
		).toMatchSnapshot();
	});

	it("passes frontend options", () => {
		expect(
			translate({
				from: "glsl",
				to: "wgsl",
				source: color,
				parseOptions: { stage: "fragment" },
			}),
		).toMatchSnapshot();
	});
});

describe("errors", () => {
	const thrown = (fn: () => unknown) => {
		try {
			fn();
		} catch (error) {
			return error;
		}
		throw new Error("expected a throw");
	};

	it("formats parse errors", () => {
		const error = thrown(() => parseWgsl("fn main( {"));
		expect(error).toBeInstanceOf(NagaError);
		expect(error).toMatchObject({
			kind: "parse",
			message: 'expected identifier, found "{"',
		});
		expect((error as NagaError).formatted).toMatchSnapshot();
	});

	it("formats validation errors", () => {
		const module = parseWgsl(
			"var<storage> data: array<f32>;\n@compute @workgroup_size(1) fn main() { data[0] = 1.0; }",
		);
		const error = thrown(() => validate(module));
		expect(error).toBeInstanceOf(NagaError);
		expect(error).toMatchObject({
			kind: "validation",
			message: "Global variable [0] 'data' is invalid",
		});
		expect((error as NagaError).formatted).toMatchSnapshot();
	});

	it("reports write errors", () => {
		const module = parseWgsl(triangle);
		const error = thrown(() =>
			writeGlsl(module, validate(module), {
				version: "300 es",
				stage: "fragment",
				entryPoint: "missing",
			}),
		);
		expect(error).toBeInstanceOf(NagaError);
		expect(error).toMatchObject({ kind: "write" });
	});
});

describe("disposal", () => {
	it("frees handles", () => {
		const module = parseWgsl(triangle);
		module.free();
		expect(() => validate(module)).toThrow("null pointer passed to rust");
	});

	it("frees handles with using", () => {
		let escaped;
		{
			using module = parseWgsl(triangle);
			escaped = module;
		}
		expect(() => validate(escaped)).toThrow("null pointer passed to rust");
	});
});
