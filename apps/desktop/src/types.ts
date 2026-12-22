export type TrackKind = 'instrument' | 'audio';
export interface MidiNote { id: string; pitch: number; start: number; duration: number; velocity: number }
export interface MidiClip { id: string; name: string; start: number; duration: number; notes?: MidiNote[] }
export type AutomationParameter = 'volume' | 'pan';
export interface AutomationPoint { id: string; beat: number; value: number; interpolation?: 'linear' | 'step' }
export interface TrackAutomation { volume?: AutomationPoint[]; pan?: AutomationPoint[] }
export interface Track {
  id: string; name: string; kind: TrackKind; color: string; muted: boolean;
  volume: number; pan: number; solo: boolean;
  notes: MidiNote[]; clips?: MidiClip[]; audioUrl?: string; automation?: TrackAutomation;
}
export interface SonoraProject { schemaVersion: 1; name: string; bpm: number; masterVolume: number; tracks: Track[]; createdAt: string; updatedAt: string }
