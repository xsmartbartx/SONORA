#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use sonora_audio_engine::{render_wav, RenderRequest};
use sonora_audio_engine::realtime::{start_realtime_playback, RealtimePlayback};
use std::sync::Mutex;
use tauri::State;

#[derive(Default)]
struct AudioState(Mutex<Option<RealtimePlayback>>);

#[tauri::command]
fn render_midi_preview(request: RenderRequest) -> Result<Vec<u8>, String> {
    render_wav(request)
}

#[tauri::command]
fn start_realtime_preview(request: RenderRequest, state: State<'_, AudioState>) -> Result<String, String> {
    let playback = start_realtime_playback(request)?;
    let device_name = playback.device_name().to_string();
    let mut active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    *active = Some(playback);
    Ok(device_name)
}

#[tauri::command]
fn realtime_preview_status(state: State<'_, AudioState>) -> Result<bool, String> {
    let mut active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let is_playing = active.as_ref().map(RealtimePlayback::is_playing).unwrap_or(false);
    if !is_playing {
        active.take();
    }
    Ok(is_playing)
}

#[tauri::command]
fn pause_realtime_preview(state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.set_paused(true);
    Ok(())
}

#[tauri::command]
fn resume_realtime_preview(state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.set_paused(false);
    Ok(())
}

#[tauri::command]
fn seek_realtime_preview(position_beats: f64, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.seek_beats(position_beats)
}

#[tauri::command]
fn set_realtime_loop(enabled: bool, start_beats: f64, end_beats: f64, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.set_loop(enabled, start_beats, end_beats)
}

#[tauri::command]
fn update_realtime_automation(track_index: usize, volume_automation: Vec<sonora_audio_engine::RenderAutomationPoint>, pan_automation: Vec<sonora_audio_engine::RenderAutomationPoint>, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.update_automation(track_index, volume_automation, pan_automation)
}

#[tauri::command]
fn update_realtime_track_mix(track_index: usize, volume: f32, pan: f32, muted: bool, solo: bool, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.update_mix(track_index, volume, pan, muted, solo)
}

#[tauri::command]
fn update_realtime_master_volume(volume: f32, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.update_master_volume(volume)
}

#[tauri::command]
fn realtime_preview_peak(state: State<'_, AudioState>) -> Result<f32, String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    Ok(active.as_ref().map(RealtimePlayback::take_peak_level).unwrap_or(0.0))
}

#[tauri::command]
fn realtime_preview_rms(state: State<'_, AudioState>) -> Result<f32, String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    Ok(active.as_ref().map(RealtimePlayback::take_rms_level).unwrap_or(0.0))
}

#[tauri::command]
fn set_realtime_metronome(enabled: bool, state: State<'_, AudioState>) -> Result<(), String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    let playback = active.as_ref().ok_or_else(|| "No active playback session.".to_string())?;
    playback.set_metronome(enabled);
    Ok(())
}

#[tauri::command]
fn realtime_preview_position(state: State<'_, AudioState>) -> Result<f64, String> {
    let active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    Ok(active.as_ref().map(RealtimePlayback::position_beats).unwrap_or(0.0))
}

#[tauri::command]
fn stop_realtime_preview(state: State<'_, AudioState>) -> Result<(), String> {
    let mut active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    active.take();
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(AudioState::default())
        .invoke_handler(tauri::generate_handler![
            render_midi_preview,
            start_realtime_preview,
            stop_realtime_preview,
            pause_realtime_preview,
            resume_realtime_preview,
            seek_realtime_preview,
            realtime_preview_position,
            set_realtime_loop,
            set_realtime_metronome,
            update_realtime_automation,
            update_realtime_track_mix,
            update_realtime_master_volume,
            realtime_preview_peak,
            realtime_preview_rms,
            realtime_preview_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running SONORA");
}
