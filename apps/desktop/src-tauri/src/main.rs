#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;

#[tauri::command]
fn render_midi_preview(request: audio::RenderRequest) -> Result<Vec<u8>, String> {
    audio::render_wav(request)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![render_midi_preview])
        .run(tauri::generate_context!())
        .expect("error while running SONORA");
}
