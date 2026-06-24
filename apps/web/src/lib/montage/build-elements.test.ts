import { describe, expect, test } from "bun:test";
import { toOpenCutProject } from "@opencut/openmontage-bridge/pure";
import type { OpenMontageSession } from "@opencut/openmontage-bridge/pure";
import type { CreateUploadAudioElement } from "@/lib/timeline";
import { planTracks, type ResolvedMedia } from "./build-elements";

function session(): OpenMontageSession {
	return {
		sessionRoot: "/s",
		slug: "demo",
		fps: 30,
		totalSeconds: 6,
		assets: [
			{ id: "img1", type: "image", subtype: "scene", relPath: "assets/images/s1.png", path: "/s/assets/images/s1.png" },
			{ id: "narr", type: "audio", subtype: "narration", relPath: "assets/audio/narration.mp3", path: "/s/assets/audio/narration.mp3", durationSeconds: 6 },
		],
		cuts: [{ id: "c1", inSeconds: 0, outSeconds: 2, text: "Hello", assetId: "img1", type: "image" }],
		captions: [{ word: "Hello", startSeconds: 0, endSeconds: 1 }],
		narration: { assetId: "narr", relPath: "assets/audio/narration.mp3", volume: 1 },
		music: undefined,
		subtitlesEnabled: true,
	};
}

const media = new Map<string, ResolvedMedia>([
	["assets/images/s1.png", { mediaId: "media-img", mediaType: "image" }],
	["assets/audio/narration.mp3", { mediaId: "media-narr", mediaType: "audio" }],
]);

describe("planTracks", () => {
	test("builds media elements with the resolved mediaId at the transport offsets", () => {
		const planned = planTracks(toOpenCutProject(session()), media);
		const video = planned.find((t) => t.name === "Video");
		expect(video?.isMain).toBe(true);
		expect(video?.elements).toHaveLength(1);
		const el = video!.elements[0];
		expect(el.type).toBe("image");
		expect((el as { mediaId: string }).mediaId).toBe("media-img");
		expect(el.startTime).toBe(0);
		expect(el.duration).toBe(2);
	});

	test("preserves audio volume (regression: media factory defaults volume to 0)", () => {
		const planned = planTracks(toOpenCutProject(session()), media);
		const narration = planned.find((t) => t.name === "Narration");
		const el = narration!.elements[0] as CreateUploadAudioElement;
		expect(el.type).toBe("audio");
		expect(el.sourceType).toBe("upload");
		expect(el.mediaId).toBe("media-narr");
		expect(el.volume).toBe(1); // NOT the DEFAULTS.element.volume of 0
	});

	test("builds text elements from caption/cut content with full default styling", () => {
		const planned = planTracks(toOpenCutProject(session()), media);
		const subs = planned.find((t) => t.name === "Subtitles");
		const el = subs!.elements[0];
		expect(el.type).toBe("text");
		expect((el as { content: string }).content).toBe("Hello");
		// inherits the required text defaults so insertElement accepts it
		expect((el as { fontFamily: string }).fontFamily).toBeTruthy();
		expect((el as { color: string }).color).toBeTruthy();
		expect(el.startTime).toBe(0);
	});

	test("skips media elements whose asset was not resolved", () => {
		const planned = planTracks(toOpenCutProject(session()), new Map());
		const video = planned.find((t) => t.name === "Video");
		expect(video?.elements).toHaveLength(0); // image not resolved -> dropped
		const subs = planned.find((t) => t.name === "Subtitles");
		expect(subs?.elements.length).toBeGreaterThan(0); // text needs no media
	});
});
