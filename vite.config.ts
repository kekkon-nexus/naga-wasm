import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

import fmt from "@kekkon-nexus/config/oxfmt";
import base from "@kekkon-nexus/config/oxlint";
import vp from "@kekkon-nexus/config/oxlint/vite-plus";
import { defineConfig } from "vite-plus";

import { nagaVersion } from "./npm/src/version.ts";

const root = import.meta.dirname;
const run = (file: string, args: string[]) =>
	execFileSync(file, args, { cwd: root, stdio: "inherit" });

const buildWasm = (outDir: string) => {
	const metadata = JSON.parse(
		execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
			cwd: root,
			encoding: "utf8",
		}),
	) as { packages: { name: string; version: string }[] };
	const locked = (name: string) =>
		metadata.packages.find((crate) => crate.name === name)?.version;

	const cli = execFileSync("wasm-bindgen", ["--version"], { encoding: "utf8" })
		.trim()
		.split(" ")[1];
	if (cli !== locked("wasm-bindgen")) {
		throw new Error(
			`wasm-bindgen CLI ${cli} does not match Cargo.lock ${locked("wasm-bindgen")}`,
		);
	}
	if (nagaVersion !== locked("naga")) {
		throw new Error(
			`nagaVersion ${nagaVersion} does not match Cargo.lock naga ${locked("naga")}`,
		);
	}

	const wasm = path.join(outDir, "wasm");
	rmSync(outDir, { recursive: true, force: true });
	run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"]);
	run("wasm-bindgen", [
		"--target",
		"web",
		"--weak-refs",
		"--out-dir",
		wasm,
		"target/wasm32-unknown-unknown/release/naga.wasm",
	]);
	run("wasm-opt", [
		"-Oz",
		`${wasm}/naga_bg.wasm`,
		"-o",
		`${wasm}/naga_bg.wasm`,
	]);
};

export default defineConfig({
	fmt: {
		...fmt,
		ignorePatterns: ["**/*.toml"],
	},
	lint: {
		extends: [base, vp],
		env: {
			"builtin": true,
			"shared-node-browser": true,
			"browser": true,
			"node": true,
		},
		options: {
			typeAware: true,
			typeCheck: true,
		},
	},
	staged: {
		"*.rs": () => [
			"cargo fmt --all",
			"cargo clippy --workspace --all-targets --all-features --allow-staged --allow-dirty --fix -- -D warnings",
		],
		"*.toml": ["tombi format", "tombi lint"],
		// v8r rejects absolute paths
		"*.{json,jsonc,yaml,yml}": (files) =>
			`v8r ${files.map((file) => path.relative(".", file)).join(" ")}`,
		"*": "vp check --fix --no-error-on-unmatched-pattern",
	},

	pack: {
		workspace: ["npm"],

		entry: ["src/**/*.ts"],
		deps: {
			neverBundle: [/^\.\/wasm\//u],
		},

		unbundle: true,
		fixedExtension: false,

		dts: { generator: "tsrs" },
		sourcemap: true,

		// build:prepare runs before clean, so the hook cleans before writing the wasm
		clean: false,
		hooks: {
			"build:prepare": ({ options }) => buildWasm(options.outDir),
		},
		copy: [
			{
				from: ["../README.md", "../LICENSE-MIT", "../LICENSE-APACHE"],
				to: ".",
			},
		],
	},

	run: {
		tasks: {
			"check": {
				command: "vp check",
				dependsOn: ["check:rust", "check:toml", "check:schema"],
			},
			"check:rust": {
				command: [
					"cargo fmt --all --check",
					"cargo clippy --workspace --all-targets --all-features -- -D warnings",
				],
			},
			"check:toml": {
				command: ["tombi format --check", "tombi lint"],
			},
			"check:schema": {
				command: "v8r '**/*.{json,jsonc,yaml,yml}'",
			},

			"fix": {
				command: "vp check --fix",
				dependsOn: ["fix:rust", "fix:toml", "check:schema"],
			},
			"fix:rust": {
				command: [
					"cargo fmt --all",
					"cargo clippy --workspace --all-targets --all-features --allow-staged --allow-dirty --fix",
				],
				cache: false,
			},
			"fix:toml": {
				command: ["tombi format", "tombi lint"],
				cache: false,
			},

			"test": {
				command: "vp test run",
				dependsOn: ["build"],
			},
		},
	},
});
