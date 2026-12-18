import type { MidiNote, MidiClip, Track } from './types';

export const ARRANGEMENT_BEATS = 32;
export const CLIP_SOURCE_BEATS = 16;
export const MAX_CLIPS_PER_TRACK = 64;

export function getTrackClips(track: Track): MidiClip[] {
  return track.clips !== undefined ? track.clips : [{ id: `legacy-${track.id}`, name: 'Pattern 1', start: 0, duration: CLIP_SOURCE_BEATS, notes: track.notes }];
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

/** Move a clip to another instrument track or reposition it on its current track. */
export function moveClipBetweenTracks(tracks: Track[], clipId: string, targetTrackId: string, start: number): Track[] | null {
  if (!Number.isFinite(start) || start < 0) return null;
  const source = tracks.find((track) => track.kind === 'instrument' && getTrackClips(track).some((clip) => clip.id === clipId));
  const target = tracks.find((track) => track.id === targetTrackId && track.kind === 'instrument');
  if (!source || !target) return null;
  const clip = getTrackClips(source).find((item) => item.id === clipId);
  if (!clip || start + clip.duration > ARRANGEMENT_BEATS + 1e-8) return null;
  const targetClips = getTrackClips(target).filter((item) => item.id !== clipId);
  if (targetClips.length >= MAX_CLIPS_PER_TRACK || targetClips.some((item) => clipsOverlap({ start, duration: clip.duration }, item))) return null;
  if (source.id === target.id) {
    return tracks.map((track) => track.id === source.id
      ? { ...track, clips: targetClips.concat({ ...clip, start }).sort((a, b) => a.start - b.start) }
      : track);
  }
  return tracks.map((track) => {
    if (track.id === source.id) return { ...track, clips: getTrackClips(track).filter((item) => item.id !== clipId) };
    if (track.id === target.id) return { ...track, clips: targetClips.concat({ ...clip, start }).sort((a, b) => a.start - b.start) };
    return track;
  });
}
