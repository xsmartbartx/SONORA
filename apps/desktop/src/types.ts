export type TrackKind = 'instrument' | 'audio';
export interface MidiNote { id: string; pitch: number; start: number; duration: number; velocity: number }
export interface Track {
  id: string; name: string; kind: TrackKind; color: string; muted: boolean;
  volume: number; pan: number; solo: boolean;
  notes: MidiNote[]; audioUrl?: string;
}
export interface SonoraProject { schemaVersion: 1; name: string; bpm: number; tracks: Track[]; createdAt: string; updatedAt: string }
