# SONORA

AI-assisted music production workspace.

## Status

Early development. SONORA currently has a working desktop frontend build, project JSON import/export, MIDI editing/export, local audio preview, an initial Rust offline MIDI synthesizer, and an experimental CPAL real-time MIDI playback path. It is an evolving music-production prototype, not yet a complete DAW.

## Implemented

- Desktop shell: Tauri 2, React, TypeScript, Vite.
- Versioned .sonora.json project save and validated open.
- 16-step MIDI note editor with multi-note selection, group move/pitch editing, copy/paste, duplication, deletion, drag-to-resize, horizontal/vertical zoom, selectable MIDI pitch range, beat-range and Shift-drag marquee selection, per-note velocity, snap-grid quantization (1/4–1/32), and Standard MIDI File export.
- Local audio import and playback preview.
- Native Rust multitrack MIDI-to-WAV offline renderer with per-track volume, equal-power pan, mute and solo.
- Experimental CPAL real-time MIDI playback using the default system output device.
- FastAPI backend with a provider-neutral generation contract.
- GitHub Actions for desktop build, API tests, and Rust audio-engine tests.

## Native audio

The Rust audio engine provides offline stereo 44.1 kHz / 16-bit PCM WAV rendering and an optional CPAL playback backend. Both paths support track gain, equal-power pan, mute and solo. The real-time path opens the system's default output device and plays MIDI notes directly; it currently uses a simple oscillator voice and a bounded session size.

The CPAL backend is enabled in the Tauri desktop application and can be compiled/tested with:

    cargo test --manifest-path apps/desktop/src-tauri/audio-engine/Cargo.toml --features realtime

The desktop UI's **Play MIDI**, **Pause/Resume**, **Stop**, beat-position seek, **Loop**, and **Metronome** controls require the native Tauri runtime and an available audio output device. Loop playback wraps the sample cursor at the configured beat range; the current UI loops the 16-beat preview. The metronome generates a short accented click on each bar's first beat. The web-only Vite preview cannot access these native commands.

## Interoperability

Initial interchange targets Standard MIDI, audio files, and project metadata. Native FL Studio .flp writing is out of scope until implemented and validated. Audio stem rendering and audio-to-MIDI transcription will not be claimed until implemented and tested.


## Arrangement 2.0

Instrument tracks now support non-destructive 16-beat MIDI clip instances across a 32-beat arrangement. Add, duplicate, move, and remove clip instances while editing their shared source pattern in the Piano Roll. Playback, WAV rendering, and Standard MIDI export expand those instances on the arrangement timeline. Existing schemaVersion 1 projects without clip metadata are migrated to a default clip when opened.


Arrangement 3.0 adds horizontal timeline zoom (1×–3×) with horizontal scrolling, plus an editable playback loop region. Set loop start and end in beats; the active real-time loop updates while playback is running. The loop region is constrained to the 32-beat arrangement and follows the selected snap grid.


## Arrangement 3.1

Arrangement clip operations now have a separate 100-step Undo/Redo history. Add, duplicate, remove, move, and drag-resize actions can be reverted independently of Piano Roll note edits; a drag gesture is stored as one history entry.


## Arrangement 3.2

MIDI clips can now be dragged between instrument tracks as well as repositioned along the timeline. Transfers preserve clip note data, respect snap quantization, reject overlaps and enforce the per-track clip limit. Empty instrument tracks remain valid after their last clip is moved. The complete drag is recorded as one arrangement history operation.


## Arrangement 3.3

Select a beat range and duplicate its complete MIDI clips into the immediately following range. The operation preserves musical content with independent clip/note IDs and validates section boundaries, timeline capacity, clip collisions, and per-track limits. A separate **Loop selected section** action sets the real-time playback loop to the selected beat range.

## Arrangement 3.4

Move a selected beat section to a chosen destination start. All complete MIDI clips in the source range move together while preserving clip IDs, note IDs, and musical content. The operation validates section boundaries, destination capacity, source/destination overlap, and collisions with clips outside the moved section. One move is one arrangement Undo/Redo operation.


## Arrangement 3.5

Proportionally stretch or compress a selected beat section by setting its new end beat. Complete clips scale in position and duration; MIDI notes scale in start and duration while preserving IDs, pitch, and velocity. All values quantize to the active snap grid. Invalid boundary clips, clips over 16 beats, notes outside transformed clips, timeline overflow, and clip collisions reject the operation. One transformation is one arrangement Undo/Redo step.

## Arrangement 3.6

Editable MIDI instrument-track automation lanes now support Volume (0–1) and Pan (-1–1). Add points by clicking the lane, drag points to edit the curve, or use numeric point controls for precise beat/value entry. Points are stored in .sonora.json, validated on project open, and linearly interpolated in both offline WAV rendering and CPAL real-time playback for MIDI instrument tracks. Imported audio-track automation is not yet connected to the audio preview path. Before the first point, the track's mixer setting is used; after the final point, its value is held.

## Arrangement 3.7 — Automation curves

Automation points now support **Linear** and **Step** interpolation. The selected mode controls the segment from a point to the next point. Curves are visualized in the lane, persisted in `.sonora.json`, validated on load, and interpreted consistently by offline WAV rendering and CPAL real-time playback. Projects without an interpolation field remain compatible and default to Linear.


## Arrangement 3.8 — Automation recording

Automation now provides Read, Write, Touch, and Latch modes. During MIDI playback, Write records the selected track's current Volume or Pan continuously, Touch records while a mixer control is held, and Latch continues after the first interaction until playback stops or the mode changes. Points snap to the current grid and replace points at the same beat. A recording pass is a single arrangement Undo/Redo operation. The project is updated as points are recorded; the active CPAL stream does not hot-swap curves, so recorded automation is heard on the next playback start.


## Arrangement 3.9 — Live automation hot-swap

Automation curve edits and recorded Volume/Pan points are now published to the active CPAL playback session while it is running. Validated immutable snapshots are atomically swapped and loaded once per audio output buffer, avoiding mutex acquisition and per-sample allocation in the callback. Changes are audible without restarting playback.


Arrangement 3.9 hardening adds native tests proving that live automation changes reach already-created voices and that invalid track indices/curve values are rejected. Recording pauses with transport, and recording target selection safely falls back to a MIDI instrument track.


Automation recording uses native CPAL playhead position samples at 50 ms intervals, independently of display polling, with serialized sampling and snap-grid quantization.


Live mixer volume and pan changes are now propagated to active CPAL playback through validated atomic snapshots; dedicated native tests cover update visibility and invalid values.


Real-time mixer mute and solo are hot-swappable in the active CPAL stream. Track voices are retained and gated by atomic per-track mixer snapshots at buffer boundaries, enabling immediate unmute/solo changes without restarting playback.


## Arrangement 4.1 — Master output

A persistent Master Volume control is applied after track summing in both offline WAV export and real-time CPAL playback. Live peak and RMS meters report pre-saturation output levels; peak values above 0 dBFS are flagged as potential clipping. Older project files migrate to an 85% master setting.
