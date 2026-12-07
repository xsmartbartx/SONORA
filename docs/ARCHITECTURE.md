# Architecture

## Components

- apps/desktop: React + TypeScript + Vite UI, hosted by Tauri 2.
- apps/desktop/src-tauri: Tauri command boundary and desktop runtime.
- apps/desktop/src-tauri/audio-engine: standalone Rust crate for offline MIDI-to-WAV synthesis; isolated from the UI and Tauri runtime so it can be tested independently.
- apps/api: FastAPI service exposing a provider-neutral generation contract.
- packages/project-schema: reserved for a future shared project schema.

## Audio rendering boundary

The frontend sends BPM, duration, and instrument-track data to the Tauri command render_midi_preview. Each rendered track carries MIDI notes, linear volume (0–1), pan (-1–1), mute, and solo state. The command delegates to sonora-audio-engine, which validates the request and produces a stereo 44.1 kHz, 16-bit PCM WAV buffer.

The offline renderer supports up to 32 tracks and 512 notes per session, with a 32-beat duration ceiling. It uses a simple oscillator with velocity scaling, attack/release envelope, equal-power stereo panning, per-track gain, mute, and solo. This is a bounded offline mixer, not a real-time audio callback engine. Real-time transport, low-latency device I/O, plugin hosting, and automation remain separate milestones.

## Trust boundaries

Provider credentials belong in the backend or local inference worker, never in the desktop frontend. The frontend calls the API through VITE_API_BASE_URL.

## Audio and DAW interoperability

The initial exchange format is Standard MIDI plus source audio and .sonora.json metadata. Native DAW project formats require separately implemented and validated adapters. ZIP/source packaging is not equivalent to stem rendering or a DAW session export.

## Hybrid inference direction

Implement cloud and local inference as adapters behind MusicProvider. Select providers via backend configuration. The demo adapter intentionally returns not_configured and does not fabricate generated audio.
