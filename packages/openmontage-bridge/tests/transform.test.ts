import { describe, expect, test } from "bun:test";
import { toOpenCutProject } from "../src/transform";
import type {
	OcAudioElement,
	OcMediaElement,
	OcTextElement,
	OcTrack,
	OpenMontageSession,
} from "../src/types";

function sampleSession(
	overrides: Partial<OpenMontageSession> = {},
): OpenMontageSession {
	return {
		sessionRoot: "/abs/session",
		slug: "session-zero-key",
		fps: 30,
		totalSeconds: 6,
		assets: [
			{
				id: "img-scene1",
				type: "image",
				subtype: "scene",
				relPath: "assets/images/scene1.png",
				path: "/abs/session/assets/images/scene1.png",
			},
			{
				id: "img-scene2",
				type: "image",
				subtype: "scene",
				relPath: "assets/images/scene2.png",
				path: "/abs/session/assets/images/scene2.png",
			},
			{
				id: "narration-full",
				type: "audio",
				subtype: "narration",
				relPath: "assets/audio/narration.mp3",
				path: "/abs/session/assets/audio/narration.mp3",
				durationSeconds: 6,
			},
			{
				id: "music-bg",
				type: "audio",
				subtype: "music",
				relPath: "assets/music/bg.mp3",
				path: "/abs/session/assets/music/bg.mp3",
				durationSeconds: 6,
			},
		],
		cuts: [
			{ id: "c1", inSeconds: 0, outSeconds: 2, text: "Why the sky is blue", assetId: "img-scene1", type: "image" },
			{ id: "c2", inSeconds: 2, outSeconds: 4, text: "Rayleigh scattering", assetId: "img-scene2", type: "image" },
			// code-driven cut: has on-screen text but no media asset
			{ id: "c3", inSeconds: 4, outSeconds: 6, text: "475 nm peak", type: "stat_card" },
		],
		captions: [
			{ word: "Sky", startSeconds: 0, endSeconds: 0.6 },
			{ word: "is", startSeconds: 0.6, endSeconds: 0.9 },
			{ word: "blue", startSeconds: 0.9, endSeconds: 1.5 },
		],
		narration: { assetId: "narration-full", relPath: "assets/audio/narration.mp3", volume: 1 },
		music: { assetId: "music-bg", relPath: "assets/music/bg.mp3", volume: 0.14 },
		subtitlesEnabled: true,
		...overrides,
	};
}

const byName = (tracks: OcTrack[], name: string) =>
	tracks.find((t) => t.name === name);

describe("toOpenCutProject", () => {
	test("produces a single main scene whose id is the current scene", () => {
		const project = toOpenCutProject(sampleSession());
		expect(project.scenes).toHaveLength(1);
		expect(project.scenes[0].isMain).toBe(true);
		expect(project.currentSceneId).toBe(project.scenes[0].id);
		expect(project.settings.fps).toBe(30);
	});

	test("maps media-backed cuts to image clips on the main video track at the right offsets", () => {
		const tracks = toOpenCutProject(sampleSession()).scenes[0].tracks;
		const video = byName(tracks, "Video");
		expect(video?.type).toBe("video");
		expect(video?.isMain).toBe(true);
		// only c1 + c2 are media-backed; c3 is code-driven
		expect(video?.elements).toHaveLength(2);
		const [a, b] = video!.elements as OcMediaElement[];
		expect(a.type).toBe("image");
		expect(a.startTime).toBe(0);
		expect(a.duration).toBe(2);
		expect(a.trimStart).toBe(0);
		expect(a.trimEnd).toBe(0);
		expect(a.assetPath).toBe("assets/images/scene1.png");
		expect(b.startTime).toBe(2);
		expect(b.duration).toBe(2);
		expect(b.assetPath).toBe("assets/images/scene2.png");
	});

	test("narration becomes the first audio track, music the second", () => {
		const tracks = toOpenCutProject(sampleSession()).scenes[0].tracks;
		const audioTracks = tracks.filter((t) => t.type === "audio");
		expect(audioTracks).toHaveLength(2);
		const narration = byName(tracks, "Narration");
		const music = byName(tracks, "Music");
		expect(narration?.elements).toHaveLength(1);
		expect(music?.elements).toHaveLength(1);
		const n = narration!.elements[0] as OcAudioElement;
		expect(n.type).toBe("audio");
		expect(n.assetPath).toBe("assets/audio/narration.mp3");
		expect(n.startTime).toBe(0);
		expect(n.duration).toBe(6);
		const m = music!.elements[0] as OcAudioElement;
		expect(m.assetPath).toBe("assets/music/bg.mp3");
		expect(m.volume).toBe(0.14);
	});

	test("captions become text clips on a subtitles track", () => {
		const tracks = toOpenCutProject(sampleSession()).scenes[0].tracks;
		const subs = byName(tracks, "Subtitles");
		expect(subs?.type).toBe("text");
		expect(subs?.elements).toHaveLength(3);
		const first = subs!.elements[0] as OcTextElement;
		expect(first.type).toBe("text");
		expect(first.content).toBe("Sky");
		expect(first.startTime).toBe(0);
		expect(first.duration).toBeCloseTo(0.6, 6);
	});

	test("on-screen cut text becomes text clips on a scene-text track (incl. code-driven cuts)", () => {
		const tracks = toOpenCutProject(sampleSession()).scenes[0].tracks;
		const sceneText = byName(tracks, "Scene Text");
		expect(sceneText?.type).toBe("text");
		// all three cuts carry text, including the code-driven c3
		expect(sceneText?.elements).toHaveLength(3);
		const last = sceneText!.elements[2] as OcTextElement;
		expect(last.content).toBe("475 nm peak");
		expect(last.startTime).toBe(4);
		expect(last.duration).toBe(2);
	});

	test("project duration is the latest element end time", () => {
		const project = toOpenCutProject(sampleSession());
		expect(project.metadata.duration).toBe(6);
	});

	test("omits the narration/music tracks when those refs are absent", () => {
		const tracks = toOpenCutProject(
			sampleSession({ narration: undefined, music: undefined }),
		).scenes[0].tracks;
		expect(tracks.filter((t) => t.type === "audio")).toHaveLength(0);
	});

	test("omits the subtitles track when subtitles are disabled", () => {
		const tracks = toOpenCutProject(
			sampleSession({ subtitlesEnabled: false }),
		).scenes[0].tracks;
		expect(byName(tracks, "Subtitles")).toBeUndefined();
	});

	test("always emits a main video track even with no media-backed cuts", () => {
		const tracks = toOpenCutProject(
			sampleSession({
				cuts: [{ id: "c1", inSeconds: 0, outSeconds: 2, type: "stat_card" }],
			}),
		).scenes[0].tracks;
		const video = byName(tracks, "Video");
		expect(video?.isMain).toBe(true);
		expect(video?.elements).toHaveLength(0);
	});

	test("clamps an over-long audio file to the timeline length", () => {
		// a 128s music bed under a 6s timeline must not inflate project duration
		const tracks = toOpenCutProject(
			sampleSession({
				assets: [
					{ id: "music-bg", type: "audio", subtype: "music", relPath: "assets/music/bg.mp3", path: "/abs/session/assets/music/bg.mp3", durationSeconds: 128 },
				],
				narration: undefined,
				music: { assetId: "music-bg", relPath: "assets/music/bg.mp3", volume: 0.14 },
			}),
		).scenes[0].tracks;
		const music = byName(tracks, "Music");
		expect((music!.elements[0] as OcAudioElement).duration).toBe(6);
	});

	test("drops empty-content captions and never emits a negative caption duration", () => {
		const tracks = toOpenCutProject(
			sampleSession({
				captions: [
					{ word: "Hi", startSeconds: 0, endSeconds: 0.5 },
					{ word: "", startSeconds: 0.5, endSeconds: 1 }, // empty -> dropped
					{ word: "late", startSeconds: 2, endSeconds: 1.5 }, // end<start -> clamped to 0
				],
			}),
		).scenes[0].tracks;
		const subs = byName(tracks, "Subtitles");
		expect(subs?.elements).toHaveLength(2);
		for (const el of subs!.elements) {
			expect(el.duration).toBeGreaterThanOrEqual(0);
		}
	});

	test("normalizes a non-zero first-cut offset so video and its scene-text stay aligned", () => {
		// OpenCut pins the first main clip to 0; the transform shifts everything to match
		const tracks = toOpenCutProject(
			sampleSession({
				cuts: [
					{ id: "c1", inSeconds: 5, outSeconds: 7, text: "Start", assetId: "img-scene1", type: "image" },
					{ id: "c2", inSeconds: 7, outSeconds: 9, text: "Next", assetId: "img-scene2", type: "image" },
				],
				captions: [],
				narration: undefined,
				music: undefined,
			}),
		).scenes[0].tracks;
		const video = byName(tracks, "Video");
		const sceneText = byName(tracks, "Scene Text");
		expect((video!.elements[0] as OcMediaElement).startTime).toBe(0);
		expect((video!.elements[1] as OcMediaElement).startTime).toBe(2);
		// the scene-text clip for c1 shifts with its video clip (stays aligned at 0)
		expect((sceneText!.elements[0] as OcTextElement).startTime).toBe(0);
		expect((sceneText!.elements[1] as OcTextElement).startTime).toBe(2);
	});

	test("is pure: does not mutate the input session", () => {
		const session = sampleSession();
		const snapshot = JSON.stringify(session);
		toOpenCutProject(session);
		expect(JSON.stringify(session)).toBe(snapshot);
	});
});
