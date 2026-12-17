use serde::{Deserialize, Serialize};

/// The 7-step onboarding flow matching the macOS screens:
/// 1. microphone ("Let Freefall hear you")
/// 2. screen ("Let Freefall see your screen")
/// 3. accessibility ("Let Freefall use your apps")
/// 4. model ("Pick a model")
/// 5. share ("What Freefall sends") — consent gate
/// 6. try_it ("Try a dry run")
/// 7. say_hi ("Say hi")
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "snake_case")]
pub enum OnboardingStep {
    Microphone = 0,
    Screen = 1,
    Accessibility = 2,
    Model = 3,
    Share = 4,
    TryIt = 5,
    SayHi = 6,
}

impl OnboardingStep {
    pub const ALL: [Self; 7] = [
        Self::Microphone,
        Self::Screen,
        Self::Accessibility,
        Self::Model,
        Self::Share,
        Self::TryIt,
        Self::SayHi,
    ];

    pub fn number(self) -> usize {
        self as usize + 1
    }

    pub fn count() -> usize {
        Self::ALL.len()
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::Microphone => "microphone",
            Self::Screen => "screen",
            Self::Accessibility => "accessibility",
            Self::Model => "model",
            Self::Share => "share",
            Self::TryIt => "try_it",
            Self::SayHi => "say_hi",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|s| s.key() == key)
    }

    pub fn is_gate(self) -> bool {
        self == Self::Share
    }

    pub fn next_step(self) -> Option<Self> {
        Self::ALL.get(self as usize + 1).copied()
    }

    pub fn prev_step(self) -> Option<Self> {
        (self as usize)
            .checked_sub(1)
            .and_then(|idx| Self::ALL.get(idx).copied())
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct OnboardingFacts {
    pub consent_covered: bool,
    pub private_app_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingFlow {
    pub step: OnboardingStep,
    pub seen_share: bool,
    pub finished: bool,
}

impl Default for OnboardingFlow {
    fn default() -> Self {
        Self::new(OnboardingStep::Microphone)
    }
}

impl OnboardingFlow {
    pub fn new(step: OnboardingStep) -> Self {
        Self {
            step,
            seen_share: step == OnboardingStep::Share,
            finished: false,
        }
    }

    pub fn can_go_back(&self) -> bool {
        self.step != OnboardingStep::Microphone && !self.finished
    }

    pub fn can_continue(&self, facts: OnboardingFacts) -> bool {
        if self.finished {
            return false;
        }
        match self.step {
            OnboardingStep::Share => facts.consent_covered && facts.private_app_ready,
            OnboardingStep::SayHi => self.can_finish(facts),
            _ => true,
        }
    }

    /// Nothing may be sent (screen frames, audio, or dry-run requests) until the
    /// disclosure step was seen and consent covers every current recipient.
    pub fn may_send(&self, facts: OnboardingFacts) -> bool {
        facts.consent_covered && self.seen_share && self.step > OnboardingStep::Share
    }

    pub fn can_finish(&self, facts: OnboardingFacts) -> bool {
        facts.consent_covered && self.seen_share
    }

    pub fn can_enter(&self, target: OnboardingStep, facts: OnboardingFacts) -> bool {
        target <= OnboardingStep::Share || (facts.consent_covered && self.seen_share)
    }

    pub fn next(&mut self, facts: OnboardingFacts) -> bool {
        if !self.can_continue(facts) {
            return false;
        }
        if self.step == OnboardingStep::Share {
            self.seen_share = true;
        }
        let Some(next) = self.step.next_step() else {
            self.finished = true;
            return true;
        };
        if !self.can_enter(next, facts) {
            return false;
        }
        self.step = next;
        true
    }

    pub fn back(&mut self) -> bool {
        if !self.can_go_back() {
            return false;
        }
        if let Some(prev) = self.step.prev_step() {
            self.step = prev;
            true
        } else {
            false
        }
    }

    /// Skip advances on dry-run / say-hi or permission steps, but never past the share gate.
    pub fn skip(&mut self, facts: OnboardingFacts) -> bool {
        if self.step == OnboardingStep::Share || self.finished {
            return false;
        }
        if self.step < OnboardingStep::Share {
            return self.next(facts);
        }
        // On try_it -> say_hi; on say_hi -> finish (requires consent).
        self.next(facts)
    }

    pub fn resume(saved_key: Option<&str>, facts: OnboardingFacts) -> Self {
        let mut flow = Self::default();
        let Some(target) = saved_key.and_then(OnboardingStep::from_key) else {
            return flow;
        };
        while flow.step < target && flow.next(facts) {}
        flow
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seven_steps_match_screenshots() {
        assert_eq!(OnboardingStep::count(), 7);
        assert_eq!(OnboardingStep::Microphone.number(), 1);
        assert_eq!(OnboardingStep::Share.number(), 5);
        assert_eq!(OnboardingStep::TryIt.number(), 6);
        assert_eq!(OnboardingStep::SayHi.number(), 7);
    }

    #[test]
    fn share_gate_blocks_sending_without_consent() {
        let mut flow = OnboardingFlow::default();
        let no_consent = OnboardingFacts {
            consent_covered: false,
            private_app_ready: true,
        };
        // Steps 1..4 can advance to 5 (Share)
        for _ in 0..4 {
            assert!(flow.next(no_consent));
        }
        assert_eq!(flow.step, OnboardingStep::Share);
        assert!(!flow.may_send(no_consent));
        assert!(!flow.next(no_consent));
        assert!(!flow.skip(no_consent));
        assert_eq!(flow.step, OnboardingStep::Share);

        let consented = OnboardingFacts {
            consent_covered: true,
            private_app_ready: true,
        };
        assert!(flow.next(consented));
        assert_eq!(flow.step, OnboardingStep::TryIt);
        assert!(flow.may_send(consented));
    }

    #[test]
    fn resume_stops_at_share_without_consent() {
        let flow = OnboardingFlow::resume(
            Some("say_hi"),
            OnboardingFacts {
                consent_covered: false,
                private_app_ready: true,
            },
        );
        assert_eq!(flow.step, OnboardingStep::Share);
    }
}
