# Architecture

## Components

- apps/desktop: React + TypeScript + Vite UI, hosted by Tauri 2.
- apps/desktop/src-tauri: Tauri command boundary and desktop runtime, including native playback state.
- apps/desktop/src-tauri/audio-engine: standalone Rust crate for offline MIDI-to-WAV rendering and optional CPAL real-time playback.
- apps/api: FastAPI service exposing a provider-neutral generation contract.
- packages/project-schema: reserved for a future shared project schema.

## Audio rendering and playback

The frontend sends BPM, duration, and instrument-track data to the Tauri commands render_midi_preview and start_realtime_preview. Each rendered track carries MIDI notes, linear volume (0–1), pan (-1–1), mute, and solo state.

The offline renderer produces stereo 44.1 kHz, 16-bit PCM WAV. The optional CPAL backend opens the system's default output device and generates audio in the device callback. The callback reads a precomputed immutable voice list and uses an atomic frame counter; it does not acquire application mutexes or allocate per audio frame. The Tauri process owns the stream until stop_realtime_preview drops it. Transport commands pause and resume the stream through an atomic flag, seek by converting beat position to a sample-frame cursor, and expose the current beat position to the UI. The audio callback outputs silence while paused without advancing the cursor. Loop playback uses atomic start/end sample-frame boundaries and wraps the callback cursor without rebuilding the stream. The current UI configures the full 16-beat preview as the loop region. The metronome is generated in the output callback from BPM-derived beat boundaries, with a higher-pitched downbeat. These controls are sample-frame based; editable loop markers and tempo changes during an active stream are not implemented.

Both paths are bounded to 32 tracks, 512 notes per session, and 32 beats. The current real-time voice is a simple oscillator with velocity scaling and attack/release envelope. This is an experimental MIDI preview engine, not yet a full real-time DAW engine: there is no loop playback, live MIDI input, plugin host, automation, recording, or multitrack audio playback/mixing.

## Trust boundaries

Provider credentials belong in the backend or local inference worker, never in the desktop frontend. The frontend calls the API through VITE_API_BASE_URL.

## Audio and DAW interoperability

The initial exchange format is Standard MIDI plus source audio and .sonora.json metadata. Native DAW project formats require separately implemented and validated adapters. ZIP/source packaging is not equivalent to stem rendering or a DAW session export.

## Hybrid inference direction

Implement cloud and local inference as adapters behind MusicProvider. Select providers via backend configuration. The demo adapter intentionally returns not_configured and does not fabricate generated audio.
