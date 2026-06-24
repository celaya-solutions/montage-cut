import { EditorCore } from "@/core";
import { toOpenCutProject } from "@opencut/openmontage-bridge/pure";
import type { OpenMontageSession } from "@opencut/openmontage-bridge/pure";
import { processMediaAssets } from "@/lib/media/processing";
import { planTracks, type ResolvedMedia } from "./build-elements";
import { guessMimeFromName } from "./load-session";

export interface ImportProgress {
	phase: string;
	detail?: string;
}

/**
 * Imports an OpenMontage session into a brand-new OpenCut project via the canonical
 * store path: createNewProject -> addMediaAsset (mints mediaIds) -> addTrack +
 * insertElement -> saveCurrentProject. Returns the new project id; the caller
 * navigates to /editor/<id> to open the timeline. Does NOT modify core — only
 * calls the public manager API.
 */
export async function importMontageSession({
	session,
	fileByRelPath,
	onProgress,
}: {
	session: OpenMontageSession;
	fileByRelPath: Map<string, File>;
	onProgress?: (progress: ImportProgress) => void;
}): Promise<string> {
	const editor = EditorCore.getInstance();
	const project = toOpenCutProject(session);

	onProgress?.({ phase: "Creating project" });
	const projectId = await editor.project.createNewProject({ name: session.slug });

	// suppress debounced autosave so only the final, complete state is persisted
	editor.save.pause();
	try {
		// unique assetPaths referenced by media/audio elements
		const assetPaths = new Set<string>();
		for (const track of project.scenes[0].tracks) {
			for (const el of track.elements) {
				if ("assetPath" in el && el.assetPath) assetPaths.add(el.assetPath);
			}
		}

		// materialize each asset -> File -> MediaAsset (mediaId) via the add-media path
		const mediaByAssetPath = new Map<string, ResolvedMedia>();
		let done = 0;
		for (const assetPath of assetPaths) {
			done++;
			const file = fileByRelPath.get(assetPath);
			if (!file) {
				console.warn(`OpenMontage asset not found in the picked folder, skipping: ${assetPath}`);
				continue;
			}
			onProgress?.({ phase: "Importing media", detail: `${done}/${assetPaths.size}` });
			// <input webkitdirectory> can yield an empty File.type; backfill from the
			// extension so processMediaAssets doesn't silently drop the asset
			const typed = file.type
				? file
				: new File([file], file.name, { type: guessMimeFromName(file.name) ?? "" });
			const [processed] = await processMediaAssets({ files: [typed] });
			if (!processed) {
				console.warn(`OpenMontage asset has an unsupported type, skipping: ${assetPath}`);
				continue;
			}
			const saved = await editor.media.addMediaAsset({ projectId, asset: processed });
			if (!saved) continue;
			mediaByAssetPath.set(assetPath, { mediaId: saved.id, mediaType: saved.type });
		}

		onProgress?.({ phase: "Building timeline" });
		for (const track of planTracks(project, mediaByAssetPath)) {
			if (track.elements.length === 0 && !track.isMain) continue;
			// createNewProject already seeded the single main video track — reuse it
			const trackId = track.isMain
				? mainVideoTrackId(editor)
				: editor.timeline.addTrack({ type: track.type });
			for (const element of track.elements) {
				editor.timeline.insertElement({ element, placement: { mode: "explicit", trackId } });
			}
		}

		onProgress?.({ phase: "Saving" });
		await editor.project.saveCurrentProject();
	} finally {
		editor.save.resume();
	}
	return projectId;
}

function mainVideoTrackId(editor: EditorCore): string {
	const main = editor.timeline.getTracks().find((t) => t.type === "video" && t.isMain);
	return main?.id ?? editor.timeline.addTrack({ type: "video" });
}
