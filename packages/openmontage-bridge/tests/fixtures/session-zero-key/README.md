# Fixture: `session-zero-key`

A **trimmed but valid** OpenMontage session used by the bridge tests. It mirrors
the on-disk structure of a real OpenMontage run (`projects/<slug>/` with
`artifacts/`, `assets/`, `renders/`) but is small enough to commit and the media
is real and decodable (so it also works for the Phase 3 browser import check).

## What was trimmed / normalized vs a real session

Real OpenMontage sessions (e.g. `OpenMontage/projects/how-git-rebase-works`)
differ from this fixture in ways the loader is written to tolerate:

- **Asset paths are normalized to in-tree, session-root-relative.** Real runs
  often store **absolute, out-of-tree** paths (e.g. `/tmp/omr/audio/narration.mp3`,
  `/Volumes/.../openmontage-render/...`). The loader accepts both: absolute paths
  are used as-is, relative paths resolve against the session root. Here every
  asset lives under `assets/` so the fixture is self-contained.
- **Media is tiny and synthetic** (generated with ffmpeg): 16×16 PNGs, 6 s of
  silent MP3, a 6 s black 256×144 MP4. A few seconds of audio + two images, as
  the milestone calls for.
- **Cuts are media-backed.** The reference Remotion explainer session is
  *code-driven* (scenes are Remotion components with **no** image/video files),
  which `VideoElement`/`ImageElement` can't point at. This fixture gives `c1`/`c2`
  real images so the scene→video-clip mapping is exercised, and keeps one
  code-driven cut (`c3`, a `stat_card` with no asset) to exercise the
  text-fallback path. See "Open questions" in `docs/openmontage-bridge.md`.

## Layout

```
artifacts/
  edit_decisions.json   cuts (in/out seconds, on-screen text, asset ids), captions
                        (ms), audio.narration/music refs, subtitles flag
  asset_manifest.json   id -> path table (narration, music, 2 images)
  _timeline.json        scene windows + narration segments + total duration
  render_report.json    rendered output metadata (fps 30, duration 6 s)
assets/
  images/scene1.png, scene2.png
  audio/narration.mp3
  music/bg.mp3
renders/
  final.mp4
```

## Expected import result

`readSession` → `toOpenCutProject` yields one main scene with 5 tracks:

| Track       | Type  | Clips |
|-------------|-------|-------|
| Video       | video | 2 (c1@0–2s, c2@2–4s; images) |
| Narration   | audio | 1 |
| Music       | audio | 1 |
| Subtitles   | text  | 3 (word-by-word captions) |
| Scene Text  | text  | 3 (on-screen cut text, incl. code-driven c3) |
