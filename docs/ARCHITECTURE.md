# Architecture

## Components

- `apps/desktop`: React + TypeScript + Vite desktop UI, intended to run inside Tauri 2.
- `apps/api`: FastAPI service exposing a provider-neutral generation contract.
- `packages/project-schema`: reserved for a shared, versioned project schema.

## Trust boundaries

Provider credentials belong in the backend or local inference worker, never in the desktop frontend. The frontend calls the API through `VITE_API_BASE_URL`.

## Audio and DAW interoperability

The initial exchange format is Standard MIDI plus source audio and `.sonora.json` metadata. Native DAW project formats require separately implemented and validated adapters. ZIP/source packaging is not equivalent to stem rendering or a DAW session export.

## Hybrid inference direction

Implement cloud and local inference as adapters behind `MusicProvider`. Select providers via backend configuration. The demo adapter intentionally returns `not_configured` and does not fabricate generated audio.
