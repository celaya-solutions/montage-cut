import { describe, expect, test } from "bun:test";
import { guessMimeFromName, matchAssetRelPath } from "./load-session";

const known = new Set([
	"artifacts/edit_decisions.json",
	"assets/audio/narration.mp3",
	"assets/images/scene1.png",
	"hyperframes/assets/a_servers.mp4",
]);

describe("matchAssetRelPath", () => {
	test("returns an in-tree relative path unchanged", () => {
		expect(matchAssetRelPath("assets/images/scene1.png", known)).toBe("assets/images/scene1.png");
	});

	test("normalizes a ./ or / prefix", () => {
		expect(matchAssetRelPath("./assets/images/scene1.png", known)).toBe("assets/images/scene1.png");
	});

	test("matches an absolute out-of-tree path by basename to a file in the folder", () => {
		expect(matchAssetRelPath("/tmp/omr/audio/narration.mp3", known)).toBe("assets/audio/narration.mp3");
	});

	test("matches the cinematic workspace_path form", () => {
		expect(matchAssetRelPath("hyperframes/assets/a_servers.mp4", known)).toBe("hyperframes/assets/a_servers.mp4");
	});

	test("returns the normalized path when no file matches (import will skip it)", () => {
		expect(matchAssetRelPath("/var/tmp/missing.mp3", known)).toBe("var/tmp/missing.mp3");
	});

	test("empty input yields empty string", () => {
		expect(matchAssetRelPath("", known)).toBe("");
	});
});

describe("guessMimeFromName", () => {
	test("maps common audio/video/image extensions, case-insensitively", () => {
		expect(guessMimeFromName("narration.mp3")).toBe("audio/mpeg");
		expect(guessMimeFromName("a_servers.MP4")).toBe("video/mp4");
		expect(guessMimeFromName("scene1.png")).toBe("image/png");
		expect(guessMimeFromName("clip.mov")).toBe("video/quicktime");
	});

	test("returns undefined for unknown or extensionless names", () => {
		expect(guessMimeFromName("data.json")).toBeUndefined();
		expect(guessMimeFromName("README")).toBeUndefined();
	});
});
