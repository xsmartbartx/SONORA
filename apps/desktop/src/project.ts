import type { SonoraProject } from './types';

export function createStarterProject(): SonoraProject {
  const now = new Date().toISOString();
  return { schemaVersion: 1, name: 'Untitled session', bpm: 120, createdAt: now, updatedAt: now, tracks: [
    { id: 'track-drums', name: 'Drum pattern', kind: 'instrument', color: '#b58cff', muted: false, notes: [
      { id: 'n1', pitch: 36, start: 0, duration: 1, velocity: 110 },
      { id: 'n2', pitch: 36, start: 4, duration: 1, velocity: 105 },
      { id: 'n3', pitch: 38, start: 8, duration: 1, velocity: 100 },
      { id: 'n4', pitch: 36, start: 12, duration: 1, velocity: 110 },
    ] },
    { id: 'track-bass', name: 'Bass', kind: 'instrument', color: '#63c7b2', muted: false, notes: [
      { id: 'b1', pitch: 36, start: 0, duration: 4, velocity: 95 },
      { id: 'b2', pitch: 36, start: 4, duration: 4, velocity: 95 },
      { id: 'b3', pitch: 39, start: 8, duration: 4, velocity: 95 },
      { id: 'b4', pitch: 34, start: 12, duration: 4, velocity: 95 },
    ] },
  ] };
}

export function downloadProject(project: SonoraProject) {
  const payload = JSON.stringify({ ...project, updatedAt: new Date().toISOString() }, null, 2);
  downloadBlob(new Blob([payload], { type: 'application/json' }), `${safeName(project.name)}.sonora.json`);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  URL.revokeObjectURL(url);
}

function safeName(value: string) { return value.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'sonora-project'; }
