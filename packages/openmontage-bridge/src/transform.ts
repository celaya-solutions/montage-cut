import type {
	OcAudioElement,
	OcMediaElement,
	OcScene,
	OcTextElement,
	OcTrack,
	OmAsset,
	OmAudioRef,
	OpenCutProject,
	OpenMontageSession,
} from "./types";

/**
 * Pure, synchronous map from an OpenMontageSession to an OpenCutProject.
 *
 * Mapping (see docs/openmontage-bridge.md):
 *   cut with a media asset  -> image/video clip on the main video track
 *   cut with on-screen text -> text clip on the "Scene Text" track (incl. code-driven cuts)
 *   narration ref           -> first audio track
 *   music ref               -> second audio track
 *   captions                -> text clips on the "Subtitles" track
 *
 * No I/O. Element ids are deterministic transport placeholders; OpenCut mints
 * real UUIDs (and real mediaIds) when the UI inserts these via the timeline manager.
 */
export function toOpenCutProject(session: OpenMontageSession): OpenCutProject {
	const assetById = new Map<string, OmAsset>(
		session.assets.map((a) => [a.id, a]),
	);
	const tracks: OcTrack[] = [];

	// Main video track + scene-text clips, walked together per cut. Element ids are
	// index-based so they stay unique even when cuts lack ids (cinematic variant).
	const videoElements: OcMediaElement[] = [];
	const sceneTextElements: OcTextElement[] = [];
	session.cuts.forEach((cut, ci) => {
		const duration = round(cut.outSeconds - cut.inSeconds);
		const asset = cut.assetId ? assetById.get(cut.assetId) : undefined;
		if (asset && (asset.type === "image" || asset.type === "video")) {
			videoElements.push({
				id: `vid-${ci}`,
				name: basename(asset.relPath) ?? (cut.id || `clip-${ci}`),
				type: asset.type,
				startTime: cut.inSeconds,
				duration,
				trimStart: 0,
				trimEnd: 0,
				assetPath: asset.relPath,
			});
		}
		if (cut.text) {
			sceneTextElements.push({
				id: `txt-cut-${ci}`,
				name: cut.text.slice(0, 40),
				type: "text",
				content: cut.text,
				startTime: cut.inSeconds,
				duration,
				trimStart: 0,
				trimEnd: 0,
			});
		}
	});
	// OpenCut requires exactly one main video track, always present (even empty).
	tracks.push({
		id: "track-video-main",
		type: "video",
		name: "Video",
		isMain: true,
		elements: videoElements,
	});

	const narration = audioElement("narration", "Narration", session.narration, session, assetById);
	if (narration) {
		tracks.push({ id: "track-audio-narration", type: "audio", name: "Narration", elements: [narration] });
	}
	const music = audioElement("music", "Music", session.music, session, assetById);
	if (music) {
		tracks.push({ id: "track-audio-music", type: "audio", name: "Music", elements: [music] });
	}

	if (session.subtitlesEnabled) {
		// drop empty words (OpenCut rejects text elements with no content)
		const elements: OcTextElement[] = session.captions
			.filter((c) => c.word)
			.map((c, i) => ({
				id: `txt-cap-${i}`,
				name: c.word,
				type: "text",
				content: c.word,
				startTime: c.startSeconds,
				duration: Math.max(0, round(c.endSeconds - c.startSeconds)),
				trimStart: 0,
				trimEnd: 0,
			}));
		if (elements.length > 0) {
			tracks.push({ id: "track-text-subtitles", type: "text", name: "Subtitles", elements });
		}
	}

	if (sceneTextElements.length > 0) {
		tracks.push({ id: "track-text-scene", type: "text", name: "Scene Text", elements: sceneTextElements });
	}

	// OpenCut force-pins the earliest main-video clip to time 0 on insert. Shift the
	// whole timeline by that clip's start so every track stays aligned with it
	// (no-op for real sessions, which already start at 0). Clamp to >= 0.
	const videoStart = videoElements.length > 0
		? Math.min(...videoElements.map((e) => e.startTime))
		: 0;
	if (videoStart > 0) {
		for (const track of tracks) {
			for (const el of track.elements) {
				el.startTime = Math.max(0, round(el.startTime - videoStart));
			}
		}
	}

	const sceneId = `scene-${session.slug}`;
	const scene: OcScene = { id: sceneId, name: "Main scene", isMain: true, tracks };

	return {
		metadata: { name: session.slug, duration: computeDuration(tracks, session.totalSeconds) },
		settings: { fps: session.fps },
		scenes: [scene],
		currentSceneId: sceneId,
	};
}

function audioElement(
	idKind: string,
	name: string,
	ref: OmAudioRef | undefined,
	session: OpenMontageSession,
	assetById: Map<string, OmAsset>,
): OcAudioElement | null {
	if (!ref) return null;
	const asset = ref.assetId ? assetById.get(ref.assetId) : undefined;
	const assetPath = ref.relPath ?? asset?.relPath;
	if (!assetPath) return null;
	const startTime = ref.offsetSeconds ?? 0;
	// A music/narration FILE is often longer than the video (e.g. a 128s bed under
	// an 86s timeline). Clamp to the timeline length so it doesn't inflate the
	// project duration; Phase 2 can refine from the probed media duration.
	const fileDuration = asset?.durationSeconds ?? session.totalSeconds ?? 0;
	const duration =
		session.totalSeconds !== undefined
			? Math.max(0, round(Math.min(fileDuration, session.totalSeconds - startTime)))
			: Math.max(0, round(fileDuration));
	return {
		id: `aud-${idKind}`,
		name,
		type: "audio",
		startTime,
		duration,
		trimStart: 0,
		trimEnd: 0,
		assetPath,
		volume: ref.volume ?? 1,
	};
}

function computeDuration(tracks: OcTrack[], fallback?: number): number {
	let end = 0;
	for (const track of tracks) {
		for (const el of track.elements) {
			end = Math.max(end, el.startTime + el.duration);
		}
	}
	return round(end > 0 ? end : (fallback ?? 0));
}

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

const basename = (p: string): string | undefined => p.split("/").pop() || undefined;
