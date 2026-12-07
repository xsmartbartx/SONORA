# SONORA Desktop

## Frontend development

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal (default port 1420).

## Desktop shell

Install the Tauri 2 prerequisites for your operating system, then run:

```bash
npm run tauri dev
```

## Current functionality

- Editable 16-step MIDI note grid for instrument tracks.
- Export of instrument tracks to Standard MIDI.
- Save project data as `.sonora.json`.
- Import and local playback preview of one audio file.

The current prototype is not a complete DAW. It does not host VST/AU plugins, render stems, transcribe audio to MIDI, or write native FL Studio project files.
