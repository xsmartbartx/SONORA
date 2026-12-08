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

#[tauri::command]
fn realtime_preview_status(state: State<'_, AudioState>) -> Result<bool, String> {
    let mut active = state.0.lock().map_err(|_| "Audio state lock is unavailable.".to_string())?;
    match active.as_ref() {
        Some(playback) if playback.is_playing() => Ok(true),
        Some(_) => {
            active.take();
            Ok(false)
        }
        None => Ok(false),
    }
}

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
            realtime_preview_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running SONORA");
}
