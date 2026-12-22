# SONORA Desktop

## Frontend development

    npm install
    npm run dev

Open the Vite URL shown in the terminal (default port 1420).

## Desktop shell

Install the Tauri 2 prerequisites for your operating system, then run:

    npm run tauri dev

## Native audio engine

The standalone Rust audio engine can be tested without building the desktop shell:

    cargo test --manifest-path src-tauri/audio-engine/Cargo.toml --features realtime

The engine provides offline MIDI-to-WAV rendering and an experimental CPAL real-time MIDI preview. The Tauri UI exposes **Play MIDI**, **Pause/Resume**, **Stop**, beat-position seeking, **Loop**, **Metronome**, and **Render session**. Pause preserves the playback cursor, and seeking moves the cursor in beat units without rebuilding the CPAL stream. Live playback requires the native Tauri runtime and a working system audio output device; it is not available in a browser-only Vite session.

The current renderer and preview path are intentionally bounded to 32 tracks, 512 notes, and 32 beats. The real-time voice is a simple oscillator, not a sampler or plugin instrument.

## Current functionality

- Editable 16-step MIDI note grid with Shift/Ctrl/Cmd multi-select, group movement across time and pitch, copy/paste, duplicate, delete, and drag-to-resize.
- Horizontal and vertical piano-roll zoom, selectable top MIDI pitch, scrollable 25-semitone view, beat-range selection, and Shift-drag marquee selection across time and pitch.
- Keyboard note editing: undo/redo with Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Ctrl+Y), arrow keys move the selection by one snap division or semitone, and Delete/Backspace removes selected notes. Dragging notes is grouped into one undoable operation.
- Per-note velocity editing and quantization to 1/4, 1/8, 1/16, or 1/32 beat divisions.
- Export of instrument tracks to Standard MIDI.
- Save and reopen project data as validated .sonora.json.
- Import and local playback preview of one audio file.
- Per-track volume, pan, mute, and solo controls.
- Native offline WAV rendering and experimental CPAL MIDI playback with pause, resume, stop, and seek.

Arrangement 2.1 gives each MIDI clip independent note data. The 32-beat timeline supports up to 64 non-overlapping clips per instrument track. Add creates a blank clip; duplicate copies the selected clip's notes with new note IDs. Drag a clip body to move it and drag its right edge to resize it, snapping to the selected grid. The Piano Roll edits only the selected clip. Playback, WAV rendering, and Standard MIDI export expand each clip onto the arrangement timeline. Older schemaVersion 1 projects are migrated by copying their track notes into the initial clip.

The current prototype is not a complete DAW. It does not host VST/AU plugins, render stems, transcribe audio to MIDI, or write native FL Studio project files.


Arrangement 3.0 adds horizontal timeline zoom (1×–3×) with horizontal scrolling, plus an editable playback loop region. Set loop start and end in beats; the active real-time loop updates while playback is running. The loop region is constrained to the 32-beat arrangement and follows the selected snap grid.


Arrangement 3.1 adds a dedicated 100-step Undo/Redo history for arrangement operations: adding, duplicating, removing, moving, and resizing clips. Dragging a clip is recorded as one operation when the pointer is released. This history is separate from Piano Roll note-edit history.


Arrangement 3.2 supports dragging MIDI clips horizontally to reposition them in time and vertically between instrument tracks. Cross-track drops preserve clip notes and mixer settings, snap to the active grid, reject overlaps and enforce the per-track clip limit. Empty instrument lanes are supported after moving their final clip away. A clip drag remains one Undo/Redo operation.


Arrangement 3.3 adds beat-range section duplication. Select a start and end beat, then duplicate the complete clips in that range into the immediately following range. The operation preserves note data while assigning new clip and note IDs, and is rejected if a clip crosses a section boundary, the destination exceeds the 32-beat timeline, a destination overlaps existing clips, or a track would exceed 64 clips. **Loop selected section** applies the selected beat range to the real-time loop, including during active playback.

Arrangement 3.4 adds section relocation. Set a source beat range and a destination start; all complete MIDI clips in the source range move by the same offset. Clip and note IDs are preserved, and the operation is rejected for partial boundary clips, source/destination overlap, out-of-range destinations, or collisions with stationary clips. The move is one arrangement Undo/Redo transaction.

Arrangement 3.5 adds proportional section time-stretch and compression. Set a source range and a new end beat; complete clips are repositioned and resized proportionally, and their MIDI note starts and durations are scaled on the active snap grid. Clip/note IDs, pitches, and velocities are preserved. The operation is rejected if a clip crosses a source boundary, transformed clips exceed 16 beats, notes no longer fit their clips, or collisions occur. Each stretch/compress is one Undo/Redo transaction.

Arrangement 3.6 adds editable per-track Volume and Pan automation. Click the selected track's automation lane to add points, drag points to edit them, or use numeric controls for precise values. Curves are saved in project JSON and applied in offline WAV rendering and CPAL real-time playback for MIDI instrument tracks. Imported audio-track automation is not yet connected to the audio preview path. Interpolation is linear; the static mixer value is used before the first point and the final automation value is held after the last point.

Arrangement 3.7 adds per-point Linear and Step interpolation for Volume and Pan automation. The selected point mode controls the segment to the next point. The curve is shown in the automation lane and the same interpolation is applied in offline WAV rendering and CPAL playback. Older project files default to Linear interpolation.


Arrangement 3.8 adds automation recording modes: Read, Write, Touch, and Latch. During MIDI playback, Write continuously samples the selected track's active Volume or Pan value; Touch records only while a mixer control is held; Latch continues recording after the first mixer interaction until playback stops or the mode changes. Samples are quantized to the current arrangement snap grid and replace an existing point at the same beat. Each recording pass is one arrangement Undo/Redo transaction. Recorded automation is committed to the project immediately and is applied by the native audio engine on the next playback start; live curve hot-swapping during an already-running CPAL stream is not yet implemented.


Arrangement 3.9 adds live automation hot-swapping. Editing or recording Volume/Pan automation sends a validated immutable curve snapshot to the active CPAL session. The audio callback loads snapshots once per output buffer using atomic ArcSwap publication; it does not acquire a mutex or allocate while processing individual samples. Updates become audible during the current playback session without restarting transport.


Arrangement 3.9 hardening: live updates are validated at the playback-state boundary and tested against existing voice snapshots, including invalid track indices and out-of-range values. Automation recording is suspended while transport is paused, and the initial recording target falls back to the first MIDI instrument when an audio track is selected.


Automation recording now samples the native CPAL playhead directly at 50 ms intervals rather than relying on the UI's 100 ms display polling. A single in-flight guard prevents overlapping position requests; samples remain quantized to the configured snap grid.


The track mixer now hot-swaps base volume and pan in the active CPAL stream. Atomic snapshots are read once per output buffer, and native tests verify live updates and invalid-value rejection.


Mute and Solo now update during active CPAL playback. All MIDI voices remain available in the stream; per-track mute/solo state is atomically snapshotted per output buffer, so toggling a previously muted track does not require restarting playback.


Arrangement 4.1 adds a persistent Master Volume control (0–100%) and a real-time peak meter. Master gain is applied after track summing in both offline WAV rendering and CPAL playback. Peak and RMS meters report pre-saturation output levels; peak readings above 100% flag potential clipping before the safety saturation stage. Existing project files default to 85% master level.
