mod commands;
mod session_bridge;
mod win_cred;
mod win_system;

use std::sync::{Arc, Mutex};

use session_bridge::{AppRuntime, SharedState};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

fn apply_dark_titlebar(_win: &WebviewWindow) {
    #[cfg(windows)]
    if let Ok(hwnd) = _win.hwnd() {
        win_system::configure_dark_titlebar(hwnd.0 as isize);
    }
}

pub fn open_named_window(app: &AppHandle, label: &str) {
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }

    let url = WebviewUrl::App(format!("index.html?window={label}").into());
    let win = match label {
        "onboarding" => WebviewWindowBuilder::new(app, "onboarding", url)
            .title("Freefall Setup")
            .inner_size(540.0, 470.0)
            .resizable(false)
            .decorations(false)
            .center()
            .build(),
        "popover" => {
            let b = WebviewWindowBuilder::new(app, "popover", url)
                .title("Freefall")
                .inner_size(360.0, 560.0)
                .resizable(false)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .build();
            if let Ok(ref w) = b {
                position_popover_near_tray(w);
            }
            b
        }
        "settings" => WebviewWindowBuilder::new(app, "settings", url)
            .title("Freefall Settings")
            .inner_size(700.0, 520.0)
            .resizable(false)
            .center()
            .build(),
        "history" => WebviewWindowBuilder::new(app, "history", url)
            .title("Freefall History")
            .inner_size(780.0, 520.0)
            .resizable(false)
            .center()
            .build(),
        "disclosure" => WebviewWindowBuilder::new(app, "disclosure", url)
            .title("Before Freefall starts")
            .inner_size(480.0, 260.0)
            .resizable(false)
            .center()
            .build(),
        "overlay" => {
            let mut b = WebviewWindowBuilder::new(app, "overlay", url)
                .title("Freefall Overlay")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .shadow(false)
                .focusable(false);
            if let Ok(Some(mon)) = app.primary_monitor() {
                let sz = mon.size();
                let pos = mon.position();
                let scale = mon.scale_factor();
                b = b
                    .inner_size(sz.width as f64 / scale, sz.height as f64 / scale)
                    .position(pos.x as f64 / scale, pos.y as f64 / scale);
            } else {
                b = b.inner_size(1920.0, 1080.0).position(0.0, 0.0);
            }
            let res = b.build();
            if let Ok(ref w) = res {
                let _ = w.set_ignore_cursor_events(true);
                #[cfg(windows)]
                if let Ok(hwnd) = w.hwnd() {
                    let exclude = app
                        .try_state::<SharedState>()
                        .and_then(|s| s.lock().ok().map(|rt| !rt.config.let_model_see_freefall))
                        .unwrap_or(true);
                    win_system::configure_overlay_window(hwnd.0 as isize, exclude, true);
                }
            }
            res
        }
        _ => return,
    };

    if let Ok(w) = win {
        apply_dark_titlebar(&w);
        if label == "popover" {
            let w_clone = w.clone();
            w.on_window_event(move |event| {
                if let WindowEvent::Focused(false) = event {
                    let _ = w_clone.hide();
                }
            });
        } else if label != "overlay" {
            let w_clone = w.clone();
            w.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = w_clone.hide();
                }
            });
        }
    }
}

fn position_popover_near_tray(win: &WebviewWindow) {
    if let Ok(Some(mon)) = win.primary_monitor() {
        let scale = mon.scale_factor();
        let w = mon.size().width as f64 / scale;
        let h = mon.size().height as f64 / scale;
        let x = (w - 376.0).max(16.0);
        let y = (h - 616.0).max(16.0);
        let _ = win.set_position(tauri::LogicalPosition::new(x, y));
    }
}

pub fn show_popover_window(app: &AppHandle) {
    open_named_window(app, "popover");
    if let Some(w) = app.get_webview_window("popover") {
        position_popover_near_tray(&w);
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn toggle_popover_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("popover")
        && w.is_visible().unwrap_or(false)
    {
        let _ = w.hide();
        return;
    }
    show_popover_window(app);
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open Freefall", true, None::<&str>)?;
    let live_item = MenuItem::with_id(app, "live", "Toggle Live Mode", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "Settings...", true, None::<&str>)?;
    let history_item = MenuItem::with_id(app, "history", "History", true, None::<&str>)?;
    let onboarding_item =
        MenuItem::with_id(app, "onboarding", "Run Onboarding", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Freefall", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &live_item,
            &settings_item,
            &history_item,
            &onboarding_item,
            &sep,
            &quit_item,
        ],
    )?;

    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id("freefall-tray")
        .icon(icon)
        .tooltip("Freefall — Hold Ctrl+Space to talk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_popover_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_popover_window(app),
            "live" => {
                if let Some(state) = app.try_state::<SharedState>() {
                    let currently_live = state.lock().map(|rt| rt.live).unwrap_or(false);
                    if currently_live {
                        if let Ok(mut rt) = state.lock() {
                            rt.live = false;
                            rt.live_detail = None;
                        }
                        session_bridge::stop_listening(app, &state);
                    } else if let Ok(mut rt) = state.lock() {
                        if !rt.config.voice_local {
                            rt.live = true;
                            rt.live_detail = Some("Listening and watching".into());
                            drop(rt);
                            session_bridge::start_listening(app, &state);
                        }
                    }
                }
            }
            "settings" => open_named_window(app, "settings"),
            "history" => open_named_window(app, "history"),
            "onboarding" => open_named_window(app, "onboarding"),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;

    Ok(())
}

pub fn run() {
    let runtime = Arc::new(Mutex::new(AppRuntime::load()));
    let onboarded = runtime.lock().map(|r| r.config.onboarded).unwrap_or(false);

    tauri::Builder::default()
        .manage(runtime.clone())
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::update_config,
            commands::save_api_key,
            commands::has_api_key,
            commands::delete_api_key,
            commands::check_permissions,
            commands::open_settings_pane,
            commands::list_running_apps,
            commands::list_microphones,
            commands::list_system_voices,
            commands::check_codex_cli,
            commands::set_launch_at_login,
            commands::accept_disclosure,
            commands::complete_onboarding,
            commands::open_window,
            commands::close_window,
            commands::resize_onboarding,
            commands::ask_task,
            commands::stop_task,
            commands::run_dry_run,
            commands::run_instant_demo,
            commands::set_live,
            commands::start_listening,
            commands::stop_listening,
            commands::answer_confirm,
            commands::set_overlay_interactive,
            commands::clear_drawings,
            commands::get_memory,
            commands::clear_memory,
            commands::get_app_notes,
            commands::add_app_note,
            commands::remove_app_note,
            commands::play_test_reply,
            commands::copy_text,
            commands::insert_answer,
            commands::list_providers,
            commands::quit_app,
        ])
        .setup(move |app| {
            let handle = app.handle();
            setup_tray(handle)?;
            open_named_window(handle, "overlay");
            if onboarded {
                show_popover_window(handle);
            } else {
                open_named_window(handle, "onboarding");
            }
            session_bridge::start_global_hotkey_listener(handle.clone(), runtime.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Freefall for Windows");
}
