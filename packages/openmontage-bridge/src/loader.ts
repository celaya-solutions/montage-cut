import { readFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type {
	OmAsset,
	OmAssetType,
	OmAudioRef,
	OmCaption,
	OmCut,
	OpenMontageSession,
} from "./types";

/**
 * Reads an OpenMontage session directory into a normalized, all-seconds
 * OpenMontageSession. Pure I/O: parses artifacts and resolves asset paths to
 * absolute (plus a session-root-relative `relPath`), with no transform logic.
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

	const slug = str(obj(editDecisions.metadata).project_id) ?? basename(sessionRoot);

	const assets = arr(obj(manifest).assets).map((raw) => toAsset(obj(raw), sessionRoot));
	const cuts = arr(editDecisions.cuts).map((raw) => toCut(obj(raw)));
	const captions = arr(editDecisions.captions).map((raw) => toCaption(obj(raw)));

	// nested `audio.{narration,music}` (explainer) or top-level (cinematic variant)
	const audio = obj(editDecisions.audio);
	const narration = toAudioRef(audio.narration ?? editDecisions.narration, assets, "narration", sessionRoot);
	const music = toAudioRef(audio.music ?? editDecisions.music, assets, "music", sessionRoot);

	const subtitles = obj(editDecisions.subtitles);
	const subtitlesEnabled =
		typeof subtitles.enabled === "boolean" ? subtitles.enabled : captions.length > 0;

	const firstOutput = obj(arr(obj(renderReport).outputs)[0]);
	const fps = pos(firstOutput.fps) ?? 30;
	const maxCutEnd = cuts.reduce((max, c) => Math.max(max, c.outSeconds), 0);
	const totalSeconds =
		pos(obj(timeline).total) ??
		pos(firstOutput.duration_seconds) ??
		(maxCutEnd > 0 ? maxCutEnd : undefined);

	return { sessionRoot, slug, fps, totalSeconds, cuts, captions, narration, music, assets, subtitlesEnabled };
}

function toAsset(raw: Record<string, unknown>, root: string): OmAsset {
	// explainer manifests use `path`; cinematic/HyperFrames use workspace_path/staged_path
	const given = str(raw.path) ?? str(raw.workspace_path) ?? str(raw.staged_path) ?? "";
	const abs = isAbsolute(given) ? given : join(root, given);
	return {
		id: str(raw.id) ?? basename(given),
		type: normalizeType(str(raw.type), str(raw.subtype)),
		subtype: str(raw.subtype),
		path: abs,
		relPath: relative(root, abs),
		durationSeconds: num(raw.duration_seconds),
	};
}

function toCut(raw: Record<string, unknown>): OmCut {
	return {
		// explainer cuts have `id`; cinematic cuts key on `scene`
		id: str(raw.id) ?? str(raw.scene) ?? "",
		inSeconds: num(raw.in_seconds) ?? 0,
		outSeconds: num(raw.out_seconds) ?? 0,
		type: str(raw.type),
		// explainer uses `text`; cinematic on-screen copy is under `overlay`
		text: str(raw.text) ?? str(raw.overlay),
		assetId: str(raw.asset) ?? str(raw.asset_id),
	};
}

function toCaption(raw: Record<string, unknown>): OmCaption {
	// captions are the only millisecond unit in OpenMontage; normalize to seconds
	const start = num(raw.start_seconds) ?? msToS(num(raw.startMs)) ?? 0;
	const end = num(raw.end_seconds) ?? msToS(num(raw.endMs)) ?? 0;
	// guard against a missing/earlier end producing a negative span downstream
	return { word: str(raw.word) ?? "", startSeconds: start, endSeconds: Math.max(start, end) };
}

function toAudioRef(
	rawAudio: unknown,
	assets: OmAsset[],
	subtype: string,
	root: string,
): OmAudioRef | undefined {
	const raw = rawAudio as Record<string, unknown> | null | undefined;
	if (!raw) return undefined;
	const src = str(raw.src);
	const asset = assets.find((a) => a.subtype === subtype);
	const relPath = src ? toRel(src, root) : asset?.relPath;
	if (!relPath && !asset) return undefined;
	return {
		assetId: asset?.id,
		relPath: relPath ?? asset?.relPath,
		volume: num(raw.volume),
		fadeInSeconds: num(raw.fadeInSeconds),
		fadeOutSeconds: num(raw.fadeOutSeconds),
		offsetSeconds: num(raw.offsetSeconds),
	};
}

function normalizeType(type?: string, subtype?: string): OmAssetType {
	const t = (type ?? subtype ?? "").toLowerCase();
	if (["image", "diagram", "subtitle", "lut", "font"].includes(t)) return "image";
	if (["video", "animation", "screen_recording", "code_snippet"].includes(t)) return "video";
	return "audio"; // audio | narration | music | sfx | fallback
}

const toRel = (p: string, root: string): string =>
	isAbsolute(p) ? relative(root, p) : relative(root, join(root, p));

async function readJson(path: string): Promise<Record<string, any> | null> {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch {
		return null;
	}
}

// Narrow helpers — OpenMontage artifacts are external/loosely-typed JSON.
const obj = (v: unknown): Record<string, any> =>
	v && typeof v === "object" ? (v as Record<string, any>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined =>
	typeof v === "number" && Number.isFinite(v) ? v : undefined;
/** like num(), but a non-positive value (e.g. a literal 0 fps/duration) is treated as absent */
const pos = (v: unknown): number | undefined => {
	const n = num(v);
	return n !== undefined && n > 0 ? n : undefined;
};
const msToS = (ms?: number): number | undefined => (ms === undefined ? undefined : ms / 1000);
