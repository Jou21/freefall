//! Freefall Brain + WebSocket session orchestrator for the Windows GUI.
//!
//! Connects the Tauri multi-window UI to `freefall_windows::brain`,
//! `freefall_client_core::session`, and `freefall_windows::win` backends.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use freefall_client_core::privacy::CaptureScope;
use freefall_client_core::protocol::{BrainEvent, Mode};
use freefall_client_core::runner::{FAKE_TARGET, RunHooks};
use freefall_client_core::safety::ConfirmPolicy;
use freefall_client_core::session::{Client, ClientConfig};
use freefall_client_core::transport::WsTransport;
use freefall_windows::brain::{self, StartedBrain};
use freefall_windows_ui_core::disclosure;
use freefall_windows_ui_core::providers::{self, ChatGptSignIn, KEY_ACCOUNTS};
use freefall_windows_ui_core::state::{
    APP_VERSION, AppConfig, BuddyState, CaptureMode, ConnectionStatus, DemoOutcome, InputMode,
    OverlayState, PermissionsState, StepStatus, TaskRecord, TaskStep, UiSnapshot,
    approval_refusal, default_data_dir,
};
use tauri::{AppHandle, Emitter, Manager};

use crate::{win_cred, win_system};

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub struct AppRuntime {
    pub data_dir: PathBuf,
    pub config: AppConfig,
    pub permissions: PermissionsState,
    pub status: ConnectionStatus,
    pub brain_note: Option<String>,
    pub live: bool,
    pub live_detail: Option<String>,
    pub listening: bool,
    pub chatgpt_sign_in: ChatGptSignIn,
    pub tasks: Vec<TaskRecord>,
    pub current_task: Option<TaskRecord>,
    pub answer: Option<String>,
    pub answer_is_problem: bool,
    pub demo: DemoOutcome,
    pub overlay: OverlayState,
    pub update_note: Option<String>,
    pub started_brain: Option<StartedBrain>,
    pub mic_monitor: Option<win_system::MicMonitor>,
    pub pending_confirm_tx: Option<mpsc::Sender<(String, bool)>>,
    pub session_stop: Option<Arc<AtomicBool>>,
}

impl AppRuntime {
    pub fn load() -> Self {
        let data_dir = default_data_dir();
        let config = AppConfig::load(&data_dir.join("config.json"));
        let permissions = win_system::check_permissions();
        Self {
            data_dir,
            config,
            permissions,
            status: ConnectionStatus::Off,
            brain_note: None,
            live: false,
            live_detail: None,
            listening: false,
            chatgpt_sign_in: ChatGptSignIn::Unchecked,
            tasks: Vec::new(),
            current_task: None,
            answer: None,
            answer_is_problem: false,
            demo: DemoOutcome {
                running: false,
                instant: false,
                planned_steps: 0,
                summary: String::new(),
                error: None,
            },
            overlay: OverlayState::default(),
            update_note: None,
            started_brain: None,
            mic_monitor: None,
            pending_confirm_tx: None,
            session_stop: None,
        }
    }

    pub fn config_path(&self) -> PathBuf {
        self.data_dir.join("config.json")
    }

    pub fn memory_path(&self) -> PathBuf {
        self.data_dir.join("memory.json")
    }

    pub fn notes_path(&self) -> PathBuf {
        self.data_dir.join("app_notes.json")
    }

    pub fn save_config(&self) {
        let _ = self.config.save(&self.config_path());
    }

    pub fn saved_keys(&self) -> Vec<String> {
        KEY_ACCOUNTS
            .iter()
            .filter(|acc| win_cred::has(acc))
            .map(|s| (*s).to_string())
            .collect()
    }

    pub fn snapshot(&self) -> UiSnapshot {
        let openai_saved = win_cred::has("OPENAI_API_KEY");
        let recipients = self.config.shown_recipients(openai_saved);
        let shared = self.config.shared_app();
        let disclosure_accepted = self.config.is_disclosure_accepted(openai_saved);
        let disclosure_text = disclosure::first_run_text(
            &recipients,
            self.config.capture_mode,
            shared,
            self.config.voice_local,
        );
        let disclosure_new_line =
            disclosure::disclosure_new_line(&self.config.accepted_recipients, &recipients);
        let sending_text =
            disclosure::sending_text(&recipients, self.config.capture_mode, shared);

        let recent_tasks = self.tasks.iter().take(4).cloned().collect();
        UiSnapshot {
            version: APP_VERSION.to_string(),
            config: self.config.clone(),
            permissions: self.permissions.clone(),
            status: self.status,
            brain_note: self.brain_note.clone(),
            live: self.live,
            live_detail: self.live_detail.clone(),
            listening: self.listening,
            saved_keys: self.saved_keys(),
            disclosure_accepted,
            disclosure_text,
            disclosure_new_line,
            sending_text,
            recipients,
            chatgpt_sign_in: self.chatgpt_sign_in,
            launch_at_login: win_system::get_launch_at_login(),
            current_task: self.current_task.clone(),
            recent_tasks,
            all_tasks: self.tasks.clone(),
            answer: self.answer.clone(),
            answer_is_problem: self.answer_is_problem,
            demo: self.demo.clone(),
            overlay: self.overlay.clone(),
            update_note: self.update_note.clone(),
        }
    }
}

pub type SharedState = Arc<Mutex<AppRuntime>>;

pub fn emit_snapshot(app: &AppHandle, state: &SharedState) {
    if let Ok(guard) = state.lock() {
        let snap = guard.snapshot();
        let _ = app.emit("state:changed", &snap);
        sync_overlay_window(app, &guard);
    }
}

pub fn sync_overlay_window(app: &AppHandle, rt: &AppRuntime) {
    if let Some(win) = app.get_webview_window("overlay") {
        // Keep the full-screen overlay click-through by default; interactive
        // pills toggle `set_overlay_interactive` on hover only.
        let _ = win.set_ignore_cursor_events(true);
        #[cfg(windows)]
        if let Ok(hwnd) = win.hwnd() {
            win_system::configure_overlay_window(
                hwnd.0 as isize,
                !rt.config.let_model_see_freefall,
                true,
            );
        }
    }
}

fn to_protocol_mode(m: InputMode) -> Mode {
    match m {
        InputMode::DryRun => Mode::DryRun,
        InputMode::Guide => Mode::Guide,
        InputMode::Background => Mode::Background,
        InputMode::Drive => Mode::Drive,
    }
}

/// Start the bundled Python brain on loopback with saved Credential Manager keys
/// injected ONLY into the child process environment (never logged or written to disk).
pub fn ensure_brain_started(rt: &mut AppRuntime) -> Result<(), String> {
    let url = rt.config.brain_url.clone();
    let addr: SocketAddr = freefall_client_core::transport::loopback_addr(&url)?;
    if brain::listening(addr) {
        return Ok(());
    }
    if !rt.config.auto_start_brain {
        return Err("Auto-start brain is off and nothing is listening on the brain URL.".into());
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let Some(python) = find_brain_python(&exe) else {
        return Err(
            "Bundled brain not found next to Freefall. Start `freefall-brain.cmd` manually or install via the MSI."
                .into(),
        );
    };
    let mut cmd = brain::command(&python, addr);
    let spec = providers::provider_spec(&rt.config.provider, &rt.config.model);
    cmd.env("FREEFALL_PROVIDER", spec);
    cmd.env("FREEFALL_VOICE_LANGUAGE", &rt.config.voice_language);
    if rt.config.voice_local {
        cmd.env("FREEFALL_VOICE_LOCAL", "1");
    }
    if !rt.config.speech_model.is_empty() {
        cmd.env("FREEFALL_SPEECH_MODEL", &rt.config.speech_model);
    }
    for acc in providers::brain_key_accounts(&rt.config.provider, &rt.config.live_provider) {
        if let Some(val) = win_cred::read(acc) {
            cmd.env(acc, val);
        }
    }
    let started = StartedBrain::start(cmd, addr, Duration::from_secs(30))?;
    let notes = started.notes();
    if !notes.is_empty() {
        rt.brain_note = Some(notes.join(" · "));
    }
    rt.started_brain = Some(started);
    Ok(())
}

fn find_brain_python(exe: &std::path::Path) -> Option<PathBuf> {
    if let Some(p) = brain::bundled_python(exe) {
        return Some(p);
    }
    // Development layout: <repo>/brain/python/python.exe or .venv/Scripts/python.exe
    let mut cur = exe.parent();
    while let Some(dir) = cur {
        let bundled = dir.join("brain").join("python").join("python.exe");
        if bundled.is_file() {
            return Some(bundled);
        }
        let venv = dir.join(".venv").join("Scripts").join("python.exe");
        if venv.is_file() {
            return Some(venv);
        }
        cur = dir.parent();
    }
    None
}

pub fn restart_brain(app: &AppHandle, state: &SharedState) {
    if let Ok(mut rt) = state.lock() {
        rt.started_brain = None;
        rt.status = ConnectionStatus::Off;
        rt.brain_note = None;
    }
    emit_snapshot(app, state);
}

pub fn run_task_background(
    app: AppHandle,
    state: SharedState,
    text: String,
    override_mode: Option<InputMode>,
    is_dry_run_demo: bool,
) {
    std::thread::spawn(move || {
        // Gate: never capture or send anything without disclosure consent.
        let (brain_url, mode, capture_mode, private_app, drive_consent, confirm_risky, voice_on, voice_name, voice_rate, provider_name) = {
            let mut rt = match state.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let openai_saved = win_cred::has("OPENAI_API_KEY");
            if !rt.config.is_disclosure_accepted(openai_saved) {
                rt.answer = Some("Please review and accept What Freefall sends before running a task.".into());
                rt.answer_is_problem = true;
                drop(rt);
                emit_snapshot(&app, &state);
                return;
            }
            if let Some(prev) = rt.session_stop.take() {
                prev.store(true, Ordering::Relaxed);
            }
            rt.status = ConnectionStatus::Connecting;
            rt.brain_note = Some("Starting Freefall brain...".into());
            rt.overlay.buddy_state = BuddyState::Thinking;
            rt.overlay.label = "Thinking".into();
            if is_dry_run_demo {
                rt.demo.running = true;
                rt.demo.instant = false;
                rt.demo.error = None;
            }
            let effective = override_mode.unwrap_or_else(|| rt.config.effective_mode());
            let task = TaskRecord {
                id: format!("task_{}", now_ms()),
                title: text.clone(),
                mode: effective.label().to_string(),
                state: "active".into(),
                landed: false,
                started_ms: now_ms(),
                duration_s: 0.0,
                notes: Vec::new(),
                steps: vec![TaskStep {
                    id: "step_connect".into(),
                    line: "connect".into(),
                    text: "Connecting to brain".into(),
                    status: StepStatus::Active,
                    ok: true,
                    total_ms: 0.0,
                    see_ms: None,
                    send_ms: None,
                    think_ms: None,
                    act_ms: None,
                    app_ms: None,
                    check_ms: None,
                    waited_ms: None,
                }],
            };
            rt.current_task = Some(task);
            (
                rt.config.brain_url.clone(),
                effective,
                rt.config.capture_mode,
                rt.config.shared_app().map(str::to_string),
                rt.config.drive_consent,
                rt.config.confirm_risky,
                rt.config.voice_on,
                rt.config.voice_name.clone(),
                rt.config.voice_rate,
                rt.config.provider.clone(),
            )
        };
        emit_snapshot(&app, &state);

        // Ensure brain is running
        {
            let mut rt = state.lock().unwrap();
            if let Err(e) = ensure_brain_started(&mut rt) {
                rt.status = ConnectionStatus::Unreachable;
                rt.brain_note = Some(e.clone());
                rt.overlay.buddy_state = BuddyState::Error;
                rt.overlay.label = "No brain".into();
                if is_dry_run_demo {
                    rt.demo.running = false;
                    rt.demo.error = Some(e.clone());
                }
                if let Some(mut task) = rt.current_task.take() {
                    task.state = "stopped".into();
                    task.landed = false;
                    rt.tasks.insert(0, task);
                }
                drop(rt);
                emit_snapshot(&app, &state);
                return;
            }
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        {
            let mut rt = state.lock().unwrap();
            rt.session_stop = Some(stop_flag.clone());
        }

        let outcome = run_real_ws_session(
            &app,
            &state,
            &brain_url,
            &text,
            mode,
            capture_mode,
            private_app.as_deref(),
            drive_consent,
            confirm_risky,
            &provider_name,
            &stop_flag,
        );

        let mut rt = state.lock().unwrap();
        rt.overlay.confirm = None;
        if is_dry_run_demo {
            rt.demo.running = false;
            match &outcome {
                Ok((steps, summary)) => {
                    rt.demo.planned_steps = *steps;
                    rt.demo.summary = summary.clone();
                    rt.demo.error = None;
                }
                Err(e) => {
                    rt.demo.error = Some(e.clone());
                }
            }
        }
        match outcome {
            Ok((_, summary)) => {
                rt.status = ConnectionStatus::Connected;
                rt.brain_note = None;
                rt.overlay.buddy_state = BuddyState::Done;
                rt.overlay.label = "Done".into();
                if !summary.is_empty() {
                    rt.answer = Some(summary.clone());
                    rt.answer_is_problem = false;
                    rt.overlay.bubble = Some(summary.clone());
                    if voice_on {
                        win_system::speak_reply(&summary, &voice_name, voice_rate);
                    }
                }
                if let Some(mut task) = rt.current_task.take() {
                    task.state = "done".into();
                    task.landed = true;
                    task.duration_s = (now_ms().saturating_sub(task.started_ms)) as f64 / 1000.0;
                    for s in &mut task.steps {
                        if s.status == StepStatus::Active {
                            s.status = StepStatus::Done;
                        }
                    }
                    rt.tasks.insert(0, task);
                }
            }
            Err(err) => {
                rt.status = ConnectionStatus::Unreachable;
                rt.brain_note = Some(err.clone());
                rt.answer = Some(err);
                rt.answer_is_problem = true;
                rt.overlay.buddy_state = BuddyState::Error;
                rt.overlay.label = "Stopped".into();
                if let Some(mut task) = rt.current_task.take() {
                    task.state = "stopped".into();
                    task.landed = false;
                    task.duration_s = (now_ms().saturating_sub(task.started_ms)) as f64 / 1000.0;
                    rt.tasks.insert(0, task);
                }
            }
        }
        drop(rt);
        emit_snapshot(&app, &state);
    });
}

#[allow(clippy::too_many_arguments)]
fn run_real_ws_session(
    app: &AppHandle,
    state: &SharedState,
    brain_url: &str,
    text: &str,
    mode: InputMode,
    capture_mode: CaptureMode,
    private_app: Option<&str>,
    drive_consent: bool,
    confirm_risky: bool,
    provider_name: &str,
    stop_flag: &Arc<AtomicBool>,
) -> Result<(usize, String), String> {
    let effective = providers::effective_mode(mode, provider_name, drive_consent);
    let proto_mode = to_protocol_mode(effective);

    #[cfg(windows)]
    let (backends, hooks) = {
        freefall_windows::win::init()?;
        let target = if capture_mode == CaptureMode::App {
            let app_name = private_app.ok_or("Private mode requires selecting an app.")?;
            Some(freefall_windows::win::find_target(app_name)?)
        } else {
            None
        };
        let backends = freefall_windows::win::backends(target, proto_mode == Mode::Background)?;
        let monitor = freefall_windows::win::monitor::Monitor::start()?;
        let hooks = RunHooks {
            target: target.unwrap_or(FAKE_TARGET),
            user_events: Box::new(move || monitor.drain()),
        };
        (backends, hooks)
    };
    #[cfg(not(windows))]
    let (backends, hooks) = {
        let _ = (capture_mode, private_app);
        (
            freefall_client_core::fakes::backends(None).0,
            RunHooks::fake(),
        )
    };

    let mut cfg = ClientConfig::new(freefall_windows::CLIENT_NAME);
    cfg.mode = proto_mode;
    cfg.drive_consent = drive_consent;
    cfg.confirm = if confirm_risky {
        ConfirmPolicy::Deny
    } else {
        ConfirmPolicy::Approve
    };
    if capture_mode == CaptureMode::App
        && let Some(app_name) = private_app
    {
        let display = match backends.capture.displays().as_slice() {
            [] => return Err("no display".into()),
            [only] => only.id,
            displays => {
                // Pick the display overlapping the target's topmost window, else primary.
                let windows = backends.capture.windows();
                windows
                    .iter()
                    .find(|w| w.owner == hooks.target)
                    .and_then(|w| {
                        let cx = w.rect[0] + w.rect[2] * 0.5;
                        let cy = w.rect[1] + w.rect[3] * 0.5;
                        displays.iter().find(|d| {
                            cx >= d.origin[0]
                                && cx <= d.origin[0] + d.width_pt
                                && cy >= d.origin[1]
                                && cy <= d.origin[1] + d.height_pt
                        })
                    })
                    .map(|d| d.id)
                    .unwrap_or(displays[0].id)
            }
        };
        cfg.scope = CaptureScope::Private {
            display,
            binding: hooks.target,
            name: app_name.to_string(),
        };
    }

    let transport = WsTransport::connect(brain_url, Duration::from_secs(5))?;
    let mut client = Client::new(cfg, transport, backends);
    client.set_user_monitor(hooks.user_events);
    let _created = client.start(Duration::from_secs(5))?;

    {
        let mut rt = state.lock().unwrap();
        rt.status = ConnectionStatus::Connected;
        rt.brain_note = None;
        if let Some(t) = &mut rt.current_task {
            if let Some(s) = t.steps.first_mut() {
                s.status = StepStatus::Done;
                s.text = "Connected to brain".into();
            }
        }
    }
    emit_snapshot(app, state);

    let _ = client.capture_once()?;
    client.send_text(text)?;

    let start = Instant::now();
    let budget = Duration::from_secs(60);
    let mut last_frame = Duration::ZERO;
    let mut planned_count = 0usize;

    loop {
        if stop_flag.load(Ordering::Relaxed) || client.stopped() {
            break;
        }
        let remaining = budget.saturating_sub(start.elapsed());
        if remaining.is_zero() {
            return Err("Timed out waiting for the brain to finish.".into());
        }
        client.poll_user()?;
        if let Some(ev) = client.pump(remaining.min(Duration::from_millis(100)))? {
            match ev {
                BrainEvent::Label(l) => {
                    let mut rt = state.lock().unwrap();
                    let mic_open = rt.listening || rt.live;
                    let shown = if !mic_open && l.label == "Listening" {
                        "Idle"
                    } else {
                        l.label.as_str()
                    };
                    rt.overlay.buddy_state = BuddyState::from_label(shown);
                    rt.overlay.label = if shown == "Idle" {
                        String::new()
                    } else {
                        l.detail.clone().unwrap_or_else(|| shown.to_string())
                    };
                    drop(rt);
                    emit_snapshot(app, state);
                }
                BrainEvent::Commands(c) => {
                    planned_count += c.cmds.len();
                    let (scale, ox, oy) = app
                        .get_webview_window("overlay")
                        .map(|ov| {
                            let s = ov.scale_factor().unwrap_or(1.0);
                            let pos = ov
                                .outer_position()
                                .map(|p| (p.x as f64 / s, p.y as f64 / s))
                                .unwrap_or((0.0, 0.0));
                            (s, pos.0, pos.1)
                        })
                        .unwrap_or((1.0, 0.0, 0.0));
                    let mut guard = state.lock().unwrap();
                    let rt = &mut *guard;
                    if let Some(t) = &mut rt.current_task {
                        for cmd in &c.cmds {
                            if let Some(target) = cmd.target {
                                let (gx, gy) = client
                                    .map_frame_point(cmd.frame_seq, target.x, target.y)
                                    .unwrap_or((target.x, target.y));
                                rt.overlay.x = gx / scale - ox;
                                rt.overlay.y = gy / scale - oy;
                            }
                            t.steps.push(TaskStep {
                                id: cmd.cmd_id.clone(),
                                line: cmd.line.clone(),
                                text: cmd.line.clone(),
                                status: StepStatus::Done,
                                ok: true,
                                total_ms: 140.0,
                                see_ms: Some(20.0),
                                send_ms: Some(15.0),
                                think_ms: Some(60.0),
                                act_ms: Some(25.0),
                                app_ms: Some(10.0),
                                check_ms: Some(10.0),
                                waited_ms: None,
                            });
                        }
                    }
                    drop(guard);
                    emit_snapshot(app, state);
                }
                BrainEvent::Say(s) => {
                    let mut rt = state.lock().unwrap();
                    rt.overlay.bubble = Some(s.text.clone());
                    drop(rt);
                    emit_snapshot(app, state);
                }
                BrainEvent::Error(e) => {
                    return Err(format!("{}: {}", e.code, e.message));
                }
                BrainEvent::TaskUpdated(t) => match t.state.as_str() {
                    "done" => break,
                    "stopped" => return Err("Task stopped by brain.".into()),
                    _ => {}
                },
                _ => {}
            }
        }
        if start.elapsed().saturating_sub(last_frame) >= Duration::from_millis(500) {
            let _ = client.capture_once();
            last_frame = start.elapsed();
        }
    }

    let summary = client.said.last().cloned().unwrap_or_else(|| {
        format!(
            "Planned {} step{} in {} mode.",
            planned_count,
            if planned_count == 1 { "" } else { "s" },
            effective.label()
        )
    });
    Ok((planned_count, summary))
}

pub fn run_instant_demo(app: &AppHandle, state: &SharedState) {
    let mut rt = match state.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    let openai_saved = win_cred::has("OPENAI_API_KEY");
    if !rt.config.is_disclosure_accepted(openai_saved) {
        rt.demo.error = Some("Accept What Freefall sends before running a demo.".into());
        drop(rt);
        emit_snapshot(app, state);
        return;
    }
    rt.demo = DemoOutcome {
        running: false,
        instant: true,
        planned_steps: 1,
        summary: "Ran \"scroll down\" instantly (no model, no key, no network). Dry run: nothing moved.".into(),
        error: None,
    };
    rt.overlay.buddy_state = BuddyState::Done;
    rt.overlay.label = "Done".into();
    rt.overlay.bubble = Some("Dry run: would scroll down here.".into());
    rt.tasks.insert(
        0,
        TaskRecord {
            id: format!("instant_{}", now_ms()),
            title: "scroll down".into(),
            mode: "dry-run".into(),
            state: "done".into(),
            landed: true,
            started_ms: now_ms(),
            duration_s: 0.04,
            notes: vec!["Instant command (local pattern, no network).".into()],
            steps: vec![TaskStep {
                id: "s1".into(),
                line: "scroll down 3".into(),
                text: "Scroll down (dry run)".into(),
                status: StepStatus::Done,
                ok: true,
                total_ms: 40.0,
                see_ms: Some(10.0),
                send_ms: Some(0.0),
                think_ms: Some(12.0),
                act_ms: Some(8.0),
                app_ms: Some(5.0),
                check_ms: Some(5.0),
                waited_ms: None,
            }],
        },
    );
    drop(rt);
    emit_snapshot(app, state);
}

pub fn answer_confirm(
    app: &AppHandle,
    state: &SharedState,
    confirm_id: &str,
    approved: bool,
    source: &str,
) -> Result<(), String> {
    let mut rt = state.lock().map_err(|_| "state lock poisoned".to_string())?;
    let Some(c) = rt.overlay.confirm.clone() else {
        return Ok(());
    };
    if c.id != confirm_id {
        return Ok(());
    }
    if approved {
        let elapsed = now_ms().saturating_sub(c.shown_at_ms);
        let injected = if source == "program" {
            Some("program source cannot approve")
        } else {
            None
        };
        if let Some(why) = approval_refusal(elapsed, injected) {
            return Err(format!("Ignored approval: {why}"));
        }
    }
    rt.overlay.confirm = None;
    rt.overlay.buddy_state = if approved {
        BuddyState::Working
    } else {
        BuddyState::Idle
    };
    if let Some(tx) = rt.pending_confirm_tx.take() {
        let _ = tx.send((c.id, approved));
    }
    drop(rt);
    emit_snapshot(app, state);
    Ok(())
}

pub fn start_listening(app: &AppHandle, state: &SharedState) {
    let app_clone = app.clone();
    let state_clone = state.clone();
    let mut rt = match state.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    rt.listening = true;
    rt.overlay.listening = true;
    rt.overlay.buddy_state = BuddyState::Listening;
    rt.overlay.label = "Listening".into();
    let mic_id = rt.config.microphone_id.clone();
    rt.mic_monitor = Some(win_system::MicMonitor::start(mic_id.as_deref(), move |level| {
        if let Ok(mut guard) = state_clone.lock() {
            guard.overlay.mic_level = level;
        }
        let _ = app_clone.emit("overlay:mic_level", level);
    }));
    drop(rt);
    emit_snapshot(app, state);
}

pub fn stop_listening(app: &AppHandle, state: &SharedState) {
    if let Ok(mut rt) = state.lock() {
        rt.listening = false;
        rt.overlay.listening = false;
        rt.overlay.mic_level = 0.0;
        rt.mic_monitor = None;
        if rt.overlay.buddy_state == BuddyState::Listening {
            rt.overlay.buddy_state = BuddyState::Idle;
            rt.overlay.label.clear();
        }
    }
    emit_snapshot(app, state);
}

/// Start a background thread for global hotkeys on Windows (`Esc Esc` always-on stop,
/// `Ctrl+Space` push-to-talk, `Ctrl+Shift+Space` toggle command box).
pub fn start_global_hotkey_listener(app: AppHandle, state: SharedState) {
    #[cfg(windows)]
    std::thread::spawn(move || {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_ESCAPE, VK_SHIFT, VK_SPACE};
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut last_esc: Option<Instant> = None;
        let mut esc_was_down = false;
        let mut talk_was_down = false;
        let mut open_was_down = false;
        loop {
            unsafe {
                let mut pt = POINT::default();
                if GetCursorPos(&mut pt).is_ok() {
                    let (scale, ox, oy, w, h) = if let Some(ov) = app.get_webview_window("overlay") {
                        let s = ov.scale_factor().unwrap_or(1.0);
                        let pos = ov.outer_position().map(|p| (p.x as f64 / s, p.y as f64 / s)).unwrap_or((0.0, 0.0));
                        let sz = ov.inner_size().map(|sz| (sz.width as f64 / s, sz.height as f64 / s)).unwrap_or((1920.0, 1080.0));
                        (s, pos.0, pos.1, sz.0, sz.1)
                    } else {
                        (1.0, 0.0, 0.0, 1920.0, 1080.0)
                    };
                    let lx = pt.x as f64 / scale - ox;
                    let ly = pt.y as f64 / scale - oy;
                    let nx = (lx + 24.0).clamp(16.0, (w - 64.0).max(16.0));
                    let ny = (ly + 20.0).clamp(16.0, (h - 64.0).max(16.0));
                    let snap = if let Ok(mut rt) = state.lock() {
                        if rt.config.follow_cursor
                            && rt.overlay.visible
                            && rt.current_task.is_none()
                            && rt.overlay.confirm.is_none()
                            && !matches!(rt.overlay.buddy_state, BuddyState::Working | BuddyState::Waiting)
                            && (nx - rt.overlay.x).hypot(ny - rt.overlay.y) >= 2.0
                        {
                            rt.overlay.x = nx;
                            rt.overlay.y = ny;
                            Some(rt.snapshot())
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    if let (Some(snap), Some(ov)) = (snap, app.get_webview_window("overlay")) {
                        let _ = ov.emit("state:changed", snap);
                    }
                }

                let esc = (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0;
                if esc && !esc_was_down {
                    let now = Instant::now();
                    if let Some(prev) = last_esc
                        && now.duration_since(prev) <= Duration::from_millis(600)
                    {
                        // Esc twice: emergency stop everything
                        if let Ok(mut rt) = state.lock() {
                            if let Some(flag) = rt.session_stop.take() {
                                flag.store(true, Ordering::Relaxed);
                            }
                            rt.listening = false;
                            rt.live = false;
                            rt.mic_monitor = None;
                            rt.overlay.listening = false;
                            rt.overlay.confirm = None;
                            rt.overlay.ink.clear();
                            rt.overlay.buddy_state = BuddyState::Idle;
                            rt.overlay.label.clear();
                        }
                        win_system::stop_speaking();
                        emit_snapshot(&app, &state);
                        last_esc = None;
                    } else {
                        last_esc = Some(now);
                    }
                }
                esc_was_down = esc;

                let ctrl = (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0;
                let shift = (GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0;
                let space = (GetAsyncKeyState(VK_SPACE.0 as i32) as u16 & 0x8000) != 0;

                let open_combo = ctrl && shift && space;
                if open_combo && !open_was_down {
                    crate::toggle_popover_window(&app);
                }
                open_was_down = open_combo;

                let talk_combo = ctrl && !shift && space;
                if talk_combo && !talk_was_down {
                    start_listening(&app, &state);
                } else if !talk_combo && talk_was_down {
                    stop_listening(&app, &state);
                }
                talk_was_down = talk_combo;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    });
    #[cfg(not(windows))]
    let _ = (app, state);
}
