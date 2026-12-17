use tauri::{AppHandle, Manager, State};

use freefall_windows_ui_core::providers;
use freefall_windows_ui_core::state::{
    AppConfig, AppNotesStore, AudioDeviceInfo, InputMode, MemoryContents, PermissionsState,
    UiSnapshot,
};

use crate::session_bridge::{self, SharedState};
use crate::{win_cred, win_system};

#[tauri::command]
pub fn get_state(state: State<SharedState>) -> Result<UiSnapshot, String> {
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    Ok(rt.snapshot())
}

#[tauri::command]
pub fn update_config(
    app: AppHandle,
    state: State<SharedState>,
    patch: serde_json::Value,
) -> Result<UiSnapshot, String> {
    let restart_needed = {
        let mut rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        let before_provider = rt.config.provider.clone();
        let before_model = rt.config.model.clone();
        let before_voice_local = rt.config.voice_local;
        let before_lang = rt.config.voice_language.clone();

        let mut merged = serde_json::to_value(&rt.config).map_err(|e| e.to_string())?;
        if let (Some(base), Some(updates)) = (merged.as_object_mut(), patch.as_object()) {
            for (k, v) in updates {
                base.insert(k.clone(), v.clone());
            }
        }
        let next_cfg: AppConfig = serde_json::from_value(merged).map_err(|e| e.to_string())?;
        rt.config = next_cfg;
        rt.overlay.visible = rt.config.show_buddy;
        rt.save_config();

        rt.started_brain.is_some()
            && (rt.config.provider != before_provider
                || rt.config.model != before_model
                || rt.config.voice_local != before_voice_local
                || rt.config.voice_language != before_lang)
    };
    if restart_needed {
        session_bridge::restart_brain(&app, &state);
    }
    session_bridge::emit_snapshot(&app, &state);
    get_state(state)
}

#[tauri::command]
pub fn save_api_key(
    app: AppHandle,
    state: State<SharedState>,
    account: String,
    value: String,
) -> Result<UiSnapshot, String> {
    win_cred::save(&account, &value)?;
    if state
        .lock()
        .is_ok_and(|rt| rt.started_brain.is_some())
    {
        session_bridge::restart_brain(&app, &state);
    }
    session_bridge::emit_snapshot(&app, &state);
    get_state(state)
}

#[tauri::command]
pub fn has_api_key(account: String) -> bool {
    win_cred::has(&account)
}

#[tauri::command]
pub fn delete_api_key(
    app: AppHandle,
    state: State<SharedState>,
    account: String,
) -> Result<UiSnapshot, String> {
    win_cred::delete(&account)?;
    session_bridge::emit_snapshot(&app, &state);
    get_state(state)
}

#[tauri::command]
pub fn check_permissions(app: AppHandle, state: State<SharedState>) -> Result<PermissionsState, String> {
    let perms = win_system::check_permissions();
    if let Ok(mut rt) = state.lock() {
        rt.permissions = perms.clone();
    }
    session_bridge::emit_snapshot(&app, &state);
    Ok(perms)
}

#[tauri::command]
pub fn open_settings_pane(pane: String) -> Result<(), String> {
    win_system::open_settings_pane(&pane)
}

#[tauri::command]
pub fn list_running_apps() -> Vec<String> {
    win_system::list_running_apps()
}

#[tauri::command]
pub fn list_microphones() -> Vec<AudioDeviceInfo> {
    win_system::list_microphones()
}

#[tauri::command]
pub fn list_system_voices() -> Vec<String> {
    win_system::list_system_voices()
}

#[tauri::command]
pub fn check_codex_cli(app: AppHandle, state: State<SharedState>) -> Result<UiSnapshot, String> {
    let sign_in = win_system::check_codex_cli();
    if let Ok(mut rt) = state.lock() {
        rt.chatgpt_sign_in = sign_in;
    }
    session_bridge::emit_snapshot(&app, &state);
    get_state(state)
}

#[tauri::command]
pub fn set_launch_at_login(
    app: AppHandle,
    state: State<SharedState>,
    enabled: bool,
) -> Result<bool, String> {
    let actual = win_system::set_launch_at_login(enabled)?;
    session_bridge::emit_snapshot(&app, &state);
    Ok(actual)
}

#[tauri::command]
pub fn accept_disclosure(app: AppHandle, state: State<SharedState>) -> Result<UiSnapshot, String> {
    {
        let mut rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        let openai_saved = win_cred::has("OPENAI_API_KEY");
        rt.config.accept_disclosure(openai_saved);
        rt.save_config();
    }
    session_bridge::emit_snapshot(&app, &state);
    get_state(state)
}

#[tauri::command]
pub fn complete_onboarding(app: AppHandle, state: State<SharedState>) -> Result<UiSnapshot, String> {
    {
        let mut rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        rt.config.onboarded = true;
        rt.config.onboarding_resume_step = None;
        rt.save_config();
    }
    session_bridge::emit_snapshot(&app, &state);
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.hide();
    }
    crate::show_popover_window(&app);
    get_state(state)
}

#[tauri::command]
pub fn open_window(app: AppHandle, label: String) -> Result<(), String> {
    crate::open_named_window(&app, &label);
    Ok(())
}

#[tauri::command]
pub fn close_window(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn resize_onboarding(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.set_size(tauri::LogicalSize::new(width, height));
    }
    Ok(())
}

#[tauri::command]
pub fn ask_task(app: AppHandle, state: State<SharedState>, text: String) -> Result<(), String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("Request cannot be empty".into());
    }
    session_bridge::run_task_background(app, state.inner().clone(), trimmed, None, false);
    Ok(())
}

#[tauri::command]
pub fn stop_task(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    if let Ok(mut rt) = state.lock() {
        if let Some(flag) = rt.session_stop.take() {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        rt.overlay.confirm = None;
        rt.overlay.label.clear();
        rt.overlay.buddy_state = freefall_windows_ui_core::state::BuddyState::Idle;
    }
    win_system::stop_speaking();
    session_bridge::emit_snapshot(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn run_dry_run(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    session_bridge::run_task_background(
        app,
        state.inner().clone(),
        "Show me what you see on screen and plan one safe dry-run step.".into(),
        Some(InputMode::DryRun),
        true,
    );
    Ok(())
}

#[tauri::command]
pub fn run_instant_demo(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    session_bridge::run_instant_demo(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn set_live(app: AppHandle, state: State<SharedState>, enabled: bool) -> Result<UiSnapshot, String> {
    {
        let mut rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        if enabled && rt.config.voice_local {
            return Err("Live mode stays off while Voice stays on this PC is enabled.".into());
        }
        rt.live = enabled;
        rt.live_detail = enabled.then(|| "Listening and watching".to_string());
    }
    if enabled {
        session_bridge::start_listening(&app, &state);
    } else {
        session_bridge::stop_listening(&app, &state);
    }
    get_state(state)
}

#[tauri::command]
pub fn start_listening(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    session_bridge::start_listening(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn stop_listening(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    session_bridge::stop_listening(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn answer_confirm(
    app: AppHandle,
    state: State<SharedState>,
    confirm_id: String,
    approved: bool,
    source: String,
) -> Result<(), String> {
    session_bridge::answer_confirm(&app, &state, &confirm_id, approved, &source)
}

#[tauri::command]
pub fn set_overlay_interactive(app: AppHandle, interactive: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.set_ignore_cursor_events(!interactive);
    }
    Ok(())
}

#[tauri::command]
pub fn clear_drawings(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    if let Ok(mut rt) = state.lock() {
        rt.overlay.ink.clear();
        rt.overlay.answer_card = None;
    }
    session_bridge::emit_snapshot(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn get_memory(state: State<SharedState>) -> Result<MemoryContents, String> {
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    Ok(MemoryContents::load(&rt.memory_path()))
}

#[tauri::command]
pub fn clear_memory(state: State<SharedState>) -> Result<MemoryContents, String> {
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    MemoryContents::clear(&rt.memory_path())?;
    Ok(MemoryContents::default())
}

#[tauri::command]
pub fn get_app_notes(state: State<SharedState>) -> Result<AppNotesStore, String> {
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    Ok(AppNotesStore::load(&rt.notes_path()))
}

#[tauri::command]
pub fn add_app_note(
    state: State<SharedState>,
    app_name: String,
    note: String,
) -> Result<AppNotesStore, String> {
    let trimmed = note.trim().to_string();
    if app_name.trim().is_empty() || trimmed.is_empty() {
        return Err("Choose an app and enter a note.".into());
    }
    if trimmed.chars().count() > 200 {
        return Err("Note must be 200 characters or less.".into());
    }
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    let path = rt.notes_path();
    let mut store = AppNotesStore::load(&path);
    store
        .apps
        .entry(app_name)
        .or_default()
        .push(trimmed);
    store.save(&path)?;
    Ok(store)
}

#[tauri::command]
pub fn remove_app_note(state: State<SharedState>, app_name: String) -> Result<AppNotesStore, String> {
    let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    let path = rt.notes_path();
    let mut store = AppNotesStore::load(&path);
    store.apps.remove(&app_name);
    store.save(&path)?;
    Ok(store)
}

#[tauri::command]
pub fn play_test_reply(state: State<SharedState>, text: Option<String>) -> Result<(), String> {
    let (voice, rate) = {
        let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        (rt.config.voice_name.clone(), rt.config.voice_rate)
    };
    let line = text.unwrap_or_else(|| "Found one result: Jev Lindqvist.".to_string());
    win_system::speak_reply(&line, &voice, rate);
    Ok(())
}

#[tauri::command]
pub fn copy_text(text: String) -> Result<(), String> {
    win_system::copy_to_clipboard(&text)
}

#[tauri::command]
pub fn insert_answer(app: AppHandle, state: State<SharedState>) -> Result<(), String> {
    let answer = {
        let rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
        if rt.answer_is_problem {
            return Err("Cannot insert an error message.".into());
        }
        rt.answer.clone().ok_or("No answer to insert.")?
    };
    win_system::copy_to_clipboard(&answer)?;
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn list_providers() -> Vec<providers::Provider> {
    providers::PROVIDERS.to_vec()
}

#[tauri::command]
pub fn quit_app(app: AppHandle, state: State<SharedState>) {
    if let Ok(mut rt) = state.lock() {
        if let Some(flag) = rt.session_stop.take() {
            flag.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        rt.started_brain = None;
        rt.mic_monitor = None;
    }
    win_system::stop_speaking();
    app.exit(0);
}
