import type { SonoraProject } from './types';

const PPQ = 480;
function variableLength(value: number): number[] {
  let buffer = value & 0x7f; const bytes: number[] = [];
  while ((value >>= 7) > 0) { buffer <<= 8; buffer |= ((value & 0x7f) | 0x80); }
  while (true) { bytes.push(buffer & 0xff); if (buffer & 0x80) buffer >>= 8; else break; }
  return bytes;
}
function ascii(value: string) { return [...value].map(c => c.charCodeAt(0) & 0x7f); }
function u32(n: number) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
function u16(n: number) { return [(n >>> 8) & 255, n & 255]; }
function chunk(tag: string, data: number[]) { return [...ascii(tag), ...u32(data.length), ...data]; }

export function encodeMidi(project: SonoraProject): Uint8Array {
  const tempo = Math.round(60_000_000 / Math.max(20, Math.min(300, project.bpm)));
  const tempoEvent = [0x00, 0xff, 0x51, 0x03, (tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255];
  const tracks = project.tracks.filter(t => t.kind === 'instrument').map(track => {
    const events: { tick: number; bytes: number[]; order: number }[] = [];
    events.push({ tick: 0, bytes: [0xff, 0x03, ...variableLength(ascii(track.name).length), ...ascii(track.name)], order: -2 });
    track.notes.forEach(note => {
      const start = Math.max(0, Math.round(note.start * PPQ));
      const end = start + Math.max(1, Math.round(note.duration * PPQ));
      const channel = 0;
      events.push({ tick: start, bytes: [0x90 | channel, note.pitch & 0x7f, Math.max(1, Math.min(127, note.velocity))], order: 1 });
      events.push({ tick: end, bytes: [0x80 | channel, note.pitch & 0x7f, 0], order: 0 });
    });
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = track === project.tracks.find(t => t.kind === 'instrument') ? [...tempoEvent] : [];
    let previous = 0;
    for (const event of events) { body.push(...variableLength(event.tick - previous), ...event.bytes); previous = event.tick; }
    body.push(0x00, 0xff, 0x2f, 0x00);
    return chunk('MTrk', body);
  });
  const header = chunk('MThd', [...u16(1), ...u16(tracks.length), ...u16(PPQ)]);
  return new Uint8Array([...header, ...tracks.flat()]);
}
