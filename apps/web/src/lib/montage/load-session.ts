import { assembleSession } from "@opencut/openmontage-bridge/pure";
import type { OpenMontageSession } from "@opencut/openmontage-bridge/pure";

export interface LoadedSession {
	session: OpenMontageSession;
	/** session-root-relative path -> the picked File, for materializing assets */
	fileByRelPath: Map<string, File>;
}

/**
 * Browser loader: turn the FileList from an `<input webkitdirectory>` directory
 * pick into a normalized OpenMontageSession plus a relPath->File map. Mirrors the
 * node loader (loader.ts) but reads File objects; shares assembleSession.
 */
export async function loadSessionFromFiles(files: File[]): Promise<LoadedSession> {
	const fileByRelPath = new Map<string, File>();
	let rootName = "";
	for (const file of files) {
		const webkitPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
		if (!rootName) rootName = webkitPath.split("/")[0] ?? "";
		fileByRelPath.set(stripRoot(webkitPath), file);
	}

	const editDecisions = await readJsonFile(fileByRelPath.get("artifacts/edit_decisions.json"));
	if (!editDecisions) {
		throw new Error(
			"Not an OpenMontage session: artifacts/edit_decisions.json was not found in the selected folder.",
		);
	}
	const manifest = await readJsonFile(fileByRelPath.get("artifacts/asset_manifest.json"));
	const timeline = await readJsonFile(fileByRelPath.get("artifacts/_timeline.json"));
	const renderReport = await readJsonFile(fileByRelPath.get("artifacts/render_report.json"));

	const projectId = editDecisions.metadata?.project_id;
	const slug = typeof projectId === "string" ? projectId : rootName || "openmontage-session";

	const known = new Set(fileByRelPath.keys());
	const resolveAssetPath = (given: string) => {
		const relPath = matchAssetRelPath(given, known);
		// browser has no real fs path; the relPath (a key into fileByRelPath) is the reference
		return { path: relPath, relPath };
	};

	const session = assembleSession({
		sessionRoot: rootName,
		slug,
		editDecisions,
		manifest,
		timeline,
		renderReport,
		resolveAssetPath,
	});
	return { session, fileByRelPath };
}

/**
 * Resolve a manifest/audio path to a session-root-relative key present in the
 * picked folder. Handles in-tree relative paths, `./` or `/` prefixes, and
 * absolute out-of-tree paths (matched by basename). Returns the normalized path
 * unchanged when nothing matches, so the importer simply skips that asset.
 */
export function matchAssetRelPath(given: string, known: Set<string> | Iterable<string>): string {
	if (!given) return "";
	const norm = given.replace(/^\.?\//, "");
	const set = known instanceof Set ? known : new Set(known);
	if (set.has(norm)) return norm;
	const base = norm.split("/").pop() ?? norm;
	for (const key of set) {
		if (key === base || key.endsWith(`/${base}`)) return key;
	}
	return norm;
}

const MIME_BY_EXT: Record<string, string> = {
	mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", m4v: "video/mp4",
	mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac",
	png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif",
};

/**
 * Guess a MIME type from a filename extension. `<input webkitdirectory>` can hand
 * back Files with an empty `type` for some containers, which would make the media
 * import drop the asset; backfilling the type from the extension prevents that.
 */
export function guessMimeFromName(name: string): string | undefined {
	const ext = name.split(".").pop()?.toLowerCase();
	return ext ? MIME_BY_EXT[ext] : undefined;
}

/** strip the leading directory segment from a webkitRelativePath */
function stripRoot(p: string): string {
	const i = p.indexOf("/");
	return i >= 0 ? p.slice(i + 1) : p;
}

async function readJsonFile(file?: File): Promise<Record<string, any> | null> {
	if (!file) return null;
	try {
		return JSON.parse(await file.text());
	} catch {
		return null;
	}
}
