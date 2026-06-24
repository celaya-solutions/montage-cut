import type {
	OmAsset,
	OmAssetType,
	OmAudioRef,
	OmCaption,
	OmCut,
	OpenMontageSession,
} from "./types";

/**
 * Pure session assembly — NO node/browser imports. Both the node loader
 * (loader.ts) and a browser FileList loader build the parsed artifact JSON and
 * an asset-path resolver, then call this. Keeps the OpenMontage dialect handling
 * (explainer vs cinematic) in one place.
 */
export interface ResolvedAssetPath {
	/** absolute path (node) or a portable reference (browser) */
	path: string;
	/** path relative to the session root */
	relPath: string;
}
export type ResolveAssetPath = (given: string) => ResolvedAssetPath;

export interface AssembleInput {
	sessionRoot: string;
	slug: string;
	editDecisions: Record<string, any>;
	manifest?: Record<string, any> | null;
	timeline?: Record<string, any> | null;
	renderReport?: Record<string, any> | null;
	resolveAssetPath: ResolveAssetPath;
}

export function assembleSession(input: AssembleInput): OpenMontageSession {
	const { sessionRoot, slug, editDecisions, resolveAssetPath } = input;
	const manifest = obj(input.manifest);
	const timeline = obj(input.timeline);
	const renderReport = obj(input.renderReport);

	const assets = arr(manifest.assets).map((raw) => toAsset(obj(raw), resolveAssetPath));
	const cuts = arr(editDecisions.cuts).map((raw) => toCut(obj(raw)));
	const captions = arr(editDecisions.captions).map((raw) => toCaption(obj(raw)));

	// nested `audio.{narration,music}` (explainer) or top-level (cinematic variant)
	const audio = obj(editDecisions.audio);
	const narration = toAudioRef(audio.narration ?? editDecisions.narration, assets, "narration", resolveAssetPath);
	const music = toAudioRef(audio.music ?? editDecisions.music, assets, "music", resolveAssetPath);

	const subtitles = obj(editDecisions.subtitles);
	const subtitlesEnabled =
		typeof subtitles.enabled === "boolean" ? subtitles.enabled : captions.length > 0;

	const firstOutput = obj(arr(renderReport.outputs)[0]);
	const fps = pos(firstOutput.fps) ?? 30;
	const maxCutEnd = cuts.reduce((max, c) => Math.max(max, c.outSeconds), 0);
	const totalSeconds =
		pos(timeline.total) ??
		pos(firstOutput.duration_seconds) ??
		(maxCutEnd > 0 ? maxCutEnd : undefined);

	return { sessionRoot, slug, fps, totalSeconds, cuts, captions, narration, music, assets, subtitlesEnabled };
}

function toAsset(raw: Record<string, any>, resolve: ResolveAssetPath): OmAsset {
	// explainer manifests use `path`; cinematic/HyperFrames use workspace_path/staged_path
	const given = str(raw.path) ?? str(raw.workspace_path) ?? str(raw.staged_path) ?? "";
	const { path, relPath } = resolve(given);
	return {
		id: str(raw.id) ?? basenamePosix(given),
		type: normalizeType(str(raw.type), str(raw.subtype)),
		subtype: str(raw.subtype),
		path,
		relPath,
		durationSeconds: num(raw.duration_seconds),
	};
}

function toCut(raw: Record<string, any>): OmCut {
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

function toCaption(raw: Record<string, any>): OmCaption {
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
	resolve: ResolveAssetPath,
): OmAudioRef | undefined {
	const raw = rawAudio as Record<string, any> | null | undefined;
	if (!raw) return undefined;
	const src = str(raw.src);
	const asset = assets.find((a) => a.subtype === subtype);
	const relPath = src ? resolve(src).relPath : asset?.relPath;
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
const basenamePosix = (p: string): string => p.split("/").pop() || p;
