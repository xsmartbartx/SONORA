# SONORA

AI-assisted music production workspace.

## Status

Early development. The repository bootstrap establishes the product direction and implementation boundaries; it is not yet a functional DAW.

## Planned MVP

- Desktop shell: Tauri 2, React, TypeScript, Vite.
- AI service: Python and FastAPI with provider adapters.
- Versioned `.sonora.json` project format.
- MIDI composition and Standard MIDI File export.
- Audio import and playback preview.
- Project package export with source media and metadata.

## Interoperability

Initial interchange targets Standard MIDI, audio files, and project metadata. Native FL Studio `.flp` writing is out of scope until implemented and validated. Audio stem rendering and audio-to-MIDI transcription will not be claimed until implemented and tested.
