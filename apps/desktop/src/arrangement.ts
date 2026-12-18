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

/**
 * Duplicate a beat range into the immediately following range.
 * Only complete clips may participate; partial boundary clips are rejected.
 */
export function duplicateArrangementSection(tracks: Track[], start: number, end: number): { tracks: Track[]; firstTrackId: string; firstClipId: string } | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > ARRANGEMENT_BEATS) return null;
  const length = end - start;
  const destinationEnd = end + length;
  if (destinationEnd > ARRANGEMENT_BEATS + 1e-8) return null;
  const plans: { trackId: string; clips: MidiClip[] }[] = [];
  let firstTrackId = '';
  let firstClipId = '';
  for (const track of tracks) {
    if (track.kind !== 'instrument') continue;
    const clips = getTrackClips(track);
    const intersecting = clips.filter((clip) => clip.start < end - 1e-8 && clip.start + clip.duration > start + 1e-8);
    if (intersecting.some((clip) => clip.start < start - 1e-8 || clip.start + clip.duration > end + 1e-8)) return null;
    if (intersecting.length === 0) continue;
    if (clips.length + intersecting.length > MAX_CLIPS_PER_TRACK) return null;
    const copies = intersecting.map((clip) => ({
      ...clip,
      id: crypto.randomUUID(),
      name: clip.name + ' copy',
      start: clip.start + length,
      notes: (clip.notes ?? track.notes).map((note) => ({ ...note, id: crypto.randomUUID() })),
    }));
    if (copies.some((copy) => clips.some((existing) => clipsOverlap(copy, existing)))) return null;
    if (!firstClipId) { firstClipId = copies[0].id; firstTrackId = track.id; }
    plans.push({ trackId: track.id, clips: copies });
  }
  if (plans.length === 0) return null;
  const tracksWithCopies = tracks.map((track) => {
    const plan = plans.find((item) => item.trackId === track.id);
    return plan ? { ...track, clips: [...getTrackClips(track), ...plan.clips].sort((a, b) => a.start - b.start) } : track;
  });
  return { tracks: tracksWithCopies, firstTrackId, firstClipId };
}


/**
 * Move every complete MIDI clip in a section to a same-length destination range.
 * Clip and note IDs are preserved. Partial boundary clips and collisions are rejected.
 */
export function moveArrangementSection(tracks: Track[], start: number, end: number, destinationStart: number): { tracks: Track[]; firstTrackId: string; firstClipId: string } | null {
  if (![start, end, destinationStart].every(Number.isFinite) || start < 0 || end <= start || end > ARRANGEMENT_BEATS) return null;
  const length = end - start;
  const destinationEnd = destinationStart + length;
  if (destinationStart < 0 || destinationEnd > ARRANGEMENT_BEATS + 1e-8) return null;
  if (Math.abs(destinationStart - start) < 1e-8) return null;
  if (destinationStart < end - 1e-8 && destinationEnd > start + 1e-8) return null;

  const plans: { trackId: string; clips: MidiClip[] }[] = [];
  let firstTrackId = '';
  let firstClipId = '';

  for (const track of tracks) {
    if (track.kind !== 'instrument') continue;
    const clips = getTrackClips(track);
    const intersecting = clips.filter((clip) => clip.start < end - 1e-8 && clip.start + clip.duration > start + 1e-8);
    if (intersecting.length === 0) continue;
    if (intersecting.some((clip) => clip.start < start - 1e-8 || clip.start + clip.duration > end + 1e-8)) return null;

    const movingIds = new Set(intersecting.map((clip) => clip.id));
    const stationary = clips.filter((clip) => !movingIds.has(clip.id));
    const moved = intersecting.map((clip) => ({ ...clip, start: destinationStart + (clip.start - start) }));
    if (moved.some((clip) => stationary.some((other) => clipsOverlap(clip, other)))) return null;

    if (!firstClipId) {
      firstTrackId = track.id;
      firstClipId = moved[0].id;
    }
    plans.push({ trackId: track.id, clips: [...stationary, ...moved].sort((a, b) => a.start - b.start) });
  }

  if (plans.length === 0) return null;
  const updatedTracks = tracks.map((track) => {
    const plan = plans.find((item) => item.trackId === track.id);
    return plan ? { ...track, clips: plan.clips } : track;
  });
  return { tracks: updatedTracks, firstTrackId, firstClipId };
}


/**
 * Time-stretch or compress all complete MIDI clips in a beat section.
 * Clip positions, clip lengths, note starts, and note lengths scale proportionally.
 * IDs and musical attributes (pitch/velocity) are preserved.
 */
export function stretchArrangementSection(tracks: Track[], start: number, end: number, newEnd: number, snap = 0.25): { tracks: Track[]; firstTrackId: string; firstClipId: string } | null {
  if (![start, end, newEnd, snap].every(Number.isFinite) || start < 0 || end <= start || end > ARRANGEMENT_BEATS || newEnd <= start || newEnd > ARRANGEMENT_BEATS || snap <= 0 || snap > 1) return null;
  const sourceLength = end - start;
  const targetLength = newEnd - start;
  const scale = targetLength / sourceLength;
  const quantize = (value: number) => Math.round(value / snap) * snap;
  const plans: { trackId: string; clips: MidiClip[] }[] = [];
  let firstTrackId = '';
  let firstClipId = '';

  for (const track of tracks) {
    if (track.kind !== 'instrument') continue;
    const clips = getTrackClips(track);
    const selected = clips.filter((clip) => clip.start < end - 1e-8 && clip.start + clip.duration > start + 1e-8);
    if (selected.length === 0) continue;
    if (selected.some((clip) => clip.start < start - 1e-8 || clip.start + clip.duration > end + 1e-8)) return null;

    const selectedIds = new Set(selected.map((clip) => clip.id));
    const stationary = clips.filter((clip) => !selectedIds.has(clip.id));
    const transformed: MidiClip[] = [];

    for (const clip of selected) {
      const nextStart = quantize(start + (clip.start - start) * scale);
      const nextDuration = quantize(clip.duration * scale);
      if (nextDuration < snap - 1e-8 || nextDuration > 16 + 1e-8 || nextStart < start - 1e-8 || nextStart + nextDuration > newEnd + 1e-8) return null;

      const sourceNotes = clip.notes ?? track.notes;
      const notes = [];
      for (const note of sourceNotes) {
        if (note.start < -1e-8 || note.duration <= 0 || note.start + note.duration > clip.duration + 1e-8) return null;
        const noteStart = quantize(note.start * scale);
        const noteEnd = quantize((note.start + note.duration) * scale);
        const noteDuration = noteEnd - noteStart;
        if (noteStart < -1e-8 || noteDuration < snap - 1e-8 || noteStart + noteDuration > nextDuration + 1e-8) return null;
        notes.push({ ...note, start: noteStart, duration: noteDuration });
      }
      transformed.push({ ...clip, start: nextStart, duration: nextDuration, notes });
    }

    if (transformed.some((clip) => stationary.some((other) => clipsOverlap(clip, other)))) return null;
    if (transformed.some((clip, index) => transformed.some((other, otherIndex) => index !== otherIndex && clipsOverlap(clip, other)))) return null;

    if (!firstClipId) {
      firstTrackId = track.id;
      firstClipId = transformed[0].id;
    }
    plans.push({ trackId: track.id, clips: [...stationary, ...transformed].sort((a, b) => a.start - b.start) });
  }

  if (plans.length === 0) return null;
  const updatedTracks = tracks.map((track) => {
    const plan = plans.find((item) => item.trackId === track.id);
    return plan ? { ...track, clips: plan.clips } : track;
  });
  return { tracks: updatedTracks, firstTrackId, firstClipId };
}
