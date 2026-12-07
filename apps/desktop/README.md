# SONORA Desktop

## Frontend development

    npm install
    npm run dev

Open the Vite URL shown in the terminal (default port 1420).

## Desktop shell

Install the Tauri 2 prerequisites for your operating system, then run:

    npm run tauri dev

## Native audio engine

The Tauri command renders the selected instrument track to a WAV preview. The standalone Rust engine can be tested without building the desktop shell:

    cargo test --manifest-path src-tauri/audio-engine/Cargo.toml

The preview renderer is offline and intentionally limited to 512 notes and 32 beats per request. It is not yet a real-time audio engine.

## Current functionality

- Editable 16-step MIDI note grid for instrument tracks.
- Export of instrument tracks to Standard MIDI.
- Save and reopen project data as validated .sonora.json.
- Import and local playback preview of one audio file.
- Native Rust rendering of MIDI notes to WAV in the Tauri desktop runtime.

The current prototype is not a complete DAW. It does not host VST/AU plugins, render stems, transcribe audio to MIDI, or write native FL Studio project files.
