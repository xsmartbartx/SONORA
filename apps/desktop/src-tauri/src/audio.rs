use hound::{SampleFormat, WavSpec, WavWriter};
use serde::Deserialize;
use std::io::Cursor;

const SAMPLE_RATE: u32 = 44_100;
const MAX_NOTES: usize = 4_096;
const MAX_BEATS: f64 = 128.0;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderNote { pub pitch: u8, pub start: f64, pub duration: f64, pub velocity: u8 }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderRequest { pub bpm: f64, pub duration_beats: f64, pub notes: Vec<RenderNote> }

/// Offline stereo synthesizer for MIDI note previews. This is not a real-time device engine.
pub fn render_wav(request: RenderRequest) -> Result<Vec<u8>, String> {
    if !request.bpm.is_finite() || !(40.0..=240.0).contains(&request.bpm) {
        return Err("BPM must be between 40 and 240.".into());
    }
    if !request.duration_beats.is_finite() || request.duration_beats <= 0.0 || request.duration_beats > MAX_BEATS {
        return Err("Preview duration must be between 0 and 128 beats.".into());
    }
    if request.notes.len() > MAX_NOTES { return Err("A preview can contain at most 4096 notes.".into()); }
    for note in &request.notes {
        if !note.start.is_finite() || !note.duration.is_finite() || note.start < 0.0 ||
            note.duration <= 0.0 || note.start + note.duration > MAX_BEATS || note.velocity == 0 {
            return Err("One or more MIDI notes contain invalid timing or velocity.".into());
        }
    }

    let max_end = request.notes.iter().map(|n| n.start + n.duration).fold(0.0_f64, f64::max);
    let beats = request.duration_beats.max(max_end).min(MAX_BEATS);
    let seconds_per_beat = 60.0 / request.bpm;
    let frames = (beats * seconds_per_beat * SAMPLE_RATE as f64).ceil() as usize;
    let spec = WavSpec { channels: 2, sample_rate: SAMPLE_RATE, bits_per_sample: 16, sample_format: SampleFormat::Int };
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut writer = WavWriter::new(&mut cursor, spec).map_err(|e| format!("Could not create WAV writer: {e}"))?;
        let normalization = 1.0 / (request.notes.len().max(1) as f32).sqrt();
        for frame in 0..frames {
            let time = frame as f64 / SAMPLE_RATE as f64;
            let mut mixed = 0.0_f32;
            for note in &request.notes {
                let start = note.start * seconds_per_beat;
                let end = (note.start + note.duration) * seconds_per_beat;
                if time < start || time >= end + 0.12 { continue; }
                let elapsed = time - start;
                let attack = (elapsed / 0.008).clamp(0.0, 1.0) as f32;
                let release = ((end + 0.12 - time) / 0.12).clamp(0.0, 1.0) as f32;
                let envelope = attack * if time <= end { 1.0 } else { release };
                let frequency = 440.0_f64 * 2.0_f64.powf((note.pitch as f64 - 69.0) / 12.0);
                let phase = std::f64::consts::TAU * frequency * elapsed;
                let tone = phase.sin() as f32 + (phase * 2.0).sin() as f32 * 0.12;
                mixed += tone * envelope * (note.velocity as f32 / 127.0) * normalization * 0.72;
            }
            let sample = (mixed.tanh() * i16::MAX as f32) as i16;
            writer.write_sample(sample).map_err(|e| format!("WAV write failed: {e}"))?;
            writer.write_sample(sample).map_err(|e| format!("WAV write failed: {e}"))?;
        }
        writer.finalize().map_err(|e| format!("WAV finalization failed: {e}"))?;
    }
    Ok(cursor.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn renders_a_valid_stereo_pcm_wav() {
        let wav = render_wav(RenderRequest { bpm: 120.0, duration_beats: 1.0,
            notes: vec![RenderNote { pitch: 60, start: 0.0, duration: 0.8, velocity: 100 }] }).unwrap();
        assert!(wav.starts_with(b"RIFF"));
        assert!(wav.windows(4).any(|part| part == b"WAVE"));
        assert!(wav.len() > 44);
        assert!(wav[44..].iter().any(|byte| *byte != 0));
    }
    #[test]
    fn rejects_invalid_tempo() {
        assert!(render_wav(RenderRequest { bpm: 0.0, duration_beats: 1.0, notes: vec![] }).is_err());
    }
}
