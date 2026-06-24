import type { OcElement, OpenCutProject } from "@opencut/openmontage-bridge/pure";
import { DEFAULTS } from "@/lib/timeline/defaults";
import { buildElementFromMedia } from "@/lib/timeline/element-utils";
import type { CreateTimelineElement, TrackType } from "@/lib/timeline";
import type { MediaType } from "@/lib/media/types";

export interface ResolvedMedia {
	mediaId: string;
	mediaType: MediaType;
}

export interface PlannedTrack {
	type: TrackType;
	name: string;
	isMain: boolean;
	elements: CreateTimelineElement[];
}

/**
 * Pure: turn the bridge's OpenCutProject transport (assetPath references) into
 * OpenCut create-elements grouped by track, given the assetPath -> mediaId map
 * produced by the add-media path. Media elements whose asset wasn't resolved are
 * dropped (e.g. an out-of-tree asset that wasn't in the picked folder).
 */
export function planTracks(
	project: OpenCutProject,
	mediaByAssetPath: Map<string, ResolvedMedia>,
): PlannedTrack[] {
	const scene = project.scenes[0];
	return scene.tracks.map((track) => ({
		type: track.type,
		name: track.name,
		isMain: track.isMain ?? false,
		elements: track.elements
			.map((el) => buildCreateElement(el, mediaByAssetPath))
			.filter((el): el is CreateTimelineElement => el !== null),
	}));
}

function buildCreateElement(
	el: OcElement,
	mediaByAssetPath: Map<string, ResolvedMedia>,
): CreateTimelineElement | null {
	if (el.type === "text") {
		const base = DEFAULTS.text.element;
		return {
			...base,
			content: el.content,
			name: el.content.slice(0, 40) || "Text",
			startTime: el.startTime,
			duration: el.duration,
			trimStart: 0,
			trimEnd: 0,
			// deep-copy the shared default objects so elements don't alias each other
			transform: { ...base.transform, position: { ...base.transform.position } },
			background: { ...base.background },
		};
	}

	// video / image / audio: requires a resolved mediaId
	const resolved = mediaByAssetPath.get(el.assetPath);
	if (!resolved) return null;
	const built = buildElementFromMedia({
		mediaId: resolved.mediaId,
		mediaType: resolved.mediaType,
		name: el.name,
		duration: el.duration,
		startTime: el.startTime,
	});
	if (el.type === "audio" && built.type === "audio") {
		// the media factory hard-codes volume to DEFAULTS.element.volume (0 = silent);
		// restore the volume the transform carried from OpenMontage
		return { ...built, volume: el.volume };
	}
	return built;
}
