# OpenMontage → OpenCut Bridge — Phase 0 Contracts (Milestone 1: Import)

## Purpose

This document is the Phase 0 contract sheet for Milestone 1 of the OpenMontage → OpenCut bridge: the **import path only** (take a finished OpenMontage session on disk and produce an in-memory OpenCut project that opens in the timeline editor). It pins down three things that all Phase 1 code depends on: (Contract 1) the on-disk shape an OpenMontage session actually produces, (Contract 2) the in-memory OpenCut project/track/clip types and the canonical "create a new project from data" entry point, and a (non-binding) mapping sketch from one to the other. Every type and field claim below carries an inline `path:line` reference drawn from the reader-agent findings; nothing here is invented. Items the findings did not establish are explicitly marked **UNKNOWN — needs follow-up**. This document gates all Phase 1 code and is reviewed by a human next.

---

## Repo layout reality (deviation note for the reviewer)

The original mission text referred to a repo named `opencut/` and to source under `packages/core/src/video` and `packages/core/src/storage`. **None of that matches the on-disk reality.** Corrections:

- The OpenCut fork is the directory **`OpenCut-dev/`** (the mission called it `opencut/`).
- **OpenMontage is a sibling directory** of the fork.
- **There is NO `packages/core`.** The real OpenCut code lives under **`apps/web/src/...`**. (Confirmed by two independent readers: "There is NO `packages/core` and NO `apps/web/src/types/timeline.ts`"; "This fork does NOT use a Zustand project store … The project lives in a singleton class graph.")

Real locations of the load-bearing OpenCut code (all paths relative to the fork root, i.e. under `apps/web/src/`):

| Concern | Real location |
|---|---|
| Editor singleton / managers root | `apps/web/src/core/index.ts` (`EditorCore`) |
| Project manager (create/load/save) | `apps/web/src/core/managers/project-manager.ts` |
| Scenes manager | `apps/web/src/core/managers/scenes-manager.ts` |
| Timeline manager (add track / insert clip) | `apps/web/src/core/managers/timeline-manager.ts` |
| Media manager (add media) | `apps/web/src/core/managers/media-manager.ts` |
| Save manager | `apps/web/src/core/managers/save-manager.ts` |
| Project types | `apps/web/src/lib/project/types.ts` |
| Timeline model (scenes/tracks/elements) | `apps/web/src/lib/timeline/types.ts` |
| Shared style types (`Transform`, `BlendMode`) | `apps/web/src/lib/rendering.ts` |
| Storage service (OPFS + IndexedDB) | `apps/web/src/services/storage/service.ts` |
| Storage on-disk types (`MediaAssetData`, `SerializedProject`) | `apps/web/src/services/storage/types.ts` |
| Media model (`MediaAsset`, `MediaType`) | `apps/web/src/lib/media/types.ts` |
| Editor panels | `apps/web/src/components/editor/panels/<name>/index.tsx` |
| Editor route + layout | `apps/web/src/app/editor/[project_id]/page.tsx` |
| Editor provider (load flow) | `apps/web/src/components/providers/editor-provider.tsx` |
| `useEditor` hook | `apps/web/src/hooks/use-editor.ts` |

There is **no `useProjectStore` and no Zustand project store**. `apps/web/src/stores/editor-store.ts` only holds app-init/canvas-preset UI flags; `apps/web/src/stores/timeline-store.ts` only holds timeline UI prefs. Project/timeline document state is owned by `EditorCore.getInstance()` managers, read through `useEditor()`.

---

---

## Scope conflicts surfaced in Phase 0 (read before Phase 1/2)

Three places where the mission's written plan does not match the code/repos as they actually exist. Per the mission's "if a phase requires touching code outside scope, stop and write a note" rule, these are flagged here rather than coded around. The first two are cheap corrections; the third is a real blocker for Phase 2.

1. **No `packages/core`; everything is under `apps/web/src`.** (Full path table above.) Also: this fork is *not* the upstream "Zustand project store + flat tracks/clips" model the mission describes — it is a scene-based model (`TProject.scenes[].tracks[].elements[]`) owned by a singleton `EditorCore` manager graph. Low risk: path + naming corrections only.

2. **There is no "create project from data" entry point.** `createNewProject` takes only `{ name }` and seeds one empty scene (verified, `project-manager.ts:84-128`). Import must therefore **create → populate via `editor.timeline`/`editor.scenes` → persist → navigate** (call sequence in Contract 2, APIs verified: `timeline-manager.ts:59,70`, `scenes-manager.ts:271,310`, `project-manager.ts:182`). This means import necessarily **uses** the `core/` managers — the mid-refactor area. The hard-do-not is "do not **modify** `packages/core`"; calling the public manager API is *using*, not modifying, and there is no other path in. Reviewer: please confirm this reading is acceptable.

3. **BLOCKER for the Phase 2 "Run OpenMontage" button — OpenMontage has no CLI to spawn.** The mission's `runOpenMontage(prompt, outDir)` assumes it "spawns the OpenMontage CLI as a child process." OpenMontage is agent-first: *"There is no code orchestrator. Your AI coding assistant IS the orchestrator."* (`README.md:329`). `setup.py` declares no `console_scripts`/`entry_points`; no module exposes a prompt→session entrypoint (only `render_demo.py` renders three fixed demo prop JSONs — not a prompt path). **There is nothing to `child_process.spawn` that turns a prompt into a session.** Options for Phase 2 (decision needed — not taken in Phase 0):
   - **(a) Ship import-only for Milestone 1.** Drop the "Run OpenMontage" button + `/api/montage/run` route + `runner.ts` spawn path. The "Import OpenMontage session" button is the milestone's actual seam and is fully buildable today. **Recommended** — matches the milestone framing ("Milestone 1 only: the import path") and avoids building against a non-existent CLI.
   - **(b) Spawn an AI-coding-assistant CLI** (e.g. `claude`/`cursor`) with `cwd=$OPENMONTAGE_DIR` and the prompt as input, and let *that* agent drive the pipeline. Heavy, non-deterministic, needs its own model credentials, and is hard to stream/verify. Out of proportion for Milestone 1.
   - **(c) Add a thin Python prompt→session entrypoint inside OpenMontage.** **Forbidden** — OpenMontage is read-only ("Do NOT modify anything inside ../OpenMontage/").

   Phase 1 (the bridge package: types/loader/transform, and a `runner.ts` whose *signature* can exist but whose body is stubbed/guarded) is unaffected and can proceed. Only the Phase 2 server route + "Run" button are blocked. Recommend confirming option (a) before Phase 2.

## Contract 1 — OpenMontageSession (on-disk shape)

OpenMontage sessions live under `projects/<slug>/`. The reference shape below is derived from the **most complete real output**, the Remotion explainer session **`projects/how-git-rebase-works`**. All OM paths in this section are relative to the OpenMontage repo root unless otherwise noted. (A second, older HyperFrames/cinematic session — `projects/celaya-solutions-research-lab` — has a structurally different layout; it is documented as the alternate variant where it diverges.)

### Directory tree (paths relative to the session root)

From `find . -type f | sort` in `projects/how-git-rebase-works/` (`projects/how-git-rebase-works (find -type f):1-13`):

```
artifacts/_timeline.json
artifacts/asset_manifest.json
artifacts/decision_log.json
artifacts/edit_decisions.json
artifacts/final_review.json
artifacts/proposal_packet.json
artifacts/publish_log.json
artifacts/render_report.json
artifacts/research_brief.json
artifacts/scene_plan.json
artifacts/script.json
assets/audio/_piper_test.mp3
renders/final.mp4
```

Three fixed subdirectories per session: `artifacts/` (the 11 pipeline JSONs), `assets/` (here only `assets/audio/`), `renders/` (the single `final.mp4`). In this session `assets/audio/_piper_test.mp3` (271240 bytes) is a Piper TTS probe and is **not referenced by any artifact**; the real narration/music live OUTSIDE the repo (see "narration audio" / "music" below). `renders/final.mp4` (20458338 bytes) is the deliverable. There is **NO** `assets/music/`, `assets/images/`, `assets/video/`, or `hyperframes/` dir in this session — all visuals are code-driven Remotion components.

### Timing units + fps

- **All scene/cut/overlay/audio timing is in SECONDS** (floating point): `in_seconds`, `out_seconds`, `start_seconds`, `end_seconds`, `seg_start`, `seg_dur`, etc. (`schemas/artifacts/edit_decisions.schema.json:7-25`, `:65-89`; `schemas/artifacts/scene_plan.schema.json:14-24`).
- **The ONLY millisecond unit is word-level captions**: `captions[].startMs` / `endMs` (`projects/how-git-rebase-works/artifacts/edit_decisions.json:113-118`; `remotion-composer/src/components/CaptionOverlay.tsx:11-14`).
- **FPS is hard-coded to 30** in every Remotion composition (`remotion-composer/src/Root.tsx:138-152`; `remotion-composer/src/CinematicRenderer.tsx` `const FPS = 30`). **There is no fps field in any artifact — downstream MUST assume 30.** (The rendered `final.mp4` reports `fps: 30` at `projects/how-git-rebase-works/artifacts/render_report.json:3-15`.) Runtime converts seconds→frames via `Math.round(seconds * 30)` (`remotion-composer/src/Explainer.tsx:821-830`).

### Per-artifact JSON shapes (verbatim excerpts) + load-bearing callouts

The five load-bearing fields are split across files. Callouts are tagged (a) scene timing/offsets, (b) narration audio, (c) music, (d) subtitles/on-screen text, (e) image/video assets.

#### `artifacts/_timeline.json` — holds (a) scene timing & offsets AND (b) per-segment narration refs

Top-level + `segments[0]` (`projects/how-git-rebase-works/artifacts/_timeline.json:1-12`):

```json
{
  "narration_path": "/Volumes/C-Cell SSD/openmontage-render/audio/narration.mp3",
  "total": 85.882,
  "length_scale": 1.03,
  "sentence_silence": 0.12,
  "segments": [
    {
      "id": "s1",
      "path": "/Volumes/C-Cell SSD/openmontage-render/audio/s1.mp3",
      "wav": "/Volumes/C-Cell SSD/openmontage-render/audio/s1.wav",
      "dur": 10.693
    },
```

`windows.s1` (`projects/how-git-rebase-works/artifacts/_timeline.json:44-50`):

```json
  "windows": {
    "s1": {
      "start": 0.0,
      "end": 11.243,
      "seg_start": 0.3,
      "seg_dur": 10.693
    },
```

**(a) Scene timing/offsets:** `windows.<sceneId>.{start,end}` are the authoritative scene placement on the master timeline (seconds); `seg_start`/`seg_dur` place the narration segment within that window (note the 0.3s pre-roll on s1). **(b) Narration:** per-segment `segments[].path`/`.wav` (absolute fs paths, outside the repo) and the merged `narration_path`.

#### `artifacts/edit_decisions.json` — holds (a) cut timing, (c) music refs, (d) subtitles + on-screen text, and the narration src (richest artifact — Remotion props)

`cuts[0..1]` (`projects/how-git-rebase-works/artifacts/edit_decisions.json:30-52`):

```json
  "cuts": [
    {
      "id": "c1",
      "source": "hero_title",
      "type": "hero_title",
      "in_seconds": 0.0,
      "out_seconds": 11.243,
      "text": "Rebase vs Merge",
      "heroSubtitle": "Same code. Different history.",
      "transition_in": "fade",
      "reason": "Hook / thesis"
    },
    {
      "id": "c2",
      "source": "commit_graph",
      "type": "commit_graph",
      "commitGraphMode": "base",
      "in_seconds": 11.243,
      "out_seconds": 22.345,
```

`captions[0]` (`projects/how-git-rebase-works/artifacts/edit_decisions.json:113-118`):

```json
  "captions": [
    {
      "word": "Merge",
      "startMs": 300,
      "endMs": 681
    },
```

`audio` + `subtitles` (`projects/how-git-rebase-works/artifacts/edit_decisions.json:1230-1255`):

```json
  "audio": {
    "narration": {
      "src": "omr/narration.mp3",
      "volume": 1.0
    },
    "music": {
      "src": "omr/bg.mp3",
      "volume": 0.14,
      "fadeInSeconds": 1.5,
      "fadeOutSeconds": 2.5,
      "offsetSeconds": 0,
      "loop": false
    }
  },
  "subtitles": {
    "enabled": true,
    "style": "word-by-word",
    "source": "props.captions"
  },
```

**(a) Cut timing:** `cuts[].{in_seconds,out_seconds}` (seconds). **(d) On-screen card text:** `cuts[].{text,heroSubtitle,title,leftLabel,leftValue,rightLabel,rightValue}` (type-specific fields appear inline per cut `type`). **(d) Subtitles:** `captions[]` = word-by-word `{word,startMs,endMs}`, gated by `subtitles.{enabled,style,source}`. **(b) Narration renderer ref:** `audio.narration.src` = `"omr/narration.mp3"`. **(c) Music renderer ref:** `audio.music.src` = `"omr/bg.mp3"` plus `volume`/`fadeInSeconds`/`fadeOutSeconds`/`offsetSeconds`/`loop`. The `omr/...` paths are short renderer-relative paths (served from Remotion `public/` via `staticFile`), distinct from the absolute `/tmp/omr/...` paths in `asset_manifest.json`.

> **Authoritative-schema cross-reference (edit_decisions == ExplainerProps):** The compose tool passes `edit_decisions` to Remotion almost verbatim as props — `props = json.loads(json.dumps(composition_data))` (`tools/video/video_compose.py:1307-1318`), with input `composition_data = inputs.get("edit_decisions") or inputs.get("composition_data")` (`tools/video/video_compose.py:1295-1296`). So the `edit_decisions` shape IS the Explainer composition's `ExplainerProps` shape. **NOTE — schema vs. real-session divergence:** the JSON Schema `schemas/artifacts/edit_decisions.schema.json` models `audio.narration` as `narration.segments[]` keyed by `asset_id`+`start_seconds` (`:90-118`) and `overlays[]` keyed by `asset_id` (`:65-89`), whereas the **real `how-git-rebase-works/edit_decisions.json` uses the resolved runtime form** `audio.narration.{src,volume}` / `audio.music.{src,...}` shown above. Phase 1 must handle the **resolved/runtime form actually present on disk**, and be aware the schema's `asset_id`-keyed form is the editorial source-of-truth variant. `renderer_family` enum (`schemas/artifacts/edit_decisions.schema.json:192-201`): `explainer-data, explainer-teacher, cinematic-trailer, documentary-montage, product-reveal, screen-demo, presenter, animation-first`; `render_runtime` enum: `remotion, hyperframes, ffmpeg`.

#### `artifacts/asset_manifest.json` — holds (b) narration file refs AND (c) music file refs (canonical id→path table)

`assets[0..1]` narration (`projects/how-git-rebase-works/artifacts/asset_manifest.json:1-22`):

```json
{
  "version": "1.0",
  "assets": [
    {
      "id": "narration-full",
      "type": "audio",
      "subtype": "narration",
      "path": "/tmp/omr/audio/narration.mp3",
      "source_tool": "piper_tts",
      "duration_seconds": 85.882,
      "cost_usd": 0.0,
      "scene_id": "all"
    },
```

`assets` music + metadata (`projects/how-git-rebase-works/artifacts/asset_manifest.json:74-94`):

```json
    {
      "id": "music-bg",
      "type": "audio",
      "subtype": "music",
      "path": "/tmp/omr/music/bg.mp3",
      "source_tool": "pixabay_music",
      "duration_seconds": 128,
      "cost_usd": 0.0,
      "scene_id": "all"
    }
  ],
  "total_cost_usd": 0.0,
  "metadata": {
    "generation_summary": {
      "narration_sections": 6,
      "images_generated": 0,
      "diagrams_generated": 0,
      "music_tracks": 1,
      "music_status": "ok_pixabay_free"
    }
  }
}
```

**(b) Narration:** `assets[]` where `subtype=="narration"` → `.path` (absolute `/tmp/omr/audio/*.mp3`). **(c) Music:** `assets[]` where `subtype=="music"` → `.path` (`/tmp/omr/music/bg.mp3`). **(e) Image/video assets:** `metadata.generation_summary.images_generated == 0` and `diagrams_generated == 0` — **ZERO image/video assets in this session** (visuals are all code-driven Remotion components). The JSON-Schema `assets[]` form requires `["id","type","path","source_tool","scene_id"]` with `type` enum `image, video, audio, narration, music, sfx, diagram, animation, code_snippet, subtitle, font, lut` and `path` described as "Relative path within the pipeline project directory" (`schemas/artifacts/asset_manifest.schema.json:10-24`) — but the real session stores absolute `/tmp/omr/...` paths, and uses `subtype` (narration|music) rather than the schema's flat `type`. Phase 1 must read the on-disk form.

#### `artifacts/scene_plan.json`

`scenes[0]` (`projects/how-git-rebase-works/artifacts/scene_plan.json:4-22`) and `required_assets` (`:39-41`): scene objects carry `id`, `type` (text_card|diagram|animation), `description`, `start_seconds`, `end_seconds`, `script_section_id`, plus `framing/movement/transition_in/transition_out/overlay_notes/narrative_role/...` and `required_assets: [{type,description,source}]`. In this session `required_assets[].source == "generate"` with descriptions like "code-driven Remotion scene, no external asset". The schema enum for `scenes[].type` is `talking_head, broll, animation, character_scene, diagram, text_card, transition, generated, screen_recording` (`schemas/artifacts/scene_plan.schema.json:14-24`). These `start_seconds`/`end_seconds` are the **PLAN**; `_timeline.windows` + `edit_decisions.cuts` are the rendered truth.

#### `artifacts/script.json`

`sections[0]` (`projects/how-git-rebase-works/artifacts/script.json:5-22`): 6 sections, each `{id (s1..s6), label, text, start_seconds, end_seconds, speaker_directions, enhancement_cues:[{type,description,timestamp_seconds}], pronunciation_guides, source_ref}`.

#### `artifacts/render_report.json`

`outputs[0]` (`projects/how-git-rebase-works/artifacts/render_report.json:3-15`):

```json
  "outputs": [
    {
      "path": "projects/how-git-rebase-works/renders/final.mp4",
      "format": "mp4",
      "codec": "h264",
      "audio_codec": "aac",
      "resolution": "1920x1080",
      "fps": 30,
      "duration_seconds": 86.954667,
      "file_size_bytes": 20458338,
      "platform_target": "youtube"
    }
  ],
```

#### `artifacts/decision_log.json`, `research_brief.json`, `proposal_packet.json`, `final_review.json`, `publish_log.json`

These five are supporting metadata, not load-bearing for the import contract:
- `decision_log.json` — `decisions[]` of `{decision_id, stage, category, subject, options_considered, selected, reason, user_visible, user_approved, confidence}` (`projects/how-git-rebase-works/artifacts/decision_log.json:4-30`).
- `research_brief.json` — `{version, topic, research_date, landscape{...}, ...}` (`projects/how-git-rebase-works/artifacts/research_brief.json:1-6`).
- `proposal_packet.json` — `selected_concept` + `production_plan{pipeline:"animated-explainer", render_runtime:"remotion", delivery_promise{...}}` (`projects/how-git-rebase-works/artifacts/proposal_packet.json:83-100`).
- `final_review.json` — `{version, output_path, status:"pass", checks{technical_probe{...fps:30, resolution:"1920x1080"...}}}` (`projects/how-git-rebase-works/artifacts/final_review.json:1-16`).
- `publish_log.json` — `entries[]` of `{platform:"local_export", status:"exported", export_path, visibility, timestamp, metadata_used{...}}` (`projects/how-git-rebase-works/artifacts/publish_log.json:3-12`).

### Where each load-bearing field lives (summary)

| # | What | File · field |
|---|------|------|
| a | scene/clip timing & offsets | `_timeline.json` · `windows.<sceneId>.{start,end,seg_start,seg_dur}` AND `edit_decisions.json` · `cuts[].{in_seconds,out_seconds}` (seconds) |
| b | narration audio file refs | `asset_manifest.json` · `assets[]` where `subtype=="narration"` → `.path`; per-segment `_timeline.json` · `segments[].path`/`.wav` + `narration_path`; renderer ref `edit_decisions.json` · `audio.narration.src` |
| c | music file refs | `asset_manifest.json` · `assets[]` where `subtype=="music"` → `.path`; renderer ref `edit_decisions.json` · `audio.music.{src,volume,fadeInSeconds,fadeOutSeconds,offsetSeconds,loop}` |
| d | subtitles / on-screen text | subtitles: `edit_decisions.json` · `captions[]` (`{word,startMs,endMs}`) gated by `subtitles.{enabled,style,source}`. On-screen card text: `edit_decisions.json` · `cuts[].{text,heroSubtitle,title,leftLabel,leftValue,rightLabel,rightValue}` |
| e | image/video asset refs | **NONE in this Remotion session** (`asset_manifest.metadata.generation_summary.images_generated==0`, `diagrams_generated==0`); visuals are code-driven Remotion components. Real video asset refs only exist in the HyperFrames variant (see below) |

### Alternate variant — HyperFrames/cinematic session (`projects/celaya-solutions-research-lab`)

This older session diverges structurally and is the place where **(e) image/video asset refs actually exist**. Key differences (for Phase 1 awareness; the reference contract is the Remotion session above):

- Only **4** artifacts (`asset_manifest, decision_log, edit_decisions, render_report`) — NO `_timeline.json`, `research_brief`, `proposal_packet`, `script`, `scene_plan`, `final_review`, `publish_log` (`projects/celaya-solutions-research-lab (find -type f):1-17`).
- Different field convention: `schema:"<name>"` + `project:"<slug>"` instead of `version`/`metadata.project_id` (`projects/celaya-solutions-research-lab/artifacts/edit_decisions.json:1-13`).
- `render_runtime:"hyperframes"`, `renderer_family:"cinematic-trailer"`, with a `hyperframes/index.html` composition.
- **Real video assets with a dual id+path scheme:** `asset_manifest.assets[]` carries `{id, type:"video", staged_path, workspace_path}` (`projects/celaya-solutions-research-lab/artifacts/asset_manifest.json:6-19`); `edit_decisions.cuts[].asset` references those ids (`projects/celaya-solutions-research-lab/artifacts/edit_decisions.json:1-13`); and `hyperframes/index.html` references the workspace copy by relative path with timing in HTML data-attrs: `<video ... data-start="0" data-duration="4" data-track-index="0" src="assets/a_servers.mp4" ...>` (`projects/celaya-solutions-research-lab/hyperframes/index.html:107-110`).
- Subtitles disabled (`subtitles:{enabled:false}`, `projects/celaya-solutions-research-lab/artifacts/edit_decisions.json:16-18`); audio silent/pending (`audio.narration:null`, `music.status:"pending_user_drop"`, `projects/celaya-solutions-research-lab/artifacts/asset_manifest.json:61-69`).

---

## Contract 2 — OpenCutProject (in-memory shape OpenCut ingests)

All OpenCut paths are relative to `apps/web/src/` unless the citation gives a fuller path. **All element timing fields (`startTime`, `duration`, `trimStart`, `trimEnd`, `sourceDuration`) are in SECONDS** (renderer uses a seconds tolerance `TIME_EPSILON_SECONDS = 1/1000` at `apps/web/src/constants/animation-constants.ts:1`, applied directly against `localTime`/`duration` in `apps/web/src/services/renderer/nodes/visual-node.ts:39-63`). `fps` lives ONLY on project settings and media metadata — never on elements.

### The Project type (verbatim)

`apps/web/src/lib/project/types.ts:42-49`:

```ts
export interface TProject {
  metadata: TProjectMetadata;
  scenes: TScene[];
  currentSceneId: string;
  settings: TProjectSettings;
  version: number;
  timelineViewState?: TTimelineViewState;
}
```

`apps/web/src/lib/project/types.ts:18-34`:

```ts
export interface TProjectMetadata { id: string; name: string; thumbnail?: string; duration: number; createdAt: Date; updatedAt: Date; }
export interface TProjectSettings { fps: number; canvasSize: TCanvasSize; canvasSizeMode?: "preset" | "custom"; lastCustomCanvasSize?: TCanvasSize | null; originalCanvasSize?: TCanvasSize | null; background: TBackground; }
```

Note `fps`/`canvasSize` live under `settings`, NOT on `metadata`. Container hierarchy: `TProject.scenes` → `TScene.tracks` → `track.elements`.

`TScene` (`apps/web/src/lib/timeline/types.ts:19-27`):

```ts
export interface TScene {
	id: string;
	name: string;
	isMain: boolean;
	tracks: TimelineTrack[];
	bookmarks: Bookmark[];
	createdAt: Date;
	updatedAt: Date;
}
```

### Track type + track-kind enum (verbatim)

`apps/web/src/lib/timeline/types.ts:29-34`:

```ts
export type TrackType = "video" | "text" | "audio" | "graphic" | "effect";

interface BaseTrack {
	id: string;
	name: string;
}
```

There is **no separate `"main"` enum value** — "main" is a boolean flag (`isMain`) on a `video` track. Track variants + union (`apps/web/src/lib/timeline/types.ts:36-73`):

```ts
export interface VideoTrack extends BaseTrack {
	type: "video";
	elements: (VideoElement | ImageElement)[];
	isMain: boolean;
	muted: boolean;
	hidden: boolean;
}

export interface TextTrack extends BaseTrack {
	type: "text";
	elements: TextElement[];
	hidden: boolean;
}

export interface AudioTrack extends BaseTrack {
	type: "audio";
	elements: AudioElement[];
	muted: boolean;
}

export type TimelineTrack =
	| VideoTrack
	| TextTrack
	| AudioTrack
	| GraphicTrack
	| EffectTrack;
```

(`GraphicTrack` and `EffectTrack` also exist in the union but are not needed for a basic video/audio/text import.)

**Track rules (Phase 1 must respect):**
- Element→track binding is 1:1 via `ELEMENT_TRACK_MAP` (`apps/web/src/constants/timeline-constants.ts:49-57`): `audio→"audio"`, `text→"text"`, `sticker→"graphic"`, `graphic→"graphic"`, `effect→"effect"`, `video→"video"`, `image→"video"`. (So images and videos share `video` tracks; text only on text tracks.)
- The main track is exactly a `VideoTrack` with `isMain:true` (`apps/web/src/lib/timeline/track-utils.ts:173-206`, `isMainTrack`/`ensureMainTrack`); normally exactly one, pinned at the front, and must always start at time 0 (`apps/web/src/lib/timeline/track-utils.ts:290-296`).
- Insert ordering: `audio` tracks go to the bottom, `effect` tracks to the top (`apps/web/src/lib/timeline/track-utils.ts:134-155`). Multiple text/video/audio tracks are allowed; only the main video track is singular.

### Video / audio / text / image clip (element) types (verbatim)

All elements extend `BaseTimelineElement` (`apps/web/src/lib/timeline/types.ts:100-109`):

```ts
interface BaseTimelineElement {
	id: string;
	name: string;
	duration: number;
	startTime: number;
	trimStart: number;
	trimEnd: number;
	sourceDuration?: number;
	animations?: ElementAnimations;
}
```

Video clip (`apps/web/src/lib/timeline/types.ts:111-123`):

```ts
export interface VideoElement extends BaseTimelineElement {
	type: "video";
	mediaId: string;
	volume?: number;
	muted?: boolean;
	hidden?: boolean;
	retime?: RetimeConfig;
	transform: Transform;
	opacity: number;
	blendMode?: BlendMode;
	effects?: Effect[];
	masks?: Mask[];
}
```

Image clip (`apps/web/src/lib/timeline/types.ts:125-134`):

```ts
export interface ImageElement extends BaseTimelineElement {
	type: "image";
	mediaId: string;
	hidden?: boolean;
	transform: Transform;
	opacity: number;
	blendMode?: BlendMode;
	effects?: Effect[];
	masks?: Mask[];
}
```

Audio clip — discriminated union on `sourceType` (`apps/web/src/lib/timeline/types.ts:80-98`):

```ts
interface BaseAudioElement extends BaseTimelineElement {
	type: "audio";
	volume: number;
	muted?: boolean;
	buffer?: AudioBuffer;
	retime?: RetimeConfig;
}

export interface UploadAudioElement extends BaseAudioElement {
	sourceType: "upload";
	mediaId: string;
}

export interface LibraryAudioElement extends BaseAudioElement {
	sourceType: "library";
	sourceUrl: string;
}

export type AudioElement = UploadAudioElement | LibraryAudioElement;
```

Text clip (`apps/web/src/lib/timeline/types.ts:146-164`):

```ts
export interface TextElement extends BaseTimelineElement {
	type: "text";
	content: string;
	fontSize: number;
	fontFamily: string;
	color: string;
	background: TextBackground;
	textAlign: "left" | "center" | "right";
	fontWeight: "normal" | "bold";
	fontStyle: "normal" | "italic";
	textDecoration: "none" | "underline" | "line-through";
	letterSpacing?: number;
	lineHeight?: number;
	hidden?: boolean;
	transform: Transform;
	opacity: number;
	blendMode?: BlendMode;
	effects?: Effect[];
}
```

`TextBackground` (`apps/web/src/lib/timeline/types.ts:136-144`):

```ts
export interface TextBackground {
	enabled: boolean;
	color: string;
	cornerRadius?: number;
	paddingX?: number;
	paddingY?: number;
	offsetX?: number;
	offsetY?: number;
}
```

Element union + `ElementType` (`apps/web/src/lib/timeline/types.ts:202-211`):

```ts
export type TimelineElement =
	| AudioElement
	| VideoElement
	| ImageElement
	| TextElement
	| StickerElement
	| GraphicElement
	| EffectElement;

export type ElementType = TimelineElement["type"];
```

Shared style types (`apps/web/src/lib/rendering.ts:1-28`):

```ts
export interface Transform {
	scaleX: number;
	scaleY: number;
	position: {
		x: number;
		y: number;
	};
	rotate: number;
}

export type BlendMode =
	| "normal"
	| "darken"
	| "multiply"
```

(full `BlendMode` union continues with `color-burn, lighten, screen, plus-lighter, color-dodge, overlay, soft-light, hard-light, difference, exclusion, hue, saturation, color, luminosity`).

**Units note:** `startTime` = timeline placement (seconds); `duration` = on-timeline visible length (seconds); `trimStart` = seconds skipped at the head of the source; `trimEnd` = seconds cut from the tail. Effective/visible duration formula: `sourceDuration - element.trimStart - element.trimEnd` (`apps/web/src/lib/commands/timeline/element/retime/update-element-retime.ts:86`).

### CANONICAL ENTRY POINT — "create new project from data"

**Symbol:** `ProjectManager.createNewProject`
**Path:** `apps/web/src/core/managers/project-manager.ts:84-128`
**Signature:** `async createNewProject({ name }: { name: string }): Promise<string>`
**Accessed as:** `editor.project.createNewProject(...)` where `editor = useEditor()` in a React panel, or `EditorCore.getInstance()` outside React (`apps/web/src/hooks/use-editor.ts:13-18`; `apps/web/src/core/index.ts:14-49`).

Verbatim body (`apps/web/src/core/managers/project-manager.ts:84-128`):

```ts
async createNewProject({ name }: { name: string }): Promise<string> {
  const mainScene = buildDefaultScene({ name: "Main scene", isMain: true });
  const newProject: TProject = {
    metadata: {
      id: generateUUID(),
      name,
      duration: getProjectDurationFromScenes({ scenes: [mainScene] }),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    scenes: [mainScene],
    currentSceneId: mainScene.id,
    settings: { fps: DEFAULT_FPS, canvasSize: DEFAULT_CANVAS_SIZE, canvasSizeMode: "preset", lastCustomCanvasSize: null, originalCanvasSize: null, background: { type: "color", color: DEFAULT_COLOR } },
    version: CURRENT_PROJECT_VERSION,
  };
  this.active = newProject;
  this.notify();
  this.editor.media.clearAllAssets();
  this.editor.scenes.initializeScenes({ scenes: newProject.scenes, currentSceneId: newProject.currentSceneId });
  try {
    await storageService.saveProject({ project: newProject });
    this.updateMetadata(newProject);
    return newProject.metadata.id;
  } catch (error) { toast.error("Failed to save new project"); throw error; }
}
```

This is the single path every existing "new project" UI uses: `apps/web/src/app/projects/page.tsx:505-526` (`NewProjectButton`) and `apps/web/src/components/providers/editor-provider.tsx:29-55` (`EditorProvider` fallback) both call `editor.project.createNewProject({ name })` then route-push to `/editor/${projectId}`.

**Important limitation:** `createNewProject` accepts ONLY `{ name }` and always seeds **one empty default scene** (`buildDefaultScene` → `ensureMainTrack({ tracks: [] })`, `apps/web/src/lib/scenes.ts:19-36`). **There is NO built-in overload taking pre-built tracks/clips.** An import panel must therefore create → populate → persist → navigate.

#### Call sequence (create project → add tracks/clips → persist → switch to timeline view)

**(a) Create + make active.** After this returns, the project is already `this.active`, scenes are initialized via `scenes.initializeScenes`, and it has been persisted once; the active scene (`editor.scenes.getActiveScene()`) is the editable timeline:
```ts
const projectId = await editor.project.createNewProject({ name: importName });
```

**(b) Add tracks + clips.** Feed transform output through `TimelineManager` (`apps/web/src/core/managers/timeline-manager.ts:59-73`). Per clip:
```ts
const trackId = editor.timeline.addTrack({ type: "video" }); // returns new track id
editor.timeline.insertElement({
  element,                                   // a CreateTimelineElement (no id)
  placement: { mode: "explicit", trackId },  // or { mode: "auto", trackType: "video" }
});
```
`addTrack({ type, index? }): string` and `insertElement({ element, placement }): void` run through the command stack (undoable). `placement` is `{ mode:"explicit"; trackId } | { mode:"auto"; trackType?; insertIndex? }` (`apps/web/src/lib/commands/timeline/element/insert-element.ts:26-33`). The write-back chain is `insertElement` → `InsertElementCommand` (assigns UUID + trim/duration defaults) → `timeline.updateTracks` → `scenes.updateSceneTracks({ tracks })` (`apps/web/src/core/managers/scenes-manager.ts:310-337`), which rewrites the active scene and calls `project.setActiveProject`. **Bulk alternative:** build `TScene[]` in memory and call `editor.scenes.setScenes({ scenes, activeSceneId })` (`apps/web/src/core/managers/scenes-manager.ts:271-297`).

**(c) Persist.** Either explicit `await editor.project.saveCurrentProject()` (snapshots `scenes.getScenes()` into the active project and calls `storageService.saveProject`, `apps/web/src/core/managers/project-manager.ts:182-203`) or autosave via `editor.save.markDirty({ force: true })` (SaveManager flush ultimately calls `saveCurrentProject`, `apps/web/src/core/managers/save-manager.ts:54-93`).

**(d) Switch to the timeline view.** Navigate to the editor route:
```ts
router.push(`/editor/${projectId}`);
```
The `/editor/[project_id]` route's `EditorProvider` then calls `editor.project.loadProject({ id })` and renders the timeline (`apps/web/src/components/providers/editor-provider.tsx:29-40`, `apps/web/src/core/managers/project-manager.ts:130-151`). Being on `/editor/[project_id]` with a loaded active project IS the timeline view — there is no separate "show timeline" flag.

### MediaItem type + the add-media path (asset path → mediaId)

**Naming note:** this fork does NOT use the name `MediaItem`. The in-memory model is **`MediaAsset`** and the persisted metadata is **`MediaAssetData`**.

`MediaType` / `MediaAsset` (`apps/web/src/lib/media/types.ts:3-9`):

```ts
export type MediaType = "image" | "video" | "audio";

export interface MediaAsset
	extends Omit<MediaAssetData, "size" | "lastModified"> {
	file: File;
	url?: string;
}
```

Persisted metadata `MediaAssetData` (`apps/web/src/services/storage/types.ts:17-30`):

```ts
export interface MediaAssetData {
	id: string;
	name: string;
	type: MediaType;
	size: number;
	lastModified: number;
	width?: number;
	height?: number;
	duration?: number;
	fps?: number;
	hasAudio?: boolean;
	ephemeral?: boolean;
	thumbnailUrl?: string;
}
```

**Add-media path (how an OpenMontage asset path becomes a `mediaId`):**

1. **File → ProcessedMediaAsset.** `processMediaAssets({ files })` (`apps/web/src/lib/media/processing.ts:172-256`) takes a `FileList | File[]`, detects type, probes dims/duration/fps/thumbnail, and returns `ProcessedMediaAsset[]` (= `Omit<MediaAsset, "id">`) — **no id yet**.
2. **ProcessedMediaAsset → stored MediaAsset (id minted here).** `MediaManager.addMediaAsset({ projectId, asset })` (`apps/web/src/core/managers/media-manager.ts:16-50`) does `const newAsset = { ...asset, id: generateUUID() }`, persists via `storageService.saveMediaAsset`, and **returns the saved `MediaAsset` (with its new `id`)**, or `null` on failure. (Undoable variant: `AddMediaAssetCommand`, `apps/web/src/lib/commands/media/add-media-asset.ts:11-50`, mints the id in its constructor.)
3. **Persistence split:** the raw `File` goes to OPFS (dir `media-files-<projectId>`, file name = asset id) and the `MediaAssetData` goes to per-project IndexedDB (`video-editor-media-<projectId>`, store `media-metadata`) (`apps/web/src/services/storage/service.ts:88-98`, `:254-295`; `apps/web/src/services/storage/opfs-adapter.ts:3-37`).
4. **The returned `id` is exactly the `mediaId`** set on `VideoElement.mediaId` / `ImageElement.mediaId` / `UploadAudioElement.mediaId` (`apps/web/src/lib/timeline/types.ts:111-134`, `:88-91`; guard `hasMediaId` narrows to those three at `apps/web/src/lib/timeline/element-utils.ts:71-87`). `buildElementFromMedia({ mediaId, mediaType, ... })` (`apps/web/src/lib/timeline/element-utils.ts:335-363`) copies the passed `mediaId` onto the built element. `generateUUID()` is at `apps/web/src/utils/id.ts:1-7`.

**Critical import constraint:** there is **no path/url ingestion** — `processMediaAssets`/`addMediaAsset` accept a browser `File` only (the `url` field is an object URL the app generates and overwrites on load). To hand an OpenMontage asset path to OpenCut, Phase 1 must **materialize the asset as a `File`/`Blob`**, run it through `processMediaAssets` (or build an `Omit<MediaAsset,"id">` directly), call `addMediaAsset`, and use the returned `MediaAsset.id` as the `mediaId`.

---

## Mapping sketch (Phase 1 — NOT an implementation)

A first-cut mapping from OpenMontage session pieces to OpenCut constructs. This is a sketch to anchor Phase 1 design; exact field math and edge cases are out of scope for Phase 0.

| OpenMontage piece (source) | OpenCut construct (target) | Notes |
|---|---|---|
| A scene/cut (`edit_decisions.cuts[]` with `in_seconds`/`out_seconds`; `_timeline.windows.<id>`) | A **video clip** (`VideoElement`) on the main `VideoTrack`, `startTime = in_seconds`, `duration = out_seconds - in_seconds` | Remotion explainer cuts are code-driven (no media file); see Open Questions for how a code-driven "scene" becomes a `VideoElement` (which requires a `mediaId`). |
| Narration audio (`asset_manifest.assets[]` subtype=="narration" `.path`; `edit_decisions.audio.narration.src`) | One **audio track** (`AudioTrack`) with an `UploadAudioElement` (or `LibraryAudioElement`) | Materialize the file → MediaAsset → `mediaId`. |
| Music (`asset_manifest.assets[]` subtype=="music" `.path`; `edit_decisions.audio.music.src` + volume/fades) | A **second audio track** with one audio element | Carries `volume`/fade intent from `edit_decisions.audio.music`. |
| Subtitles + on-screen text (`edit_decisions.captions[]` word-by-word; `cuts[].{text,title,leftLabel,...}`) | **Text clips** (`TextElement`) on a **text track** | Captions are ms (`startMs/endMs`) → convert to seconds (÷1000). |
| Asset refs (`asset_manifest.assets[].path` / cinematic `workspace_path`; cinematic `cuts[].asset` id) | **MediaAssets** created via the add-media path (`processMediaAssets` → `addMediaAsset` → `mediaId`) | Requires materializing a `File` first; see Contract 2. |

---

## Open questions / risks for Phase 1

- **Timing units mismatch (ms vs seconds).** OM captions are in **milliseconds** (`startMs`/`endMs`, `edit_decisions.json:113-118`); OpenCut elements are in **seconds** (`apps/web/src/lib/timeline/types.ts:100-109`). The transform must divide caption ms by 1000. Everything else in both systems is seconds, but confirm no off-by-fps drift (OM fps is fixed 30 with no fps field; OpenCut fps is on `settings`, default `DEFAULT_FPS`).
- **Code-driven scenes have no media file.** In the reference Remotion session, `images_generated == 0` and every cut's visual is a Remotion component (`cuts[].source`/`type` like `hero_title`, `commit_graph`). There is no image/video file to import for those cuts, yet `VideoElement`/`ImageElement` REQUIRE a `mediaId`. **UNKNOWN — needs follow-up:** how a code-driven OM cut maps to an OpenCut clip (options: render the cut to an image/video first, represent it as a `TextElement`, or only import sessions that carry real media — e.g. the HyperFrames variant). This is the central import-fidelity risk.
- **Asset resolution: OPFS vs file picker (no path ingestion).** OpenCut's add-media path accepts a browser `File` only — there is no path/url ingestion (`apps/web/src/lib/media/processing.ts:172-256`, `apps/web/src/core/managers/media-manager.ts:16-50`). OM assets are referenced by absolute fs paths (`/tmp/omr/...`, `/Volumes/C-Cell SSD/openmontage-render/...`) that are **outside the session tree** and may not even survive (the only in-tree media in the reference session is a Piper probe + `renders/final.mp4`). Phase 1 must decide how to materialize these as `File`s (server read, file picker, drag-drop) — a browser app cannot read an arbitrary absolute path.
- **Multiple session formats (HyperFrames vs `_timeline.json`).** Two real session shapes exist: the Remotion explainer (11 artifacts, `_timeline.json` + rich `edit_decisions.json`, `version`/`metadata.project_id` convention, path-only audio, no in-tree media) vs the HyperFrames cinematic (4 artifacts, NO `_timeline.json`, `schema`/`project` convention, id-keyed manifest, timing also embedded in `hyperframes/index.html` data-attrs, real in-tree video). Phase 1 must detect which format it is reading and likely support only one first.
- **Schema vs on-disk divergence in `edit_decisions`/`asset_manifest`.** The JSON Schemas model `audio.narration` as `segments[]` keyed by `asset_id` and `overlays[]` by `asset_id` (`schemas/artifacts/edit_decisions.schema.json:65-118`), and `asset_manifest.path` as "relative within the project dir" with a flat `type` enum (`schemas/artifacts/asset_manifest.schema.json:10-24`) — but the **real session on disk** uses the resolved runtime form (`audio.narration.{src}`, `audio.music.{src}`, absolute `/tmp/omr` paths, `subtype` field). Phase 1 must parse the on-disk form, not the schema's editorial form.
- **Dual asset-referencing scheme (id lookup vs path).** Cinematic pipeline uses id lookup (`cuts[].asset` → `asset_manifest.assets[].id`) plus a relative HTML path; the explainer pipeline references audio by **path only, no ids**. The transform's asset resolver must handle both.
- **Scene/section count mismatch in the reference session.** `scene_plan` has 7 scenes, `edit_decisions` has 7 cuts, but there are only 6 narration sections (s1..s6). Treat `edit_decisions.cuts` + `_timeline.windows` as the rendered truth (not `scene_plan`/`script` plan timings); confirm the cut→narration alignment Phase 1 needs.
- **No fps field anywhere in OM artifacts.** Downstream MUST assume fps=30 (`remotion-composer/src/Root.tsx:138-152`). Verify OpenCut's project `settings.fps` is set consistently (Phase 1 should likely set it to 30 to match the source).
- **MediaAsset has no `sourceUrl`/path field to round-trip.** OpenCut never persists a source path; `url` is a regenerated object URL. So the link back to the original OM asset path is lost once imported — acceptable for Milestone 1 but worth noting.

---

## How to run OpenMontage (for the Phase 1 fixture)

**There is NO single "generate a session from a prompt" OpenMontage CLI binary.** OpenMontage is agent-first: "There is no code orchestrator. Your AI coding assistant IS the orchestrator." (`README.md:329`; `AGENT_GUIDE.md:70-80`). `setup.py` declares no `console_scripts`/`entry_points` (`setup.py:3-17`); there is no `__main__`, no `run_pipeline()`/`generate()`. To produce a session you run an AI coding-assistant CLI with cwd set to the OpenMontage repo and the prompt delivered as the user message, and let the agent run the pipeline.

### Exact setup + invocation

One-time setup (`README.md:119-129`, `Makefile:7-29`):
```
git clone https://github.com/calesthio/OpenMontage.git
cd OpenMontage
make setup
```
`make setup` runs: `pip install -r requirements.txt`; `(cd remotion-composer && npm install)`; `pip install piper-tts` (best-effort — falls back to cloud TTS if it fails); warm the `hyperframes` npx cache (`npx --yes hyperframes --version`); and copy `.env.example`→`.env` if absent. Runtime prerequisites: Python 3.10+, FFmpeg, Node.js 18+ (`README.md:112-114`). The repo-root `en_US-lessac-medium.onnx` (+ `.json`) is the Piper local TTS voice model powering the zero-key narration path (`tools/audio/piper_tts.py:25-44`, `runtime=LOCAL`, `estimate_cost → 0.0` at `:107-108`) — ensure `piper-tts`/the `piper` CLI is present so narration does not silently fall back to a cloud provider.

Then open the repo in your AI coding assistant and give it the zero-key prompt (`README.md:119-129`).

### Zero-key prompt (smallest free, no API keys)

From `PROMPT_GALLERY.md:23-33` (Zero-Key Prompts section, "free, works out of the box"; the Data Explainer entry, **Cost: $0**):

> "Make a 45-second animated explainer about why the sky is blue. Use data visualization and animated text — no images needed, just charts, stat cards, and typography."

The "no images needed, just charts…" clause keeps it on the zero-key Remotion + Piper path (no `FAL_KEY` image generation). **The zero-key path needs NO env vars** — every key in `.env.example` is optional (`FAL_KEY`, `ELEVENLABS_API_KEY`, `GOOGLE_API_KEY`, etc.); Piper needs none ("Piper local voices do not require env vars; install `piper-tts` via pip", `.env.example:23`).

### Output dir convention

Per `AGENT_GUIDE.md:188-207`:
```
projects/<project-name>/
├── artifacts/          # research_brief.json, script.json, scene_plan.json, ... render_report.json
├── assets/{images,video,audio,music}/
└── renders/
    └── final.mp4       # the deliverable
```
**Naming:** kebab-case derived from the **video title** (e.g. `hidden-math-of-nature`), created at pipeline initialization. **The slug is NOT derivable from the prompt** — the agent invents the title during the run, so a runner cannot pre-compute the directory. **Resolution strategy:** snapshot `projects/` before the run, then after completion take the newly-created `projects/*/` subdirectory containing a fresh `renders/final.mp4` (or the latest-mtime such dir). Ignore the special `projects/demos/renders/` path used by `render_demo.py` (`render_demo.py:23-32`).

> Note: `make demo` (`python render_demo.py` → `npx remotion render src/index.tsx Explainer <out> --props <fixed JSON>`, `render_demo.py:87-102`) renders three checked-in demo prop JSONs and does **not** accept a free-text prompt — it is not a prompt→session path and is not the fixture generator.
