import path from "node:path";

import fmt from "@kekkon-nexus/config/oxfmt";
import base from "@kekkon-nexus/config/oxlint";
import vp from "@kekkon-nexus/config/oxlint/vite-plus";
import { defineConfig } from "vite-plus";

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
