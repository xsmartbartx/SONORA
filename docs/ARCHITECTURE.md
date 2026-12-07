# Architecture

## Components

- apps/desktop: React + TypeScript + Vite UI, hosted by Tauri 2.
- apps/desktop/src-tauri: Tauri command boundary and desktop runtime.
- apps/desktop/src-tauri/audio-engine: standalone Rust crate for offline MIDI-to-WAV synthesis; isolated from the UI and Tauri runtime so it can be tested independently.
- apps/api: FastAPI service exposing a provider-neutral generation contract.
- packages/project-schema: reserved for a future shared project schema.

## Audio rendering boundary

The frontend sends BPM, duration, and selected-track MIDI note data to the Tauri command render_midi_preview. The command delegates to sonora-audio-engine, which validates the request and produces a stereo 44.1 kHz, 16-bit PCM WAV buffer.

The current renderer is intentionally bounded to 512 notes and 32 beats per request. It uses a simple oscillator with velocity scaling and attack/release envelope. It is an offline preview renderer, not a real-time audio callback engine. Real-time transport, low-latency device I/O, mixer routing, plugin hosting, and automation remain separate milestones.

## Trust boundaries

Provider credentials belong in the backend or local inference worker, never in the desktop frontend. The frontend calls the API through VITE_API_BASE_URL.

## Audio and DAW interoperability

The initial exchange format is Standard MIDI plus source audio and .sonora.json metadata. Native DAW project formats require separately implemented and validated adapters. ZIP/source packaging is not equivalent to stem rendering or a DAW session export.

## Hybrid inference direction

Implement cloud and local inference as adapters behind MusicProvider. Select providers via backend configuration. The demo adapter intentionally returns not_configured and does not fabricate generated audio.
