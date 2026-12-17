use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::disclosure;
use crate::providers::{self, ChatGptSignIn};

pub const APP_VERSION: &str = "0.2.0";
pub const CONFIRM_SETTLE_MS: u64 = 500;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum InputMode {
    #[default]
    DryRun,
    Guide,
    Background,
    Drive,
}

impl InputMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::DryRun => "Dry-run",
            Self::Guide => "Guide",
            Self::Background => "Background",
            Self::Drive => "Drive",
        }
    }

    pub fn note(self) -> &'static str {
        match self {
            Self::DryRun => "Plans every step and draws where it would act. Clicks nothing.",
            Self::Guide => "Explains, points and draws on screen. You click.",
            Self::Background => "Acts inside the chosen app without moving your mouse.",
            Self::Drive => "Uses your mouse and keyboard. Press Esc twice to stop.",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum CaptureMode {
    #[default]
    Screen,
    App,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum PointerTolerance {
    Tight,
    #[default]
    Normal,
    Loose,
}

impl PointerTolerance {
    pub fn note(self) -> &'static str {
        match self {
            Self::Tight => "Tight: exact target only.",
            Self::Normal => "Normal: balanced click margin.",
            Self::Loose => "Loose: forgiving target area.",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum CursorSpeed {
    Slow,
    #[default]
    Normal,
    Fast,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum SpeechEngine {
    #[default]
    System,
    Openai,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum BuddyState {
    #[default]
    Idle,
    Listening,
    Thinking,
    Working,
    Waiting,
    Paused,
    Error,
    Done,
}

impl BuddyState {
    pub fn from_label(label: &str) -> Self {
        match label {
            "Listening" => Self::Listening,
            "Thinking" => Self::Thinking,
            "Working" => Self::Working,
            "Paused" => Self::Paused,
            "Waiting for you" => Self::Waiting,
            _ => Self::Idle,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionStatus {
    #[default]
    Off,
    Connecting,
    Connected,
    Unreachable,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutConfig {
    pub talk: String,
    pub open: Option<String>,
    pub stop: Option<String>,
}

impl Default for ShortcutConfig {
    fn default() -> Self {
        Self {
            talk: "Ctrl+Space".to_string(),
            open: Some("Ctrl+Shift+Space".to_string()),
            stop: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub onboarded: bool,
    pub onboarding_resume_step: Option<String>,
    pub provider: String,
    pub model: String,
    pub brain_url: String,
    pub auto_start_brain: bool,
    pub use_chatgpt_plan: bool,
    pub mode: InputMode,
    pub speed: f64,
    pub show_buddy: bool,
    pub follow_cursor: bool,
    pub drawing_on: bool,
    pub drawings_visible: bool,
    pub cursor_speed: CursorSpeed,
    pub confirm_risky: bool,
    pub countdown_s: u32,
    pub drive_consent: bool,
    pub pointer_tolerance: PointerTolerance,
    pub capture_mode: CaptureMode,
    pub private_app: String,
    pub let_model_see_freefall: bool,
    pub accepted_recipients: Vec<String>,
    pub legacy_disclosure_accepted: bool,
    pub shortcuts: ShortcutConfig,
    pub microphone_id: Option<String>,
    pub voice_local: bool,
    pub voice_language: String,
    pub speech_model: String,
    pub voice_on: bool,
    pub voice_engine: SpeechEngine,
    pub voice_name: String,
    pub voice_rate: f64,
    pub memory_enabled: bool,
    pub update_daily: bool,
    pub live_provider: String,
    pub local_base_url: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            onboarded: false,
            onboarding_resume_step: None,
            provider: "Gemini".to_string(),
            model: "gemini-3.1-flash-lite".to_string(),
            brain_url: "ws://127.0.0.1:8765/v1/session".to_string(),
            auto_start_brain: true,
            use_chatgpt_plan: false,
            mode: InputMode::DryRun,
            speed: 0.5,
            show_buddy: true,
            follow_cursor: true,
            drawing_on: true,
            drawings_visible: true,
            cursor_speed: CursorSpeed::Normal,
            confirm_risky: false,
            countdown_s: 5,
            drive_consent: true,
            pointer_tolerance: PointerTolerance::Normal,
            capture_mode: CaptureMode::Screen,
            private_app: String::new(),
            let_model_see_freefall: false,
            accepted_recipients: Vec::new(),
            legacy_disclosure_accepted: false,
            shortcuts: ShortcutConfig::default(),
            microphone_id: None,
            voice_local: false,
            voice_language: "en".to_string(),
            speech_model: String::new(),
            voice_on: false,
            voice_engine: SpeechEngine::System,
            voice_name: String::new(),
            voice_rate: 0.5,
            memory_enabled: true,
            update_daily: true,
            live_provider: "gemini-live:gemini-2.5-flash-native-audio-preview-12-2025".to_string(),
            local_base_url: None,
        }
    }
}

impl AppConfig {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AppConfig>(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create config dir: {e}"))?;
        }
        let raw = serde_json::to_string_pretty(self).map_err(|e| format!("serialize config: {e}"))?;
        std::fs::write(path, raw).map_err(|e| format!("write config: {e}"))
    }

    pub fn shared_app(&self) -> Option<&str> {
        let trimmed = self.private_app.trim();
        (!trimmed.is_empty()).then_some(trimmed)
    }

    pub fn shown_recipients(&self, openai_key_saved: bool) -> Vec<String> {
        let live = if self.live_provider.is_empty() {
            None
        } else {
            Some(self.live_provider.as_str())
        };
        disclosure::recipients(
            &self.provider,
            live,
            openai_key_saved,
            self.local_base_url.as_deref(),
            self.voice_local,
        )
    }

    pub fn is_disclosure_accepted(&self, openai_key_saved: bool) -> bool {
        let recs = self.shown_recipients(openai_key_saved);
        disclosure::disclosure_accepted(&self.accepted_recipients, &recs, self.legacy_disclosure_accepted)
    }

    pub fn accept_disclosure(&mut self, openai_key_saved: bool) {
        self.accepted_recipients = self.shown_recipients(openai_key_saved);
        self.legacy_disclosure_accepted = true;
    }

    pub fn effective_mode(&self) -> InputMode {
        providers::effective_mode(self.mode, &self.provider, self.drive_consent)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionsState {
    pub microphone: bool,
    pub screen: bool,
    pub accessibility: bool,
    pub microphone_detail: Option<String>,
}

impl Default for PermissionsState {
    fn default() -> Self {
        Self {
            microphone: false,
            screen: true,
            accessibility: true,
            microphone_detail: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum StepStatus {
    Todo,
    Active,
    Waiting,
    Done,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaskStep {
    pub id: String,
    pub line: String,
    pub text: String,
    pub status: StepStatus,
    pub ok: bool,
    pub total_ms: f64,
    pub see_ms: Option<f64>,
    pub send_ms: Option<f64>,
    pub think_ms: Option<f64>,
    pub act_ms: Option<f64>,
    pub app_ms: Option<f64>,
    pub check_ms: Option<f64>,
    pub waited_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub title: String,
    pub mode: String,
    pub state: String,
    pub landed: bool,
    pub started_ms: u64,
    pub duration_s: f64,
    pub notes: Vec<String>,
    pub steps: Vec<TaskStep>,
}

pub fn filter_tasks<'a>(tasks: &'a [TaskRecord], query: &str) -> Vec<&'a TaskRecord> {
    let term = query.trim().to_ascii_lowercase();
    if term.is_empty() {
        tasks.iter().collect()
    } else {
        tasks
            .iter()
            .filter(|t| t.title.to_ascii_lowercase().contains(&term))
            .collect()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmRequest {
    pub id: String,
    pub summary: String,
    pub total_s: f64,
    pub remaining_s: f64,
    pub shown_at_ms: u64,
}

/// Anti-spoof confirmation gate: approvals within 500 ms of pill appearance or
/// triggered by Freefall's own injected input are refused.
pub fn approval_refusal(since_shown_ms: u64, injected_reason: Option<&str>) -> Option<String> {
    if since_shown_ms < CONFIRM_SETTLE_MS {
        return Some(format!(
            "it came {} ms (< {CONFIRM_SETTLE_MS} ms) after the pill appeared",
            since_shown_ms
        ));
    }
    injected_reason.map(str::to_string)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DrawInk {
    pub id: String,
    pub shape: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub end_x: Option<f64>,
    pub end_y: Option<f64>,
    pub color: String,
    pub text: Option<String>,
    pub step_num: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OverlayState {
    pub visible: bool,
    pub buddy_state: BuddyState,
    pub label: String,
    pub x: f64,
    pub y: f64,
    pub mic_level: f64,
    pub listening: bool,
    pub transcript: Option<String>,
    pub bubble: Option<String>,
    pub confirm: Option<ConfirmRequest>,
    pub answer_card: Option<String>,
    pub ink: Vec<DrawInk>,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            visible: true,
            buddy_state: BuddyState::Idle,
            label: String::new(),
            x: 1120.0,
            y: 660.0,
            mic_level: 0.0,
            listening: false,
            transcript: None,
            bubble: None,
            confirm: None,
            answer_card: None,
            ink: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DemoOutcome {
    pub running: bool,
    pub instant: bool,
    pub planned_steps: usize,
    pub summary: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MemoryContents {
    pub preferences: Vec<String>,
    pub tasks: Vec<String>,
}

impl MemoryContents {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn clear(path: &Path) -> Result<(), String> {
        if path.exists() {
            std::fs::remove_file(path).map_err(|e| format!("clear memory: {e}"))?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppNotesStore {
    pub enabled: bool,
    pub apps: BTreeMap<String, Vec<String>>,
}

impl AppNotesStore {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or(Self {
                enabled: true,
                apps: BTreeMap::new(),
            })
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("create notes dir: {e}"))?;
        }
        let raw = serde_json::to_string_pretty(self).map_err(|e| format!("serialize notes: {e}"))?;
        std::fs::write(path, raw).map_err(|e| format!("write notes: {e}"))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UiSnapshot {
    pub version: String,
    pub config: AppConfig,
    pub permissions: PermissionsState,
    pub status: ConnectionStatus,
    pub brain_note: Option<String>,
    pub live: bool,
    pub live_detail: Option<String>,
    pub listening: bool,
    pub saved_keys: Vec<String>,
    pub disclosure_accepted: bool,
    pub disclosure_text: String,
    pub disclosure_new_line: Option<String>,
    pub sending_text: String,
    pub recipients: Vec<String>,
    pub chatgpt_sign_in: ChatGptSignIn,
    pub launch_at_login: bool,
    pub current_task: Option<TaskRecord>,
    pub recent_tasks: Vec<TaskRecord>,
    pub all_tasks: Vec<TaskRecord>,
    pub answer: Option<String>,
    pub answer_is_problem: bool,
    pub demo: DemoOutcome,
    pub overlay: OverlayState,
    pub update_note: Option<String>,
}

pub fn default_data_dir() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return PathBuf::from(profile).join(".freefall");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join(".freefall");
    }
    PathBuf::from(".freefall")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confirm_settle_guard_rejects_early_approval() {
        assert!(approval_refusal(200, None).is_some());
        assert!(approval_refusal(499, None).is_some());
        assert!(approval_refusal(500, Some("injected by Freefall")).is_some());
        assert_eq!(approval_refusal(500, None), None);
    }

    #[test]
    fn config_roundtrip_preserves_fields() {
        let dir = std::env::temp_dir().join(format!("freefall-win-ui-test-{}", std::process::id()));
        let path = dir.join("config.json");
        let mut cfg = AppConfig::default();
        cfg.provider = "OpenAI".into();
        cfg.model = "gpt-6-luna".into();
        cfg.accept_disclosure(true);
        cfg.save(&path).unwrap();
        let loaded = AppConfig::load(&path);
        assert_eq!(loaded.provider, "OpenAI");
        assert!(loaded.is_disclosure_accepted(true));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn task_filter_matches_case_insensitively() {
        let t1 = TaskRecord {
            id: "1".into(),
            title: "Find Jev in Directory".into(),
            mode: "dry-run".into(),
            state: "done".into(),
            landed: true,
            started_ms: 1,
            duration_s: 1.4,
            notes: vec![],
            steps: vec![],
        };
        let t2 = TaskRecord {
            id: "2".into(),
            title: "Scroll down".into(),
            mode: "dry-run".into(),
            state: "done".into(),
            landed: true,
            started_ms: 2,
            duration_s: 0.2,
            notes: vec![],
            steps: vec![],
        };
        let tasks = vec![t1, t2];
        assert_eq!(filter_tasks(&tasks, "jev").len(), 1);
        assert_eq!(filter_tasks(&tasks, "").len(), 2);
    }
}
