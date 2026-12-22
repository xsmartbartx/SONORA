use hound::{SampleFormat, WavSpec, WavWriter};
use serde::Deserialize;
use std::io::Cursor;

#[cfg(feature = "realtime")]
pub mod realtime;

const SAMPLE_RATE: u32 = 44_100;
const MAX_NOTES: usize = 512;
const MAX_TRACKS: usize = 32;
const MAX_BEATS: f64 = 32.0;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderNote { pub pitch: u8, pub start: f64, pub duration: f64, pub velocity: u8 }

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderAutomationPoint {
    pub beat: f64,
    pub value: f32,
    #[serde(default = "default_interpolation")]
    pub interpolation: String,
}

fn default_interpolation() -> String { "linear".into() }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderTrack {
    pub notes: Vec<RenderNote>,
    #[serde(default = "default_volume")]
    pub volume: f32,
    #[serde(default)]
    pub pan: f32,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub solo: bool,
    #[serde(default)]
    pub volume_automation: Vec<RenderAutomationPoint>,
    #[serde(default)]
    pub pan_automation: Vec<RenderAutomationPoint>,
}
fn default_volume() -> f32 { 0.8 }

fn validate_automation(points: &[RenderAutomationPoint], min: f32, max: f32) -> bool {
    points.len() <= 256 && points.iter().enumerate().all(|(index, point)| {
        point.beat.is_finite() && (0.0..=MAX_BEATS).contains(&point.beat) &&
        point.value.is_finite() && (min..=max).contains(&point.value) &&
        (point.interpolation == "linear" || point.interpolation == "step") &&
        (index == 0 || points[index - 1].beat < point.beat)
    })
}

fn evaluate_automation(points: &[RenderAutomationPoint], beat: f64, fallback: f32) -> f32 {
    if points.is_empty() || beat < points[0].beat { return fallback; }
    let next = points.partition_point(|point| point.beat <= beat);
    let previous = &points[next - 1];
    if next >= points.len() { return previous.value; }
    let following = &points[next];
    if previous.interpolation == "step" { return previous.value; }
    let span = following.beat - previous.beat;
    if span <= f64::EPSILON { return following.value; }
    let amount = ((beat - previous.beat) / span).clamp(0.0, 1.0) as f32;
    previous.value + (following.value - previous.value) * amount
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderRequest { pub bpm: f64, pub duration_beats: f64, #[serde(default = "default_master_volume")] pub master_volume: f32, pub tracks: Vec<RenderTrack> }
fn default_master_volume() -> f32 { 0.85 }

/// Offline stereo renderer with per-track gain, equal-power pan, mute and solo.
pub fn render_wav(request: RenderRequest) -> Result<Vec<u8>, String> {
    if !request.bpm.is_finite() || !(40.0..=240.0).contains(&request.bpm) {
        return Err("BPM must be between 40 and 240.".into());
    }
    if !request.duration_beats.is_finite() || request.duration_beats <= 0.0 || request.duration_beats > MAX_BEATS {
        return Err("Preview duration must be between 0 and 32 beats.".into());
    }
    if !request.master_volume.is_finite() || !(0.0..=1.0).contains(&request.master_volume) { return Err("Master volume must be between 0 and 1.".into()); }
    if request.tracks.len() > MAX_TRACKS { return Err("A session can contain at most 32 rendered tracks.".into()); }
    let total_notes = request.tracks.iter().map(|track| track.notes.len()).sum::<usize>();
    if total_notes > MAX_NOTES { return Err("A session can contain at most 512 notes.".into()); }
    for track in &request.tracks {
        if !track.volume.is_finite() || !(0.0..=1.0).contains(&track.volume) ||
            !track.pan.is_finite() || !(-1.0..=1.0).contains(&track.pan) {
            return Err("Track volume must be 0–1 and pan must be -1–1.".into());
        }
        if !validate_automation(&track.volume_automation, 0.0, 1.0) ||
            !validate_automation(&track.pan_automation, -1.0, 1.0) {
            return Err("Automation points must be sorted, unique, within 0–32 beats and within their parameter range.".into());
        }
        for note in &track.notes {
            if note.pitch > 127 || !note.start.is_finite() || !note.duration.is_finite() ||
                note.start < 0.0 || note.duration <= 0.0 || note.start + note.duration > MAX_BEATS || note.velocity == 0 || note.velocity > 127 {
                return Err("One or more MIDI notes contain invalid pitch, timing or velocity.".into());
            }
        }
    }

    let has_solo = request.tracks.iter().any(|track| track.solo && !track.muted);
    let max_end = request.tracks.iter()
        .filter(|track| !track.muted && (!has_solo || track.solo))
        .flat_map(|track| track.notes.iter().map(|note| note.start + note.duration))
        .fold(0.0_f64, f64::max);
    let beats = request.duration_beats.max(max_end).min(MAX_BEATS);
    let seconds_per_beat = 60.0 / request.bpm;
    let frames = (beats * seconds_per_beat * SAMPLE_RATE as f64).ceil() as usize;
    let spec = WavSpec { channels: 2, sample_rate: SAMPLE_RATE, bits_per_sample: 16, sample_format: SampleFormat::Int };
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut writer = WavWriter::new(&mut cursor, spec).map_err(|e| format!("Could not create WAV writer: {e}"))?;
        let active_note_count = request.tracks.iter()
            .filter(|track| !track.muted && (!has_solo || track.solo))
            .map(|track| track.notes.len()).sum::<usize>().max(1);
        let normalization = 1.0 / (active_note_count as f32).sqrt();
        for frame in 0..frames {
            let time = frame as f64 / SAMPLE_RATE as f64;
            let mut left = 0.0_f32;
            let mut right = 0.0_f32;
            for track in request.tracks.iter().filter(|track| !track.muted && (!has_solo || track.solo)) {
                for note in &track.notes {
                    let start = note.start * seconds_per_beat;
                    let end = (note.start + note.duration) * seconds_per_beat;
                    if time < start || time >= end + 0.12 { continue; }
                    let elapsed = time - start;
                    let beat = time / seconds_per_beat;
                    let volume = evaluate_automation(&track.volume_automation, beat, track.volume);
                    let pan = evaluate_automation(&track.pan_automation, beat, track.pan);
                    let angle = (pan + 1.0) * std::f32::consts::FRAC_PI_4;
                    let left_gain = angle.cos() * volume;
                    let right_gain = angle.sin() * volume;
                    let attack = (elapsed / 0.008).clamp(0.0, 1.0) as f32;
                    let release = ((end + 0.12 - time) / 0.12).clamp(0.0, 1.0) as f32;
                    let envelope = attack * if time <= end { 1.0 } else { release };
                    let frequency = 440.0_f64 * 2.0_f64.powf((note.pitch as f64 - 69.0) / 12.0);
                    let phase = std::f64::consts::TAU * frequency * elapsed;
                    let tone = phase.sin() as f32 + (phase * 2.0).sin() as f32 * 0.12;
                    let sample = tone * envelope * (note.velocity as f32 / 127.0) * normalization * 0.72;
                    left += sample * left_gain;
                    right += sample * right_gain;
                }
            }
            left *= request.master_volume;
            right *= request.master_volume;
            let left_sample = (left.tanh() * i16::MAX as f32) as i16;
            let right_sample = (right.tanh() * i16::MAX as f32) as i16;
            writer.write_sample(left_sample).map_err(|e| format!("WAV write failed: {e}"))?;
            writer.write_sample(right_sample).map_err(|e| format!("WAV write failed: {e}"))?;
        }
        writer.finalize().map_err(|e| format!("WAV finalization failed: {e}"))?;
    }
    Ok(cursor.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn note() -> RenderNote { RenderNote { pitch: 60, start: 0.0, duration: 0.8, velocity: 100 } }
    fn track() -> RenderTrack { RenderTrack { notes: vec![note()], volume: 1.0, pan: 0.0, muted: false, solo: false, volume_automation: vec![], pan_automation: vec![] } }
    fn request(tracks: Vec<RenderTrack>) -> RenderRequest { RenderRequest { bpm: 120.0, duration_beats: 1.0, master_volume: 0.85, tracks } }
    fn samples(wav: Vec<u8>) -> Vec<i16> {
        let mut reader = hound::WavReader::new(Cursor::new(wav)).unwrap();
        reader.samples::<i16>().map(Result::unwrap).collect()
    }

    #[test]
    fn automation_interpolates_and_holds_last_value() {
        let points = vec![RenderAutomationPoint { beat: 2.0, value: 0.2, interpolation: "linear".into() }, RenderAutomationPoint { beat: 6.0, value: 0.8, interpolation: "linear".into() }];
        assert!((evaluate_automation(&points, 1.0, 1.0) - 1.0).abs() < 0.0001);
        assert!((evaluate_automation(&points, 4.0, 1.0) - 0.5).abs() < 0.0001);
        assert!((evaluate_automation(&points, 8.0, 1.0) - 0.8).abs() < 0.0001);
    }

    #[test]
    fn step_automation_holds_previous_value_until_next_point() {
        let points = vec![
            RenderAutomationPoint { beat: 0.0, value: 0.2, interpolation: "step".into() },
            RenderAutomationPoint { beat: 4.0, value: 0.9, interpolation: "linear".into() },
        ];
        assert!((evaluate_automation(&points, 3.99, 1.0) - 0.2).abs() < 0.0001);
        assert!((evaluate_automation(&points, 4.0, 1.0) - 0.9).abs() < 0.0001);
    }

    #[test]
    fn rejects_unsorted_or_out_of_range_automation() {
        let mut invalid = track();
        invalid.volume_automation = vec![RenderAutomationPoint { beat: 4.0, value: 0.5, interpolation: "linear".into() }, RenderAutomationPoint { beat: 2.0, value: 0.8, interpolation: "linear".into() }];
        assert!(render_wav(request(vec![invalid])).is_err());
        let mut invalid_pan = track();
        invalid_pan.pan_automation = vec![RenderAutomationPoint { beat: 1.0, value: 2.0, interpolation: "linear".into() }];
        assert!(render_wav(request(vec![invalid_pan])).is_err());
    }

    #[test]
    fn renders_a_valid_stereo_pcm_wav() {
        let wav = render_wav(request(vec![track()])).unwrap();
        assert!(wav.starts_with(b"RIFF"));
        assert!(wav.windows(4).any(|part| part == b"WAVE"));
        assert!(wav.len() > 44);
        assert!(wav[44..].iter().any(|byte| *byte != 0));
    }
    #[test]
    fn rejects_invalid_tempo() {
        assert!(render_wav(RenderRequest { bpm: 0.0, duration_beats: 1.0, master_volume: 0.85, tracks: vec![] }).is_err());
    }
    #[test]
    fn volume_automation_changes_rendered_signal_over_time() {
        let mut automated = track();
        automated.volume_automation = vec![
            RenderAutomationPoint { beat: 0.0, value: 0.0, interpolation: "linear".into() },
            RenderAutomationPoint { beat: 0.5, value: 0.0, interpolation: "linear".into() },
            RenderAutomationPoint { beat: 1.0, value: 1.0, interpolation: "linear".into() },
        ];
        let data = samples(render_wav(request(vec![automated])).unwrap());
        assert!(data.chunks_exact(2).take(100).all(|frame| frame[0] == 0 && frame[1] == 0));
        assert!(data.chunks_exact(2).skip(12_000).any(|frame| frame[0] != 0 || frame[1] != 0));
    }

    #[test]
    fn master_volume_controls_offline_output_level() {
        let mut silent = request(vec![track()]);
        silent.master_volume = 0.0;
        assert!(samples(render_wav(silent).unwrap()).iter().all(|sample| *sample == 0));

        let mut reduced = request(vec![track()]);
        reduced.master_volume = 0.35;
        let reduced_peak = samples(render_wav(reduced).unwrap()).iter().map(|sample| sample.unsigned_abs()).max().unwrap();

        let mut normal = request(vec![track()]);
        normal.master_volume = 0.85;
        let normal_peak = samples(render_wav(normal).unwrap()).iter().map(|sample| sample.unsigned_abs()).max().unwrap();
        assert!(reduced_peak < normal_peak);
    }

    #[test]
    fn rejects_invalid_master_volume() {
        let mut invalid = request(vec![track()]);
        invalid.master_volume = 1.01;
        assert!(render_wav(invalid).is_err());
    }

    #[test]
    fn muted_track_renders_silence() {
        let mut muted = track(); muted.muted = true;
        assert!(samples(render_wav(request(vec![muted])).unwrap()).iter().all(|sample| *sample == 0));
    }
    #[test]
    fn hard_pan_routes_signal_to_expected_channel() {
        let mut left = track(); left.pan = -1.0;
        let data = samples(render_wav(request(vec![left])).unwrap());
        assert!(data.chunks_exact(2).any(|frame| frame[0] != 0));
        assert!(data.chunks_exact(2).all(|frame| frame[1] == 0));
    }
    #[test]
    fn solo_excludes_non_solo_tracks() {
        let mut silent = track(); silent.solo = false;
        let mut solo = track(); solo.solo = true; solo.pan = -1.0;
        let data = samples(render_wav(request(vec![silent, solo])).unwrap());
        assert!(data.chunks_exact(2).all(|frame| frame[1] == 0));
        assert!(data.chunks_exact(2).any(|frame| frame[0] != 0));
    }
}
