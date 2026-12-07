#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use sonora_audio_engine::{render_wav, RenderRequest};

#[tauri::command]
fn render_midi_preview(request: RenderRequest) -> Result<Vec<u8>, String> {
    render_wav(request)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![render_midi_preview])
        .run(tauri::generate_context!())
        .expect("error while running SONORA");
}
