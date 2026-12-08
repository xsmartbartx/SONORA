import type { SonoraProject, Track } from './types';
import { expandTrackNotes } from './arrangement';

const PPQ = 480;

function variableLength(input: number): number[] {
  if (!Number.isSafeInteger(input) || input < 0 || input > 0x0fffffff) {
    throw new RangeError(`Invalid MIDI delta-time: ${input}`);
  }
  let value = input;
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

const utf8 = (value: string) => Array.from(new TextEncoder().encode(value));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
function chunk(tag: string, data: number[]) { return [...utf8(tag), ...u32(data.length), ...data]; }
function metaText(type: number, value: string) {
  const bytes = utf8(value);
  return [0xff, type, ...variableLength(bytes.length), ...bytes];
}
function makeTrack(data: number[]) { return chunk('MTrk', [...data, 0x00, 0xff, 0x2f, 0x00]); }

function encodeInstrumentTrack(track: Track, channel: number): number[] {
  const events: { tick: number; bytes: number[]; order: number }[] = [
    { tick: 0, bytes: metaText(0x03, track.name), order: -2 },
    { tick: 0, bytes: [0xff, 0x21, 0x01, channel], order: -1 },
  ];
  for (const note of expandTrackNotes(track)) {
    const pitch = Math.max(0, Math.min(127, Math.round(note.pitch)));
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity)));
    const start = Math.max(0, Math.round(note.start * PPQ));
    const duration = Math.max(1, Math.round(note.duration * PPQ));
    const end = start + duration;
    if (!Number.isSafeInteger(end) || end > 0x0fffffff) throw new RangeError('MIDI note exceeds supported timeline.');
    events.push({ tick: start, bytes: [0x90 | channel, pitch, velocity], order: 1 });
    events.push({ tick: end, bytes: [0x80 | channel, pitch, 0], order: 0 });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let previous = 0;
  for (const event of events) {
    body.push(...variableLength(event.tick - previous), ...event.bytes);
    previous = event.tick;
  }
  return makeTrack(body);
}

export function encodeMidi(project: SonoraProject): Uint8Array {
  const bpm = Number.isFinite(project.bpm) ? Math.max(20, Math.min(300, project.bpm)) : 120;
  const microsPerQuarter = Math.round(60_000_000 / bpm);
  const conductor = makeTrack([
    ...metaText(0x03, 'SONORA Conductor'),
    0x00, 0xff, 0x51, 0x03,
    (microsPerQuarter >>> 16) & 255,
    (microsPerQuarter >>> 8) & 255,
    microsPerQuarter & 255,
  ]);
  const instruments = project.tracks.filter(track => track.kind === 'instrument');
  const tracks = [conductor, ...instruments.map((track, index) => encodeInstrumentTrack(track, index % 16))];
  const header = chunk('MThd', [...u16(1), ...u16(tracks.length), ...u16(PPQ)]);
  return new Uint8Array([...header, ...tracks.flat()]);
}
