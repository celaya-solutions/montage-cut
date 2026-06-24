import { spawn as nodeSpawn } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Minimal child-process surface the runner depends on (node:child_process satisfies it). */
export interface RunnerChildProcess {
	stdout: { on(event: "data", cb: (chunk: unknown) => void): void } | null;
	stderr: { on(event: "data", cb: (chunk: unknown) => void): void } | null;
	on(event: "close", cb: (code: number | null) => void): this;
	on(event: "error", cb: (err: Error) => void): this;
}

export type SpawnFn = (
	command: string,
	args: string[],
	options: { cwd: string },
) => RunnerChildProcess;

export interface RunOpenMontageDeps {
	/** injectable for tests; defaults to node:child_process spawn */
	spawn?: SpawnFn;
	/** working dir; defaults to OPENMONTAGE_DIR or the sibling ../OpenMontage */
	cwd?: string;
	/**
	 * argv to run. Defaults to OPENMONTAGE_RUN_CMD split on whitespace.
	 * OpenMontage ships no prompt->session CLI (it is agent-first; see
	 * docs/openmontage-bridge.md), so a command MUST be configured.
	 */
	command?: string[];
	/** resolves the produced session dir; defaults to newest projects/<slug>/ */
	resolveSessionDir?: (ctx: { cwd: string; outDir: string }) => Promise<string>;
}

export type OpenMontageRunnerErrorCode =
	| "no-command"
	| "spawn-failed"
	| "nonzero-exit"
	| "no-session-dir";

export class OpenMontageRunnerError extends Error {
	readonly code: OpenMontageRunnerErrorCode;
	readonly exitCode?: number | null;
	constructor(code: OpenMontageRunnerErrorCode, message: string, exitCode?: number | null) {
		super(message);
		this.name = "OpenMontageRunnerError";
		this.code = code;
		this.exitCode = exitCode;
	}
}

/** Default cwd: OPENMONTAGE_DIR, else the sibling OpenMontage of the opencut tree. */
function defaultCwd(): string {
	if (process.env.OPENMONTAGE_DIR) return process.env.OPENMONTAGE_DIR;
	// four ".." from src: src -> openmontage-bridge -> packages -> <opencut tree>
	// -> <parent>; OpenMontage is a sibling of the opencut tree under <parent>.
	return resolve(import.meta.dir, "../../../../OpenMontage");
}

/** Buffers stream chunks, emitting one onProgress call per complete line. */
function lineEmitter(onProgress?: (line: string) => void) {
	let buf = "";
	return {
		push: (chunk: unknown) => {
			buf += String(chunk);
			let i = buf.indexOf("\n");
			while (i >= 0) {
				onProgress?.(buf.slice(0, i).replace(/\r$/, ""));
				buf = buf.slice(i + 1);
				i = buf.indexOf("\n");
			}
		},
		flush: () => {
			const rest = buf.replace(/\r$/, "");
			buf = "";
			if (rest) onProgress?.(rest);
		},
	};
}

function defaultCommand(): string[] {
	// ponytail: naive whitespace split is fine for a configured cmd; quote-aware
	// parsing only if someone actually needs spaces in an arg.
	const raw = process.env.OPENMONTAGE_RUN_CMD?.trim();
	return raw ? raw.split(/\s+/) : [];
}

/** Newest immediate subdirectory of <cwd>/projects (slug isn't derivable from the prompt). */
async function newestProjectDir(ctx: { cwd: string }): Promise<string> {
	const projectsDir = join(ctx.cwd, "projects");
	const entries = await readdir(projectsDir, { withFileTypes: true });
	let newest: { path: string; mtime: number } | null = null;
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const full = join(projectsDir, entry.name);
		const mtime = (await stat(full)).mtimeMs;
		if (!newest || mtime > newest.mtime) newest = { path: full, mtime };
	}
	if (!newest) {
		throw new OpenMontageRunnerError("no-session-dir", `No session produced under ${projectsDir}`);
	}
	return newest.path;
}

/**
 * Spawns OpenMontage to generate a session from a prompt, streaming stdout/stderr
 * to onProgress, and resolves with the produced session directory. Rejects with a
 * typed OpenMontageRunnerError on any failure.
 */
export function runOpenMontage(
	prompt: string,
	outDir: string,
	onProgress?: (line: string) => void,
	deps: RunOpenMontageDeps = {},
): Promise<string> {
	const spawn = deps.spawn ?? (nodeSpawn as unknown as SpawnFn);
	const cwd = deps.cwd ?? defaultCwd();
	const command = deps.command ?? defaultCommand();
	const resolveSessionDir = deps.resolveSessionDir ?? newestProjectDir;

	if (command.length === 0) {
		return Promise.reject(
			new OpenMontageRunnerError(
				"no-command",
				"No OpenMontage run command configured. Set OPENMONTAGE_RUN_CMD or pass deps.command. " +
					"OpenMontage has no prompt->session CLI (it is agent-first); see docs/openmontage-bridge.md.",
			),
		);
	}

	return new Promise<string>((resolvePromise, reject) => {
		const [bin, ...args] = command;
		let child: RunnerChildProcess;
		try {
			child = spawn(bin, [...args, prompt], { cwd });
		} catch (err) {
			reject(new OpenMontageRunnerError("spawn-failed", `Failed to spawn ${bin}: ${String(err)}`));
			return;
		}

		// child 'data' chunks split/merge lines arbitrarily; buffer into whole lines
		// so onProgress honors its (line: string) contract (and SSE emits clean events).
		const out = lineEmitter(onProgress);
		const err = lineEmitter(onProgress);
		child.stdout?.on("data", out.push);
		child.stderr?.on("data", err.push);

		child.on("error", (e) => {
			out.flush();
			err.flush();
			reject(new OpenMontageRunnerError("spawn-failed", `Failed to spawn ${bin}: ${e.message}`));
		});
		child.on("close", (code) => {
			out.flush();
			err.flush();
			if (code !== 0) {
				reject(
					new OpenMontageRunnerError("nonzero-exit", `OpenMontage exited with code ${code}`, code),
				);
				return;
			}
			resolveSessionDir({ cwd, outDir }).then(resolvePromise, reject);
		});
	});
}
