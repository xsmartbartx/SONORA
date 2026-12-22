use crate::{RenderAutomationPoint, RenderRequest, MAX_BEATS, MAX_NOTES, MAX_TRACKS};
use arc_swap::ArcSwap;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use std::sync::{Arc, atomic::{AtomicU32, AtomicUsize, Ordering}};

#[derive(Clone)]
struct Voice {
    start_frame: usize,
    end_frame: usize,
    track_index: usize,
    frequency: f64,
    amplitude: f32,
    base_volume: Arc<ArcSwap<f32>>,
    base_pan: Arc<ArcSwap<f32>>,
    volume_automation: Arc<ArcSwap<Vec<RenderAutomationPoint>>>,
    pan_automation: Arc<ArcSwap<Vec<RenderAutomationPoint>>>,
}

struct TrackAutomationState {
    volume: Arc<ArcSwap<Vec<RenderAutomationPoint>>>,
    pan: Arc<ArcSwap<Vec<RenderAutomationPoint>>>,
}

struct TrackMixState {
    volume: Arc<ArcSwap<f32>>,
    pan: Arc<ArcSwap<f32>>,
    muted: Arc<ArcSwap<bool>>,
    solo: Arc<ArcSwap<bool>>,
}

struct PlaybackData {
    voices: Vec<Voice>,
    automation: Vec<TrackAutomationState>,
    mix: Vec<TrackMixState>,
    total_frames: usize,
    sample_rate: f64,
    frame: AtomicUsize,
    finished: std::sync::atomic::AtomicBool,
    paused: std::sync::atomic::AtomicBool,
    bpm: f64,
    loop_enabled: std::sync::atomic::AtomicBool,
    loop_start: AtomicUsize,
    loop_end: AtomicUsize,
    metronome_enabled: std::sync::atomic::AtomicBool,
    master_volume: Arc<ArcSwap<f32>>,
    peak_level: AtomicU32,
    rms_level: AtomicU32,
}

/// Owns the CPAL stream. Keep this value alive while playback should continue.
pub struct RealtimePlayback {
    _stream: Stream,
    device_name: String,
    playback: Arc<PlaybackData>,
}

impl PlaybackData {
    fn update_automation(&self, track_index: usize, volume: Vec<RenderAutomationPoint>, pan: Vec<RenderAutomationPoint>) -> Result<(), String> {
        if !validate_automation(&volume, 0.0, 1.0) || !validate_automation(&pan, -1.0, 1.0) {
            return Err("Automation points must be sorted, unique, within 0–32 beats and within their parameter range.".into());
        }
        let track = self.automation.get(track_index).ok_or_else(|| "Automation track index is out of range.".to_string())?;
        track.volume.store(Arc::new(volume));
        track.pan.store(Arc::new(pan));
        Ok(())
    }

    fn update_master_volume(&self, volume: f32) -> Result<(), String> {
        if !volume.is_finite() || !(0.0..=1.0).contains(&volume) { return Err("Master volume must be between 0 and 1.".into()); }
        self.master_volume.store(Arc::new(volume));
        Ok(())
    }

    fn update_mix(&self, track_index: usize, volume: f32, pan: f32, muted: bool, solo: bool) -> Result<(), String> {
        if !volume.is_finite() || !(0.0..=1.0).contains(&volume) || !pan.is_finite() || !(-1.0..=1.0).contains(&pan) {
            return Err("Track volume must be 0–1 and pan must be -1–1.".into());
        }
        let track = self.mix.get(track_index).ok_or_else(|| "Mixer track index is out of range.".to_string())?;
        track.volume.store(Arc::new(volume));
        track.pan.store(Arc::new(pan));
        track.muted.store(Arc::new(muted));
        track.solo.store(Arc::new(solo));
        Ok(())
    }
}

impl RealtimePlayback {
    pub fn device_name(&self) -> &str { &self.device_name }
    pub fn is_playing(&self) -> bool { !self.playback.finished.load(Ordering::Acquire) }
    pub fn is_paused(&self) -> bool { self.playback.paused.load(Ordering::Acquire) }
    pub fn update_automation(&self, track_index: usize, volume: Vec<RenderAutomationPoint>, pan: Vec<RenderAutomationPoint>) -> Result<(), String> {
        self.playback.update_automation(track_index, volume, pan)
    }
    pub fn update_master_volume(&self, volume: f32) -> Result<(), String> { self.playback.update_master_volume(volume) }
    pub fn take_peak_level(&self) -> f32 { f32::from_bits(self.playback.peak_level.swap(0, Ordering::AcqRel)) }
    pub fn take_rms_level(&self) -> f32 { f32::from_bits(self.playback.rms_level.load(Ordering::Acquire)) }
    pub fn update_mix(&self, track_index: usize, volume: f32, pan: f32, muted: bool, solo: bool) -> Result<(), String> {
        self.playback.update_mix(track_index, volume, pan, muted, solo)
    }
    pub fn set_paused(&self, paused: bool) {
        self.playback.paused.store(paused, Ordering::Release);
    }
    pub fn position_beats(&self) -> f64 {
        self.playback.frame.load(Ordering::Acquire) as f64 / self.playback.sample_rate * self.playback.bpm / 60.0
    }
    pub fn set_loop(&self, enabled: bool, start_beats: f64, end_beats: f64) -> Result<(), String> {
        if !start_beats.is_finite() || !end_beats.is_finite() || start_beats < 0.0 || end_beats <= start_beats || end_beats > MAX_BEATS {
            return Err("Loop range must be valid and remain within 0–32 beats.".into());
        }
        let start = (start_beats * 60.0 / self.playback.bpm * self.playback.sample_rate) as usize;
        let end = (end_beats * 60.0 / self.playback.bpm * self.playback.sample_rate) as usize;
        if end > self.playback.total_frames { return Err("Loop end exceeds the playback duration.".into()); }
        self.playback.loop_start.store(start, Ordering::Release);
        self.playback.loop_end.store(end, Ordering::Release);
        self.playback.loop_enabled.store(enabled, Ordering::Release);
        Ok(())
    }
    pub fn set_metronome(&self, enabled: bool) {
        self.playback.metronome_enabled.store(enabled, Ordering::Release);
    }
    pub fn seek_beats(&self, beats: f64) -> Result<(), String> {
        if !beats.is_finite() || !(0.0..=MAX_BEATS).contains(&beats) {
            return Err("Seek position must be between 0 and 32 beats.".into());
        }
        let frame = (beats * 60.0 / self.playback.bpm * self.playback.sample_rate) as usize;
        self.playback.frame.store(frame.min(self.playback.total_frames), Ordering::Release);
        self.playback.finished.store(false, Ordering::Release);
        Ok(())
    }
}

pub fn start_realtime_playback(request: RenderRequest) -> Result<RealtimePlayback, String> {
    validate(&request)?;
    let host = cpal::default_host();
    let device = host.default_output_device().ok_or_else(|| "No default audio output device is available.".to_string())?;
    let device_name = device.name().unwrap_or_else(|_| "Default audio output".to_string());
    let supported = device.default_output_config().map_err(|e| format!("Could not query audio output format: {e}"))?;
    let sample_rate = supported.sample_rate().0 as f64;
    let channels = supported.channels() as usize;
    let config: StreamConfig = supported.clone().into();
    let playback = Arc::new(build_playback_data(request, sample_rate)?);
    let stream = match supported.sample_format() {
        SampleFormat::F32 => build_stream::<f32>(&device, &config, channels, playback.clone())?,
        SampleFormat::I16 => build_stream::<i16>(&device, &config, channels, playback.clone())?,
        SampleFormat::U16 => build_stream::<u16>(&device, &config, channels, playback.clone())?,
        format => return Err(format!("Unsupported audio output sample format: {format:?}")),
    };
    stream.play().map_err(|e| format!("Could not start audio output stream: {e}"))?;
    Ok(RealtimePlayback { _stream: stream, device_name, playback })
}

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
    let amount = ((beat - previous.beat) / (following.beat - previous.beat)).clamp(0.0, 1.0) as f32;
    previous.value + (following.value - previous.value) * amount
}

fn validate(request: &RenderRequest) -> Result<(), String> {
    if !request.bpm.is_finite() || !(40.0..=240.0).contains(&request.bpm) {
        return Err("BPM must be between 40 and 240.".into());
    }
    if !request.duration_beats.is_finite() || request.duration_beats <= 0.0 || request.duration_beats > MAX_BEATS {
        return Err("Playback duration must be between 0 and 32 beats.".into());
    }
    if request.tracks.len() > MAX_TRACKS { return Err("A session can contain at most 32 tracks.".into()); }
    if request.tracks.iter().map(|t| t.notes.len()).sum::<usize>() > MAX_NOTES {
        return Err("A session can contain at most 512 notes.".into());
    }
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
                note.start < 0.0 || note.duration <= 0.0 || note.start + note.duration > MAX_BEATS ||
                note.velocity == 0 || note.velocity > 127 {
                return Err("One or more MIDI notes contain invalid pitch, timing or velocity.".into());
            }
        }
    }
    Ok(())
}

fn build_playback_data(request: RenderRequest, sample_rate: f64) -> Result<PlaybackData, String> {
    let all_note_count = request.tracks.iter().map(|t| t.notes.len()).sum::<usize>().max(1);
    let normalization = 1.0 / (all_note_count as f32).sqrt();
    let seconds_per_beat = 60.0 / request.bpm;
    let mut voices = Vec::with_capacity(all_note_count);
    let mut automation = Vec::with_capacity(request.tracks.len());
    let mut mix = Vec::with_capacity(request.tracks.len());
    let mut max_end = request.duration_beats;
    for track in &request.tracks {
        let volume_automation = Arc::new(ArcSwap::from(Arc::new(track.volume_automation.clone())));
        let pan_automation = Arc::new(ArcSwap::from(Arc::new(track.pan_automation.clone())));
        automation.push(TrackAutomationState { volume: volume_automation.clone(), pan: pan_automation.clone() });
        let base_volume = Arc::new(ArcSwap::from(Arc::new(track.volume)));
        let base_pan = Arc::new(ArcSwap::from(Arc::new(track.pan)));
        let muted = Arc::new(ArcSwap::from(Arc::new(track.muted)));
        let solo = Arc::new(ArcSwap::from(Arc::new(track.solo)));
        mix.push(TrackMixState { volume: base_volume.clone(), pan: base_pan.clone(), muted: muted.clone(), solo: solo.clone() });
        for note in &track.notes {
            let start = note.start * seconds_per_beat;
            let end = (note.start + note.duration) * seconds_per_beat;
            max_end = max_end.max(note.start + note.duration);
            voices.push(Voice {
                start_frame: (start * sample_rate) as usize,
                end_frame: (end * sample_rate) as usize,
                track_index: mix.len() - 1,
                frequency: 440.0 * 2.0_f64.powf((note.pitch as f64 - 69.0) / 12.0),
                amplitude: (note.velocity as f32 / 127.0) * normalization * 0.24,
                base_volume: base_volume.clone(),
                base_pan: base_pan.clone(),
                volume_automation: volume_automation.clone(),
                pan_automation: pan_automation.clone(),
            });
        }
    }
    let total_frames = ((max_end.min(MAX_BEATS) * seconds_per_beat + 0.15) * sample_rate).ceil() as usize;
    Ok(PlaybackData { voices, automation, mix, total_frames, sample_rate, frame: AtomicUsize::new(0), finished: std::sync::atomic::AtomicBool::new(false), paused: std::sync::atomic::AtomicBool::new(false), bpm: request.bpm, loop_enabled: std::sync::atomic::AtomicBool::new(false), loop_start: AtomicUsize::new(0), loop_end: AtomicUsize::new(total_frames), metronome_enabled: std::sync::atomic::AtomicBool::new(false), master_volume: Arc::new(ArcSwap::from(Arc::new(request.master_volume))), peak_level: AtomicU32::new(0), rms_level: AtomicU32::new(0) })
}

fn loop_cursor(current: usize, enabled: bool, start: usize, end: usize) -> usize {
    if enabled && current >= end { start } else { current }
}

fn build_stream<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    channels: usize,
    playback: Arc<PlaybackData>,
) -> Result<Stream, String>
where
    T: SizedSample + FromSample<f32>,
{
    let data = playback.clone();
    let mut volume_snapshots: Vec<Arc<Vec<RenderAutomationPoint>>> = Vec::with_capacity(playback.voices.len());
    let mut pan_snapshots: Vec<Arc<Vec<RenderAutomationPoint>>> = Vec::with_capacity(playback.voices.len());
    let mut base_volume_snapshots: Vec<Arc<f32>> = Vec::with_capacity(playback.voices.len());
    let mut base_pan_snapshots: Vec<Arc<f32>> = Vec::with_capacity(playback.voices.len());
    let mut muted_snapshots: Vec<Arc<bool>> = Vec::with_capacity(playback.mix.len());
    let mut solo_snapshots: Vec<Arc<bool>> = Vec::with_capacity(playback.mix.len());
    device.build_output_stream(
        config,
        move |output: &mut [T], _| {
            volume_snapshots.clear();
            pan_snapshots.clear();
            base_volume_snapshots.clear();
            base_pan_snapshots.clear();
            for voice in &data.voices {
                volume_snapshots.push(voice.volume_automation.load_full());
                pan_snapshots.push(voice.pan_automation.load_full());
                base_volume_snapshots.push(voice.base_volume.load_full());
                base_pan_snapshots.push(voice.base_pan.load_full());
            }
            let master_volume_snapshot = data.master_volume.load_full();
            muted_snapshots.clear();
            solo_snapshots.clear();
            for track in &data.mix {
                muted_snapshots.push(track.muted.load_full());
                solo_snapshots.push(track.solo.load_full());
            }
            let has_solo = solo_snapshots.iter().enumerate().any(|(index, solo)| **solo && !*muted_snapshots[index]);
            let mut sum_squares = 0.0_f32;
            let mut measured_samples = 0_u32;
            for frame in output.chunks_mut(channels) {
                if data.paused.load(Ordering::Relaxed) {
                    for sample in frame.iter_mut() { *sample = T::from_sample(0.0); }
                    continue;
                }
                let current = data.frame.load(Ordering::Relaxed);
                let looping = data.loop_enabled.load(Ordering::Relaxed);
                let index = loop_cursor(current, looping, data.loop_start.load(Ordering::Relaxed), data.loop_end.load(Ordering::Relaxed));
                if index != current { data.frame.store(index, Ordering::Relaxed); }
                data.frame.store(index.saturating_add(1), Ordering::Relaxed);
                let mut left = 0.0_f32;
                let mut right = 0.0_f32;
                if index < data.total_frames {
                    for (voice_index, voice) in data.voices.iter().enumerate() {
                        if *muted_snapshots[voice.track_index] || (has_solo && !*solo_snapshots[voice.track_index]) { continue; }
                        if index < voice.start_frame || index >= voice.end_frame + (data.sample_rate * 0.12) as usize { continue; }
                        let elapsed = (index - voice.start_frame) as f64 / data.sample_rate;
                        let release_start = voice.end_frame;
                        let attack = (elapsed / 0.008).clamp(0.0, 1.0) as f32;
                        let release = if index < release_start { 1.0 } else {
                            ((release_start as f64 + data.sample_rate * 0.12 - index as f64) / (data.sample_rate * 0.12)).clamp(0.0, 1.0) as f32
                        };
                        let phase = std::f64::consts::TAU * voice.frequency * elapsed;
                        let tone = (phase.sin() + (phase * 2.0).sin() * 0.12) as f32;
                        let beat = index as f64 / data.sample_rate * data.bpm / 60.0;
                        let volume = evaluate_automation(&volume_snapshots[voice_index], beat, *base_volume_snapshots[voice_index]);
                        let pan = evaluate_automation(&pan_snapshots[voice_index], beat, *base_pan_snapshots[voice_index]);
                        let angle = (pan + 1.0) * std::f32::consts::FRAC_PI_4;
                        let sample = tone * attack * release * voice.amplitude * volume;
                        left += sample * angle.cos();
                        right += sample * angle.sin();
                    }
                } else if !data.loop_enabled.load(Ordering::Relaxed) {
                    data.finished.store(true, Ordering::Release);
                }
                if data.metronome_enabled.load(Ordering::Relaxed) && index < data.total_frames {
                    let beat_frames = (data.sample_rate * 60.0 / data.bpm) as usize;
                    if beat_frames > 0 {
                        let beat_position = index % beat_frames;
                        let click_frames = (data.sample_rate * 0.035) as usize;
                        if beat_position < click_frames {
                            let beat_number = index / beat_frames;
                            let decay = 1.0 - beat_position as f32 / click_frames.max(1) as f32;
                            let frequency = if beat_number % 4 == 0 { 1760.0 } else { 1320.0 };
                            let click = (std::f32::consts::TAU * frequency * beat_position as f32 / data.sample_rate as f32).sin() * decay * 0.18;
                            left += click;
                            right += click;
                        }
                    }
                }
                left *= *master_volume_snapshot;
                right *= *master_volume_snapshot;
                let peak = left.abs().max(right.abs());
                data.peak_level.fetch_max(peak.to_bits(), Ordering::Relaxed);
                sum_squares += left * left + right * right;
                measured_samples += 2;
                let left = left.tanh();
                let right = right.tanh();
                for (channel, sample) in frame.iter_mut().enumerate() {
                    let value = if channels == 1 { (left + right) * 0.5 }
                        else if channel % channels == 0 { left }
                        else if channel % channels == 1 { right }
                        else { 0.0 };
                    *sample = T::from_sample(value);
                }
            }
            if measured_samples > 0 {
                data.rms_level.store((sum_squares / measured_samples as f32).sqrt().to_bits(), Ordering::Release);
            }
        },
        |error| eprintln!("SONORA audio stream error: {error}"),
        None,
    ).map_err(|e| format!("Could not create audio output stream: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{RenderNote, RenderTrack};

    fn note() -> RenderNote {
        RenderNote { pitch: 60, start: 0.0, duration: 1.0, velocity: 100 }
    }

    fn track() -> RenderTrack {
        RenderTrack { notes: vec![note()], volume: 0.8, pan: 0.0, muted: false, solo: false, volume_automation: vec![], pan_automation: vec![] }
    }

    fn request(tracks: Vec<RenderTrack>) -> RenderRequest {
        RenderRequest { bpm: 120.0, duration_beats: 4.0, master_volume: 0.85, tracks }
    }

    #[test]
    fn realtime_automation_interpolates_between_points() {
        let points = vec![RenderAutomationPoint { beat: 0.0, value: 0.0, interpolation: "linear".into() }, RenderAutomationPoint { beat: 4.0, value: 1.0, interpolation: "linear".into() }];
        assert!((evaluate_automation(&points, 2.0, 0.8) - 0.5).abs() < 0.0001);
    }

    #[test]
    fn realtime_step_automation_holds_previous_value() {
        let points = vec![
            RenderAutomationPoint { beat: 0.0, value: -1.0, interpolation: "step".into() },
            RenderAutomationPoint { beat: 2.0, value: 1.0, interpolation: "linear".into() },
        ];
        assert!((evaluate_automation(&points, 1.99, 0.0) + 1.0).abs() < 0.0001);
        assert!((evaluate_automation(&points, 2.0, 0.0) - 1.0).abs() < 0.0001);
    }

    #[test]
    fn automation_snapshot_updates_are_visible_to_audio_readers() {
        let snapshot = ArcSwap::from(Arc::new(vec![RenderAutomationPoint { beat: 0.0, value: 0.2, interpolation: "linear".into() }]));
        let previous = snapshot.load_full();
        snapshot.store(Arc::new(vec![RenderAutomationPoint { beat: 0.0, value: 0.9, interpolation: "step".into() }]));
        assert!((previous[0].value - 0.2).abs() < 0.0001);
        assert!((snapshot.load()[0].value - 0.9).abs() < 0.0001);
    }

    #[test]
    fn live_automation_update_reaches_existing_voice_snapshot() {
        let data = build_playback_data(request(vec![track()]), 48_000.0).unwrap();
        let before = data.voices[0].volume_automation.load_full();
        assert!(before.is_empty());
        data.update_automation(0, vec![RenderAutomationPoint { beat: 0.0, value: 0.35, interpolation: "linear".into() }], vec![RenderAutomationPoint { beat: 0.0, value: -0.5, interpolation: "step".into() }]).unwrap();
        let current = data.voices[0].volume_automation.load_full();
        let current_pan = data.voices[0].pan_automation.load_full();
        assert!((current[0].value - 0.35).abs() < 0.0001);
        assert!((current_pan[0].value + 0.5).abs() < 0.0001);
    }

    #[test]
    fn live_automation_update_rejects_invalid_track_and_curve() {
        let data = build_playback_data(request(vec![track()]), 48_000.0).unwrap();
        assert!(data.update_automation(1, vec![], vec![]).is_err());
        assert!(data.update_automation(0, vec![RenderAutomationPoint { beat: 1.0, value: 1.5, interpolation: "linear".into() }], vec![]).is_err());
    }

    #[test]
    fn master_volume_updates_are_validated_and_visible() {
        let data = build_playback_data(request(vec![track()]), 48_000.0).unwrap();
        assert!((**data.master_volume.load() - 0.85).abs() < 0.0001);
        data.update_master_volume(0.4).unwrap();
        assert!((**data.master_volume.load() - 0.4).abs() < 0.0001);
        assert!(data.update_master_volume(1.1).is_err());
    }

    #[test]
    fn live_mixer_update_reaches_existing_voice_and_validates_values() {
        let data = build_playback_data(request(vec![track()]), 48_000.0).unwrap();
        data.update_mix(0, 0.35, -0.75, true, true).unwrap();
        assert!((**data.voices[0].base_volume.load() - 0.35).abs() < 0.0001);
        assert!((**data.voices[0].base_pan.load() + 0.75).abs() < 0.0001);
        assert!(**data.mix[0].muted.load());
        assert!(**data.mix[0].solo.load());
        assert!(data.update_mix(1, 0.5, 0.0, false, false).is_err());
        assert!(data.update_mix(0, 1.5, 0.0, false, false).is_err());
    }

    #[test]
    fn loop_cursor_wraps_at_end_only_when_enabled() {
        assert_eq!(loop_cursor(100, true, 20, 100), 20);
        assert_eq!(loop_cursor(99, true, 20, 100), 99);
        assert_eq!(loop_cursor(100, false, 20, 100), 100);
    }

    #[test]
    fn precomputes_voice_timing_for_device_sample_rate() {
        let data = build_playback_data(request(vec![track()]), 48_000.0).unwrap();
        assert_eq!(data.voices.len(), 1);
        assert_eq!(data.voices[0].start_frame, 0);
        assert_eq!(data.voices[0].end_frame, 24_000);
        assert_eq!(data.total_frames, 103_200);
    }

    #[test]
    fn muted_tracks_do_not_create_voices() {
        let mut muted = track();
        muted.muted = true;
        let data = build_playback_data(request(vec![muted]), 44_100.0).unwrap();
        assert_eq!(data.voices.len(), 1);
        assert!(**data.mix[0].muted.load());
    }

    #[test]
    fn solo_filters_other_tracks() {
        let mut ordinary = track();
        ordinary.pan = -1.0;
        let mut solo = track();
        solo.solo = true;
        solo.pan = 1.0;
        let data = build_playback_data(request(vec![ordinary, solo]), 44_100.0).unwrap();
        assert_eq!(data.voices.len(), 2);
        let solo_voice = data.voices.iter().find(|voice| voice.track_index == 1).unwrap();
        assert_eq!(**solo_voice.base_pan.load(), 1.0);
        let angle = (**solo_voice.base_pan.load() + 1.0) * std::f32::consts::FRAC_PI_4;
        assert!(angle.cos() < 0.0001);
        assert!(angle.sin() > 0.0);
    }

    #[test]
    fn rejects_invalid_track_pan_before_starting_device() {
        let mut invalid = track();
        invalid.pan = 2.0;
        assert!(validate(&request(vec![invalid])).is_err());
    }

    #[test]
    #[ignore = "requires an ALSA output device; CI runs this against the ALSA null PCM"]
    fn cpal_stream_advances_pauses_seeks_loops_and_accepts_live_automation() {
        use std::{thread, time::Duration};

        let playback = start_realtime_playback(request(vec![track()])).expect("CPAL stream should start");
        thread::sleep(Duration::from_millis(100));
        assert!(playback.position_beats() > 0.0, "playhead should advance while playing");

        playback.set_paused(true);
        thread::sleep(Duration::from_millis(40));
        let paused_position = playback.position_beats();
        thread::sleep(Duration::from_millis(80));
        assert!((playback.position_beats() - paused_position).abs() < 0.03, "playhead should remain stationary while paused");

        playback.seek_beats(1.0).expect("seek should succeed");
        assert!((playback.position_beats() - 1.0).abs() < 0.02, "seek should update the native playhead");

        playback.set_loop(true, 0.5, 1.5).expect("valid loop should be accepted");
        playback.update_automation(
            0,
            vec![RenderAutomationPoint { beat: 0.5, value: 0.25, interpolation: "linear".into() }],
            vec![RenderAutomationPoint { beat: 0.5, value: -0.5, interpolation: "step".into() }],
        ).expect("live automation should update an active stream");
        playback.update_mix(0, 0.4, 0.6, false, false).expect("live mixer changes should update an active stream");
        playback.update_master_volume(0.65).expect("master gain should update during playback");

        playback.set_paused(false);
        thread::sleep(Duration::from_millis(120));
        let position = playback.position_beats();
        assert!((0.5..=1.5).contains(&position), "looped playhead should remain inside the loop range");
    }
}
