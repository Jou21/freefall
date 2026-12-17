use crate::providers::provider_named;
use crate::state::CaptureMode;

pub const PRIVATE_MODE_HINT: &str = "Private mode sends only the windows of one app you pick.";

/// Compute the ordered list of distinct companies that will receive screen/voice/text
/// data for the current settings.
pub fn recipients(
    provider_name: &str,
    live_provider: Option<&str>,
    openai_key_saved: bool,
    local_base_url: Option<&str>,
    voice_local: bool,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |name: &str| {
        if !out.iter().any(|existing| existing == name) {
            out.push(name.to_string());
        }
    };

    let p = provider_named(provider_name);
    if p.vendor == "ollama" {
        if let Some(url) = local_base_url
            && !is_loopback_url(url)
        {
            push("your local server host");
        }
    } else if let Some(company) = p.company {
        push(company);
    }

    if let Some(live) = live_provider {
        let lv = live.split(':').next().unwrap_or_default().to_ascii_lowercase();
        match lv.as_str() {
            "gemini" | "gemini-live" => push("Google"),
            "openai" | "openai-realtime" | "realtime" => push("OpenAI"),
            _ => {}
        }
    }

    // Cloud speech-to-text / safety checker uses OpenAI when a key is saved and voice is not local.
    if openai_key_saved && !voice_local && !p.scripted {
        push("OpenAI");
    }

    out
}

pub fn list_names(items: &[String]) -> String {
    match items.len() {
        0 => String::new(),
        1 => items[0].clone(),
        2 => format!("{} and {}", items[0], items[1]),
        _ => {
            let head = items[..items.len() - 1].join(", ");
            format!("{head}, and {}", items[items.len() - 1])
        }
    }
}

pub fn first_run_text(
    recipients: &[String],
    capture_mode: CaptureMode,
    shared_app: Option<&str>,
    voice_local: bool,
) -> String {
    let what = match (capture_mode, shared_app) {
        (CaptureMode::App, Some(app)) if !app.trim().is_empty() => {
            format!("only {app}'s windows, your voice and its text")
        }
        (CaptureMode::App, _) => "only your chosen app's windows, your voice and its text".to_string(),
        (CaptureMode::Screen, _) => {
            if voice_local {
                "your screen and the text of the app you are using".to_string()
            } else {
                "your screen, your voice and the text of the app you are using".to_string()
            }
        }
    };

    if recipients.is_empty() {
        format!("Freefall keeps {what} on this PC. Nothing is sent over the network.")
    } else {
        format!(
            "Freefall sends {what} to {}, while it is running.",
            list_names(recipients)
        )
    }
}

pub fn sending_text(
    recipients: &[String],
    capture_mode: CaptureMode,
    shared_app: Option<&str>,
) -> String {
    let scope = match (capture_mode, shared_app) {
        (CaptureMode::App, Some(app)) if !app.trim().is_empty() => format!("Sending {app}"),
        (CaptureMode::App, _) => "Private mode".to_string(),
        (CaptureMode::Screen, _) => "Sending whole screen".to_string(),
    };
    if recipients.is_empty() {
        format!("{scope} to this PC only")
    } else {
        format!("{scope} to {}", list_names(recipients))
    }
}

pub fn disclosure_accepted(accepted_recipients: &[String], current_recipients: &[String], legacy_accepted: bool) -> bool {
    if !legacy_accepted {
        return false;
    }
    current_recipients
        .iter()
        .all(|r| accepted_recipients.iter().any(|a| a == r))
}

pub fn disclosure_new_line(accepted_recipients: &[String], current_recipients: &[String]) -> Option<String> {
    let added: Vec<String> = current_recipients
        .iter()
        .filter(|r| !accepted_recipients.iter().any(|a| a == *r))
        .cloned()
        .collect();
    if added.is_empty() || accepted_recipients.is_empty() {
        None
    } else {
        Some(format!(
            "You switched to {}, which was not in your previous agreement.",
            list_names(&added)
        ))
    }
}

fn is_loopback_url(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://localhost")
        || lower.starts_with("https://127.0.0.1")
        || lower.starts_with("https://localhost")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gemini_disclosure_matches_screenshot_copy() {
        let r = recipients("Gemini", None, false, None, false);
        assert_eq!(r, vec!["Google"]);
        assert_eq!(
            first_run_text(&r, CaptureMode::Screen, None, false),
            "Freefall sends your screen, your voice and the text of the app you are using to Google, while it is running."
        );
    }

    #[test]
    fn switching_to_new_provider_invalidates_consent() {
        let accepted = vec!["Google".to_string()];
        let current = vec!["Anthropic".to_string()];
        assert!(!disclosure_accepted(&accepted, &current, true));
        assert!(disclosure_new_line(&accepted, &current).is_some());
    }

    #[test]
    fn local_and_demo_keep_recipients_empty_when_no_cloud_key() {
        assert!(recipients("Local", None, false, None, false).is_empty());
        assert!(recipients("Demo", None, true, None, false).is_empty());
    }
}
