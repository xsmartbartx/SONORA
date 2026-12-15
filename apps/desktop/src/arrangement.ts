import type { MidiNote, MidiClip, Track } from './types';

export const ARRANGEMENT_BEATS = 32;
export const CLIP_SOURCE_BEATS = 16;
export const MAX_CLIPS_PER_TRACK = 64;

export function getTrackClips(track: Track): MidiClip[] {
  return track.clips?.length ? track.clips : [{ id: `legacy-${track.id}`, name: 'Pattern 1', start: 0, duration: CLIP_SOURCE_BEATS, notes: track.notes }];
}

export function expandTrackNotes(track: Track, durationBeats = ARRANGEMENT_BEATS): MidiNote[] {
  return getTrackClips(track).flatMap((clip) => (clip.notes ?? track.notes).flatMap((note) => {
    if (note.start >= clip.duration || clip.start >= durationBeats) return [];
    const duration = Math.min(note.duration, clip.duration - note.start, durationBeats - clip.start - note.start);
    if (duration <= 0) return [];
    return [{ ...note, id: `${clip.id}:${note.id}`, start: clip.start + note.start, duration }];
  }));
}

export function findClipStart(clips: MidiClip[], duration = CLIP_SOURCE_BEATS, step = 0.25, ignoreId?: string): number | null {
  const quantum = Math.max(0.0625, Math.min(1, step));
  for (let start = 0; start + duration <= ARRANGEMENT_BEATS + 1e-8; start = Math.round((start + quantum) * 10000) / 10000) {
    const overlaps = clips.some((clip) => clip.id !== ignoreId && start < clip.start + clip.duration - 1e-8 && start + duration > clip.start + 1e-8);
    if (!overlaps) return start;
  }
  return null;
}

export function clipsOverlap(a: Pick<MidiClip, 'start' | 'duration'>, b: Pick<MidiClip, 'start' | 'duration'>): boolean {
  return a.start < b.start + b.duration - 1e-8 && a.start + a.duration > b.start + 1e-8;
}
