# SONORA MVP scope

## First usable milestone

1. Desktop project workspace with editable tempo and tracks.
2. MIDI note data model and Standard MIDI File export.
3. Import local audio for playback preview.
4. Save/load versioned `.sonora.json` projects.
5. FastAPI provider contract with explicit unconfigured state until a real model adapter is connected.

## Explicit non-goals for this milestone

- Native `.flp` serialization.
- Full multitrack audio engine, mixing console, or plugin hosting.
- Audio-to-MIDI transcription.
- Rendered stems or claims of AI audio generation from the demo provider.

## Acceptance criteria

- Project data can be exported as valid JSON.
- MIDI export contains tempo, track names, and note events.
- API health endpoint returns `status=ok`.
- Generation endpoint reports `not_configured` until a real provider is installed.
