import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { OpenMontageRunnerError, runOpenMontage } from "../src/runner";

/** A fake child_process.spawn that scripts stdout/stderr/close|error events. */
function fakeSpawn(script: {
	stdout?: string[];
	stderr?: string[];
	close?: number | null;
	error?: Error;
}) {
	const calls: Array<{ command: string; args: string[]; cwd?: string }> = [];
	const spawn = (command: string, args: string[], options: { cwd?: string }) => {
		calls.push({ command, args, cwd: options?.cwd });
		const proc = new EventEmitter() as EventEmitter & {
			stdout: EventEmitter;
			stderr: EventEmitter;
		};
		proc.stdout = new EventEmitter();
		proc.stderr = new EventEmitter();
		queueMicrotask(() => {
			for (const line of script.stdout ?? []) proc.stdout.emit("data", Buffer.from(line));
			for (const line of script.stderr ?? []) proc.stderr.emit("data", Buffer.from(line));
			if (script.error) proc.emit("error", script.error);
			else proc.emit("close", script.close ?? 0);
		});
		return proc;
	};
	return { spawn, calls };
}

const ORIGINAL_ENV = { ...process.env };
beforeEach(() => {
	delete process.env.OPENMONTAGE_DIR;
	delete process.env.OPENMONTAGE_RUN_CMD;
});
afterEach(() => {
	process.env = { ...ORIGINAL_ENV };
});

describe("runOpenMontage", () => {
	test("spawns in the given cwd, streams progress, resolves with the session dir", async () => {
		const { spawn, calls } = fakeSpawn({ stdout: ["building...\n", "done\n"], close: 0 });
		const progress: string[] = [];
		const dir = await runOpenMontage("explain the sky", "/out", (line) => progress.push(line), {
			spawn: spawn as never,
			command: ["mycli", "--go"],
			cwd: "/abs/OpenMontage",
			resolveSessionDir: async () => "/abs/OpenMontage/projects/explain-the-sky",
		});

		expect(dir).toBe("/abs/OpenMontage/projects/explain-the-sky");
		expect(calls).toHaveLength(1);
		expect(calls[0].cwd).toBe("/abs/OpenMontage");
		expect(calls[0].command).toBe("mycli");
		// prompt is passed through to the child
		expect(calls[0].args).toContain("explain the sky");
		expect(progress.join("")).toContain("building...");
		expect(progress.join("")).toContain("done");
	});

	test("buffers stream chunks into whole lines for onProgress", async () => {
		// chunks split a line mid-word and merge two lines in one chunk
		const { spawn } = fakeSpawn({ stdout: ["hel", "lo wor", "ld\nnext\n"], close: 0 });
		const lines: string[] = [];
		await runOpenMontage("p", "/out", (line) => lines.push(line), {
			spawn: spawn as never,
			command: ["mycli"],
			cwd: "/x",
			resolveSessionDir: async () => "/x/projects/p",
		});
		expect(lines).toEqual(["hello world", "next"]);
	});

	test("rejects with a typed error on non-zero exit", async () => {
		const { spawn } = fakeSpawn({ stderr: ["boom\n"], close: 2 });
		const promise = runOpenMontage("p", "/out", undefined, {
			spawn: spawn as never,
			command: ["mycli"],
			cwd: "/x",
			resolveSessionDir: async () => "/x/projects/p",
		});
		await expect(promise).rejects.toBeInstanceOf(OpenMontageRunnerError);
		await promise.catch((e: OpenMontageRunnerError) => {
			expect(e.exitCode).toBe(2);
		});
	});

	test("rejects with a typed error when the process fails to start", async () => {
		const { spawn } = fakeSpawn({ error: new Error("ENOENT") });
		const promise = runOpenMontage("p", "/out", undefined, {
			spawn: spawn as never,
			command: ["mycli"],
			cwd: "/x",
			resolveSessionDir: async () => "/x/projects/p",
		});
		await expect(promise).rejects.toBeInstanceOf(OpenMontageRunnerError);
	});

	test("defaults cwd to OPENMONTAGE_DIR when set", async () => {
		process.env.OPENMONTAGE_DIR = "/env/OpenMontage";
		const { spawn, calls } = fakeSpawn({ close: 0 });
		await runOpenMontage("p", "/out", undefined, {
			spawn: spawn as never,
			command: ["mycli"],
			resolveSessionDir: async () => "/env/OpenMontage/projects/p",
		});
		expect(calls[0].cwd).toBe("/env/OpenMontage");
	});

	test("throws a typed error when no run command is configured", async () => {
		const { spawn } = fakeSpawn({ close: 0 });
		await expect(
			runOpenMontage("p", "/out", undefined, { spawn: spawn as never, cwd: "/x" }),
		).rejects.toBeInstanceOf(OpenMontageRunnerError);
	});
});
