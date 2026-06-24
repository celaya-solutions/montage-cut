/**
 * Bridge contracts. See docs/openmontage-bridge.md for the source-cited derivation.
 *
 * Two shapes:
 *  - OpenMontageSession: normalized, all-seconds view of an on-disk OpenMontage
 *    session (the loader produces this from artifacts/*.json + assets/).
 *  - OpenCutProject: a transport shape that MIRRORS OpenCut's in-memory TProject
 *    (apps/web/src/lib/project/types.ts:42 and apps/web/src/lib/timeline/types.ts),
 *    except media elements carry `assetPath` (relative to the session root) instead
 *    of a `mediaId`. `mediaId`s can only be minted in the browser via the
 *    add-media path (MediaManager.addMediaAsset, apps/web/src/core/managers/media-manager.ts:16),
 *    so the import UI resolves each `assetPath` -> File -> mediaId at import time.
 */

// ---------------------------------------------------------------------------
// Contract 1: OpenMontageSession (loader output / transform input)
// ---------------------------------------------------------------------------

export type OmAssetType = "image" | "video" | "audio";

export interface OmAsset {
	id: string;
	type: OmAssetType;
	/** narration | music | scene | ... (free-form OpenMontage subtype) */
	subtype?: string;
	/** absolute filesystem path (resolved by the loader; portable to the caller) */
	path: string;
	/** path relative to the session root — the portable reference the UI resolves */
	relPath: string;
	durationSeconds?: number;
}

export interface OmCut {
	id: string;
	inSeconds: number;
	outSeconds: number;
	/** OpenMontage cut/scene kind (hero_title, commit_graph, image, stat_card, ...) */
	type?: string;
	/** primary on-screen text/title for the cut, if any */
	text?: string;
	/** asset_manifest id this cut renders, when it is media-backed */
	assetId?: string;
}

export interface OmCaption {
	word: string;
	startSeconds: number;
	endSeconds: number;
}

export interface OmAudioRef {
	assetId?: string;
	relPath?: string;
	volume?: number;
	fadeInSeconds?: number;
	fadeOutSeconds?: number;
	offsetSeconds?: number;
}

export interface OpenMontageSession {
	/** absolute path to the session root (e.g. <repo>/projects/<slug>) */
	sessionRoot: string;
	slug: string;
	/** OpenMontage has no fps field in any artifact; defaults to 30 */
	fps: number;
	totalSeconds?: number;
	cuts: OmCut[];
	captions: OmCaption[];
	narration?: OmAudioRef;
	music?: OmAudioRef;
	assets: OmAsset[];
	subtitlesEnabled: boolean;
}

// ---------------------------------------------------------------------------
// Contract 2: OpenCutProject (transform output)
// ---------------------------------------------------------------------------
//
// Phase 2 resolver requirements (verified against the OpenCut source — these are
// the non-defaultable steps the import UI MUST perform when turning this transport
// shape into a real TProject):
//  1. AUDIO VOLUME: copy OcAudioElement.volume onto the built element. OpenCut's
//     DEFAULTS.element.volume is 0 (silent) and buildElementFromMedia ignores
//     volume, so audio imports muted unless the resolver sets it explicitly.
//  2. DURATION: prefer the duration OpenCut probes when the asset is added via
//     processMediaAssets over the transport's duration (the transport clamps to
//     the timeline length but cannot probe the real media).
//  3. MAIN TRACK: the single main video track is pinned to start at 0 on insert;
//     these offsets already assume the first cut starts at 0 (true for real runs).
//  4. ASSET PATHS: resolve via path.resolve(session.sessionRoot, assetPath) —
//     assetPath may contain "../" for out-of-tree real-session assets.

export type OcTrackType = "video" | "audio" | "text";

/** Mirrors BaseTimelineElement (apps/web/src/lib/timeline/types.ts:100). Seconds. */
export interface OcBaseElement {
	id: string;
	name: string;
	startTime: number;
	duration: number;
	trimStart: number;
	trimEnd: number;
}

/** Mirrors VideoElement/ImageElement (types.ts:111,125): mediaId replaced by assetPath. */
export interface OcMediaElement extends OcBaseElement {
	type: "video" | "image";
	/** session-root-relative path; UI resolves to a File then a mediaId */
	assetPath: string;
}

/** Mirrors UploadAudioElement (types.ts:88): mediaId replaced by assetPath. */
export interface OcAudioElement extends OcBaseElement {
	type: "audio";
	assetPath: string;
	volume: number;
}

/** Mirrors TextElement (types.ts:146); style left to OpenCut defaults at import. */
export interface OcTextElement extends OcBaseElement {
	type: "text";
	content: string;
}

export type OcElement = OcMediaElement | OcAudioElement | OcTextElement;

/** Mirrors TimelineTrack variants (apps/web/src/lib/timeline/types.ts:36-73). */
export interface OcTrack {
	id: string;
	type: OcTrackType;
	name: string;
	/** only meaningful on the single main video track (VideoTrack.isMain) */
	isMain?: boolean;
	elements: OcElement[];
}

/** Mirrors TScene (apps/web/src/lib/timeline/types.ts:19). */
export interface OcScene {
	id: string;
	name: string;
	isMain: boolean;
	tracks: OcTrack[];
}

/** Mirrors TProject (apps/web/src/lib/project/types.ts:42), trimmed to what import sets. */
export interface OpenCutProject {
	metadata: {
		name: string;
		/** seconds; latest element end time */
		duration: number;
	};
	settings: {
		fps: number;
	};
	scenes: OcScene[];
	currentSceneId: string;
}
