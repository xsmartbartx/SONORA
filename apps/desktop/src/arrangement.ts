import type { MidiNote, Track } from './types';

export const ARRANGEMENT_BEATS = 32;
export const CLIP_SOURCE_BEATS = 16;

export function getTrackClips(track: Track) {
  return track.clips?.length ? track.clips : [{ id: `legacy-${track.id}`, name: 'Pattern 1', start: 0, duration: CLIP_SOURCE_BEATS }];
}

export function expandTrackNotes(track: Track, durationBeats = ARRANGEMENT_BEATS): MidiNote[] {
  const clips = getTrackClips(track);
  return clips.flatMap((clip) => track.notes.flatMap((note) => {
    if (note.start >= clip.duration || clip.start >= durationBeats) return [];
    const duration = Math.min(note.duration, clip.duration - note.start, durationBeats - clip.start - note.start);
    if (duration <= 0) return [];
    return [{ ...note, id: `${clip.id}:${note.id}`, start: clip.start + note.start, duration }];
  }));
}
