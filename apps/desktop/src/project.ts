import type { SonoraProject, Track, MidiNote, AutomationPoint } from './types';

export function createStarterProject(): SonoraProject {
  const now = new Date().toISOString();
  return { schemaVersion: 1, name: 'Untitled session', bpm: 120, masterVolume: 0.85, createdAt: now, updatedAt: now, tracks: [
    { id: 'track-drums', name: 'Drum pattern', kind: 'instrument', color: '#b58cff', muted: false, volume: 0.8, pan: 0, solo: false, clips: [{ id: 'clip-drums-a', name: 'Pattern A', start: 0, duration: 16 }], notes: [
      { id: 'n1', pitch: 36, start: 0, duration: 1, velocity: 110 },
      { id: 'n2', pitch: 36, start: 4, duration: 1, velocity: 105 },
      { id: 'n3', pitch: 38, start: 8, duration: 1, velocity: 100 },
      { id: 'n4', pitch: 36, start: 12, duration: 1, velocity: 110 },
    ] },
    { id: 'track-bass', name: 'Bass', kind: 'instrument', color: '#63c7b2', muted: false, volume: 0.8, pan: 0, solo: false, clips: [{ id: 'clip-bass-a', name: 'Pattern A', start: 0, duration: 16 }], notes: [
      { id: 'b1', pitch: 36, start: 0, duration: 4, velocity: 95 },
      { id: 'b2', pitch: 36, start: 4, duration: 4, velocity: 95 },
      { id: 'b3', pitch: 39, start: 8, duration: 4, velocity: 95 },
      { id: 'b4', pitch: 34, start: 12, duration: 4, velocity: 95 },
    ] },
  ] };
}

export function parseProjectJson(raw: string): SonoraProject {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('Plik nie zawiera poprawnego JSON.'); }
  if (!isRecord(value) || value.schemaVersion !== 1) {
    throw new Error('Nieobsługiwana wersja projektu. Oczekiwano schemaVersion: 1.');
  }
  if (typeof value.name !== 'string' || !value.name.trim()) throw new Error('Projekt musi mieć nazwę.');
  if (typeof value.bpm !== 'number' || !Number.isFinite(value.bpm) || value.bpm < 20 || value.bpm > 300) {
    throw new Error('Tempo projektu musi mieścić się w zakresie 20–300 BPM.');
  }
  if (!Array.isArray(value.tracks) || !value.tracks.every(isValidTrack)) {
    throw new Error('Projekt zawiera nieprawidłową listę ścieżek lub nut MIDI.');
  }
  if (value.masterVolume !== undefined && (typeof value.masterVolume !== 'number' || !Number.isFinite(value.masterVolume) || value.masterVolume < 0 || value.masterVolume > 1)) throw new Error('Master volume must be between 0 and 1.');
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') {
    throw new Error('Brak prawidłowych znaczników czasu projektu.');
  }
  const normalized = value.tracks.map((track) => ({
    ...track,
    clips: Array.isArray(track.clips) && track.clips.every(isValidClip) ? track.clips.map((clip) => ({ ...clip, notes: clip.notes ?? track.notes.map((note) => ({ ...note })) })) : (track.kind === 'instrument' ? [{ id: `clip-migrated-${track.id}`, name: 'Pattern A', start: 0, duration: 16, notes: track.notes.map((note) => ({ ...note })) }] : []),
    volume: typeof track.volume === 'number' && Number.isFinite(track.volume) ? Math.max(0, Math.min(1, track.volume)) : 0.8,
    pan: typeof track.pan === 'number' && Number.isFinite(track.pan) ? Math.max(-1, Math.min(1, track.pan)) : 0,
    solo: typeof track.solo === 'boolean' ? track.solo : false,
  }));
  const masterVolume = typeof value.masterVolume === 'number' && Number.isFinite(value.masterVolume) ? Math.max(0, Math.min(1, value.masterVolume)) : 0.85;
  return { ...value, masterVolume, tracks: normalized } as unknown as SonoraProject;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isValidNote(value: unknown): value is MidiNote {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' &&
    typeof value.pitch === 'number' && Number.isInteger(value.pitch) && value.pitch >= 0 && value.pitch <= 127 &&
    typeof value.start === 'number' && Number.isFinite(value.start) && value.start >= 0 &&
    typeof value.duration === 'number' && Number.isFinite(value.duration) && value.duration > 0 &&
    typeof value.velocity === 'number' && Number.isFinite(value.velocity) && value.velocity >= 1 && value.velocity <= 127;
}
function isValidClip(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.start === 'number' && Number.isFinite(value.start) && value.start >= 0 && value.start <= 32 &&
    typeof value.duration === 'number' && Number.isFinite(value.duration) && value.duration > 0 && value.duration <= 16 &&
    value.start + value.duration <= 32 &&
    (value.notes === undefined || (Array.isArray(value.notes) && value.notes.every(isValidNote)));
}
function clipsOverlapForValidation(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const startA = a.start as number, durationA = a.duration as number, startB = b.start as number, durationB = b.duration as number;
  return startA < startB + durationB - 1e-8 && startA + durationA > startB + 1e-8;
}
function isValidAutomationPoints(value: unknown, min: number, max: number): value is AutomationPoint[] {
  return Array.isArray(value) && value.length <= 256 && value.every((point, index) =>
    isRecord(point) && typeof point.id === 'string' && point.id.length > 0 &&
    typeof point.beat === 'number' && Number.isFinite(point.beat) && point.beat >= 0 && point.beat <= 32 &&
    typeof point.value === 'number' && Number.isFinite(point.value) && point.value >= min && point.value <= max &&
    (index === 0 || ((value[index - 1] as Record<string, unknown>).beat as number) < point.beat) &&
    (point.interpolation === undefined || point.interpolation === 'linear' || point.interpolation === 'step')
  );
}
function isValidAutomation(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return (value.volume === undefined || isValidAutomationPoints(value.volume, 0, 1)) &&
    (value.pan === undefined || isValidAutomationPoints(value.pan, -1, 1));
}
function isValidTrack(value: unknown): value is Track {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.name === 'string' &&
    (value.kind === 'instrument' || value.kind === 'audio') &&
    typeof value.color === 'string' && typeof value.muted === 'boolean' &&
    (value.volume === undefined || (typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1)) &&
    (value.pan === undefined || (typeof value.pan === 'number' && Number.isFinite(value.pan) && value.pan >= -1 && value.pan <= 1)) &&
    (value.solo === undefined || typeof value.solo === 'boolean') &&
    Array.isArray(value.notes) && value.notes.every(isValidNote) &&
    (value.clips === undefined || (Array.isArray(value.clips) && value.clips.every(isValidClip) && value.clips.length <= 64 && value.clips.every((clip, index, all) => all.every((other, otherIndex) => index === otherIndex || !clipsOverlapForValidation(clip as Record<string, unknown>, other as Record<string, unknown>))))) &&
    (value.audioUrl === undefined || typeof value.audioUrl === 'string') &&
    isValidAutomation(value.automation);
}

export function downloadProject(project: SonoraProject) {
  const payload = JSON.stringify({ ...project, updatedAt: new Date().toISOString() }, null, 2);
  downloadBlob(new Blob([payload], { type: 'application/json' }), `${safeName(project.name)}.sonora.json`);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeName(value: string) { return value.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'sonora-project'; }
