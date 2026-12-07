# SONORA

AI-assisted music production workspace.

## Status

Early development. SONORA currently has a working desktop frontend build, project JSON import/export, MIDI editing/export, local audio preview, and an initial Rust offline MIDI synthesizer. It is an evolving music-production prototype, not yet a complete DAW.

## Implemented

- Desktop shell: Tauri 2, React, TypeScript, Vite.
- Versioned .sonora.json project save and validated open.
- 16-step MIDI note editor and Standard MIDI File export.
- Local audio import and playback preview.
- Native Rust multitrack MIDI-to-WAV offline renderer with per-track volume, equal-power pan, mute and solo, exposed through Tauri.
- FastAPI backend with a provider-neutral generation contract.
- GitHub Actions for desktop build, API tests, and Rust audio-engine tests.

## Native audio preview

The Rust audio engine mixes instrument tracks into stereo 44.1 kHz / 16-bit PCM WAV. Each track has volume, equal-power pan, mute and solo controls. It applies BPM timing, note velocity, a simple oscillator tone, and attack/release envelope. Rendering is offline; this is not yet a real-time audio device engine or plugin host.

Run its unit tests:

    cargo test --manifest-path apps/desktop/src-tauri/audio-engine/Cargo.toml

The desktop UI invokes this renderer from the Tauri runtime. The web-only Vite preview does not provide the native command.

## Interoperability

Initial interchange targets Standard MIDI, audio files, and project metadata. Native FL Studio .flp writing is out of scope until implemented and validated. Audio stem rendering and audio-to-MIDI transcription will not be claimed until implemented and tested.
