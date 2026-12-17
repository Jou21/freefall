use serde::{Deserialize, Serialize};

use crate::state::InputMode;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub name: &'static str,
    pub vendor: &'static str,
    pub key_account: Option<&'static str>,
    pub default_model: &'static str,
    pub key_hint: &'static str,
    pub company: Option<&'static str>,
    pub scripted: bool,
}

pub const PROVIDERS: &[Provider] = &[
    Provider {
        name: "OpenRouter",
        vendor: "openrouter",
        key_account: Some("OPENROUTER_API_KEY"),
        default_model: "google/gemini-3.1-flash-lite",
        key_hint: "One key for many models: openrouter.ai/keys",
        company: Some("OpenRouter"),
        scripted: false,
    },
    Provider {
        name: "OpenAI",
        vendor: "openai",
        key_account: Some("OPENAI_API_KEY"),
        default_model: "gpt-6-luna",
        key_hint: "platform.openai.com/api-keys",
        company: Some("OpenAI"),
        scripted: false,
    },
    Provider {
        name: "Anthropic",
        vendor: "anthropic",
        key_account: Some("ANTHROPIC_API_KEY"),
        default_model: "claude-haiku-5-5",
        key_hint: "console.anthropic.com/settings/keys",
        company: Some("Anthropic"),
        scripted: false,
    },
    Provider {
        name: "Gemini",
        vendor: "gemini",
        key_account: Some("GEMINI_API_KEY"),
        default_model: "gemini-3.1-flash-lite",
        key_hint: "aistudio.google.com/apikey",
        company: Some("Google"),
        scripted: false,
    },
    Provider {
        name: "DeepSeek",
        vendor: "deepseek",
        key_account: Some("DEEPSEEK_API_KEY"),
        default_model: "deepseek-flash",
        key_hint: "platform.deepseek.com/api_keys",
        company: Some("DeepSeek"),
        scripted: false,
    },
    Provider {
        name: "Local",
        vendor: "ollama",
        key_account: None,
        default_model: "qwen2.5vl:7b",
        key_hint: "Runs on this PC with Ollama, no key needed",
        company: None,
        scripted: false,
    },
    Provider {
        name: "ChatGPT plan",
        vendor: "chatgpt",
        key_account: None,
        default_model: "default",
        key_hint: "Uses your own Codex CLI (codex login), no API key",
        company: Some("OpenAI"),
        scripted: false,
    },
    Provider {
        name: "Demo",
        vendor: "fake",
        key_account: None,
        default_model: "demo",
        key_hint: "A scripted model for a first look: no key, no network",
        company: None,
        scripted: true,
    },
];

pub const KEY_ACCOUNTS: &[&str] = &[
    "OPENROUTER_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
];

pub fn provider_named(name: &str) -> &'static Provider {
    PROVIDERS
        .iter()
        .find(|p| p.name.eq_ignore_ascii_case(name))
        .unwrap_or(&PROVIDERS[1])
}

/// Build the `vendor:model` spec passed to the brain.
pub fn provider_spec(provider_name: &str, model: &str) -> String {
    let p = provider_named(provider_name);
    let m = if model.trim().is_empty() {
        p.default_model
    } else {
        model.trim()
    };
    format!("{}:{m}", p.vendor)
}

/// The mode a session really gets. Demo always runs Dry-run or Guide;
/// Drive requires explicit drive consent.
pub fn effective_mode(requested: InputMode, provider_name: &str, drive_consent: bool) -> InputMode {
    if provider_named(provider_name).scripted {
        return if requested == InputMode::Guide {
            InputMode::Guide
        } else {
            InputMode::DryRun
        };
    }
    if requested == InputMode::Drive && !drive_consent {
        return InputMode::Background;
    }
    requested
}

/// Accounts handed to the brain process the app starts: selected provider's
/// key, the live provider's key, and OPENAI_API_KEY (used for cloud STT /
/// safety check when present).
pub fn brain_key_accounts(provider_name: &str, live_provider: &str) -> Vec<&'static str> {
    let live_vendor = live_provider
        .split(':')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let live_key = match live_vendor.as_str() {
        "gemini-live" | "gemini" => Some("GEMINI_API_KEY"),
        "openai-realtime" | "realtime" | "openai" => Some("OPENAI_API_KEY"),
        _ => None,
    };
    let mut out = Vec::new();
    for acc in [
        provider_named(provider_name).key_account,
        live_key,
        Some("OPENAI_API_KEY"),
    ]
    .into_iter()
    .flatten()
    {
        if !out.contains(&acc) {
            out.push(acc);
        }
    }
    out
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SettingsChange {
    Nothing,
    Reconnect,
    Restart,
}

pub fn settings_change(brain_running: bool, session_open: bool) -> SettingsChange {
    if brain_running {
        SettingsChange::Restart
    } else if session_open {
        SettingsChange::Reconnect
    } else {
        SettingsChange::Nothing
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ChatGptSignIn {
    Unchecked,
    Chatgpt,
    ApiKey,
    SignedOut,
    Missing,
    Unknown,
}

impl ChatGptSignIn {
    pub fn usable(self) -> bool {
        self == Self::Chatgpt
    }

    pub fn summary(self) -> &'static str {
        match self {
            Self::Unchecked => "Checking Codex CLI...",
            Self::Chatgpt => "Codex CLI found, signed in with ChatGPT.",
            Self::ApiKey => "Codex CLI is using an API key, not a ChatGPT sign-in.",
            Self::SignedOut => "Codex CLI found, not signed in yet. Run `codex login`.",
            Self::Missing => "Codex CLI not found on PATH.",
            Self::Unknown => "Could not check Codex CLI status.",
        }
    }
}

/// Classify `codex login status` exit code + output, matching `ChatGPTPlan.classify`.
pub fn classify_codex_status(exit_code: i32, output: &str) -> ChatGptSignIn {
    let lower = output.to_ascii_lowercase();
    if exit_code == 0 {
        if lower.contains("api key") {
            ChatGptSignIn::ApiKey
        } else if lower.contains("chatgpt") || lower.contains("logged in") {
            ChatGptSignIn::Chatgpt
        } else {
            ChatGptSignIn::Unknown
        }
    } else if lower.contains("not logged in") || lower.contains("logged out") {
        ChatGptSignIn::SignedOut
    } else {
        ChatGptSignIn::Unknown
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demo_never_runs_in_background_or_drive() {
        assert_eq!(
            effective_mode(InputMode::Background, "Demo", true),
            InputMode::DryRun
        );
        assert_eq!(effective_mode(InputMode::Drive, "Demo", true), InputMode::DryRun);
        assert_eq!(effective_mode(InputMode::Guide, "Demo", false), InputMode::Guide);
    }

    #[test]
    fn drive_without_consent_falls_back_to_background() {
        assert_eq!(
            effective_mode(InputMode::Drive, "Gemini", false),
            InputMode::Background
        );
        assert_eq!(effective_mode(InputMode::Drive, "Gemini", true), InputMode::Drive);
    }

    #[test]
    fn brain_keys_deduplicate_and_include_openai_fallback() {
        assert_eq!(
            brain_key_accounts("Gemini", "gemini-live:gemini-2.5-flash"),
            vec!["GEMINI_API_KEY", "OPENAI_API_KEY"]
        );
        assert_eq!(
            brain_key_accounts("OpenAI", "openai-realtime:gpt-realtime"),
            vec!["OPENAI_API_KEY"]
        );
        assert_eq!(
            brain_key_accounts("Local", ""),
            vec!["OPENAI_API_KEY"]
        );
    }

    #[test]
    fn codex_status_classification() {
        assert_eq!(classify_codex_status(0, "Logged in using ChatGPT"), ChatGptSignIn::Chatgpt);
        assert_eq!(classify_codex_status(0, "Logged in using an API key"), ChatGptSignIn::ApiKey);
        assert_eq!(classify_codex_status(1, "Not logged in"), ChatGptSignIn::SignedOut);
    }
}
