import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { assembleSession } from "./parse";
import type { OpenMontageSession } from "./types";

/**
 * Reads an OpenMontage session directory (node/filesystem) into a normalized,
 * all-seconds OpenMontageSession. Pure I/O: reads the artifacts and resolves
 * asset paths to absolute (+ session-root-relative); all dialect/shape logic
 * lives in the pure assembleSession (parse.ts), shared with the browser loader.
 *
 * Required: artifacts/edit_decisions.json. Optional: asset_manifest.json,
 * _timeline.json, render_report.json (their absence degrades gracefully).
 */
export async function readSession(dir: string): Promise<OpenMontageSession> {
	const sessionRoot = resolve(dir);

	const editDecisions = await readJson(join(sessionRoot, "artifacts", "edit_decisions.json"));
	if (!editDecisions) {
		throw new Error(
			`Not an OpenMontage session: missing artifacts/edit_decisions.json in ${sessionRoot}`,
		);
	}
	const manifest = await readJson(join(sessionRoot, "artifacts", "asset_manifest.json"));
	const timeline = await readJson(join(sessionRoot, "artifacts", "_timeline.json"));
	const renderReport = await readJson(join(sessionRoot, "artifacts", "render_report.json"));

	const projectId = editDecisions.metadata?.project_id;
	const slug = typeof projectId === "string" ? projectId : basename(sessionRoot);

	const resolveAssetPath = (given: string) => {
		const abs = given ? (isAbsolute(given) ? given : join(sessionRoot, given)) : sessionRoot;
		return { path: abs, relPath: relative(sessionRoot, abs) };
	};

	return assembleSession({
		sessionRoot,
		slug,
		editDecisions,
		manifest,
		timeline,
		renderReport,
		resolveAssetPath,
	});
}

async function readJson(path: string): Promise<Record<string, any> | null> {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch {
		return null;
	}
}
