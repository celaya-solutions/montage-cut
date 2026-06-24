import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { readSession } from "../src/loader";
import { toOpenCutProject } from "../src/transform";
import type { OcMediaElement } from "../src/types";

const FIXTURE = join(import.meta.dir, "fixtures", "session-zero-key");
const CINEMATIC = join(import.meta.dir, "fixtures", "session-cinematic");

describe("readSession", () => {
	test("reads the session metadata, fps and total duration", async () => {
		const session = await readSession(FIXTURE);
		expect(session.slug).toBe("session-zero-key");
		expect(isAbsolute(session.sessionRoot)).toBe(true);
		expect(session.fps).toBe(30);
		expect(session.totalSeconds).toBe(6);
		expect(session.subtitlesEnabled).toBe(true);
	});

	test("reads cuts with seconds offsets and asset ids", async () => {
		const session = await readSession(FIXTURE);
		expect(session.cuts).toHaveLength(3);
		expect(session.cuts[0]).toMatchObject({
			id: "c1",
			inSeconds: 0,
			outSeconds: 2,
			text: "Why the sky is blue",
			assetId: "img-scene1",
		});
		// code-driven cut has no asset
		expect(session.cuts[2].assetId).toBeUndefined();
	});

	test("converts caption milliseconds to seconds", async () => {
		const session = await readSession(FIXTURE);
		expect(session.captions).toHaveLength(3);
		expect(session.captions[0]).toEqual({ word: "Sky", startSeconds: 0, endSeconds: 0.6 });
		expect(session.captions[2]).toEqual({ word: "blue", startSeconds: 0.9, endSeconds: 1.5 });
	});

	test("reads narration and music refs", async () => {
		const session = await readSession(FIXTURE);
		expect(session.narration?.relPath).toBe("assets/audio/narration.mp3");
		expect(session.narration?.volume).toBe(1);
		expect(session.music?.relPath).toBe("assets/music/bg.mp3");
		expect(session.music?.volume).toBe(0.14);
	});

	test("resolves every asset to an absolute path that exists on disk", async () => {
		const session = await readSession(FIXTURE);
		expect(session.assets).toHaveLength(4);
		for (const asset of session.assets) {
			expect(isAbsolute(asset.path)).toBe(true);
			expect(existsSync(asset.path)).toBe(true);
			// relPath round-trips against the session root
			expect(join(session.sessionRoot, asset.relPath)).toBe(asset.path);
		}
		const narration = session.assets.find((a) => a.subtype === "narration");
		expect(narration).toMatchObject({ type: "audio", durationSeconds: 6 });
	});

	test("rejects a directory missing edit_decisions.json", async () => {
		await expect(readSession(join(import.meta.dir, "fixtures"))).rejects.toThrow();
	});
});

describe("readSession + toOpenCutProject (integration)", () => {
	test("the fixture yields the expected multi-track timeline with correct offsets", async () => {
		const session = await readSession(FIXTURE);
		const project = toOpenCutProject(session);
		const tracks = project.scenes[0].tracks;

		// 1 video + 2 audio + 2 text
		expect(tracks.map((t) => t.name)).toEqual([
			"Video",
			"Narration",
			"Music",
			"Subtitles",
			"Scene Text",
		]);

		const video = tracks[0];
		expect(video.elements.map((e) => [e.startTime, e.duration])).toEqual([
			[0, 2],
			[2, 2],
		]);

		// every media assetPath the transform emits resolves to a real file
		for (const track of tracks) {
			for (const el of track.elements) {
				if ("assetPath" in el) {
					const media = el as OcMediaElement;
					expect(existsSync(join(session.sessionRoot, media.assetPath))).toBe(true);
				}
			}
		}

		expect(project.metadata.duration).toBe(6);
		expect(project.settings.fps).toBe(30);
	});
});

describe("readSession with the cinematic/HyperFrames variant", () => {
	test("resolves workspace_path assets, overlay text and scene-keyed cuts", async () => {
		const session = await readSession(CINEMATIC);
		// assets keyed by workspace_path, not `path`
		expect(session.assets.map((a) => a.relPath)).toEqual([
			"hyperframes/assets/a_servers.mp4",
			"hyperframes/assets/b_circuit.mp4",
		]);
		expect(session.assets[0].type).toBe("video");
		// cut id falls back to `scene`; on-screen copy comes from `overlay`
		expect(session.cuts[0]).toMatchObject({
			id: "beat-1-brand",
			assetId: "a_servers",
			text: "CELAYA SOLUTIONS word-rise",
			inSeconds: 0,
			outSeconds: 4,
		});
		// pending music (no src) and absent narration are dropped, subtitles off
		expect(session.music).toBeUndefined();
		expect(session.narration).toBeUndefined();
		expect(session.subtitlesEnabled).toBe(false);
	});

	test("transforms to a video track of distinct clips plus an overlay text track", async () => {
		const project = toOpenCutProject(await readSession(CINEMATIC));
		const tracks = project.scenes[0].tracks;
		const video = tracks.find((t) => t.name === "Video");
		expect(video?.elements).toHaveLength(2);
		// regression: cinematic cuts have no id; element ids must not collide
		expect(new Set(video!.elements.map((e) => e.id)).size).toBe(2);
		expect((video!.elements[0] as OcMediaElement).assetPath).toBe(
			"hyperframes/assets/a_servers.mp4",
		);
		const sceneText = tracks.find((t) => t.name === "Scene Text");
		expect(sceneText?.elements).toHaveLength(2);
		expect(tracks.filter((t) => t.type === "audio")).toHaveLength(0);
	});
});
