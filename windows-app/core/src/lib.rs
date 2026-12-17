//! OS-neutral core for the Freefall Windows desktop UI.
//!
//! Keeps zero GUI or Windows-only dependencies so every rule (onboarding gates,
//! disclosure recipients, provider specs, safety confirmation settle guard,
//! task history filtering, and config defaults) runs in `cargo test` on any OS.

pub mod disclosure;
pub mod onboarding;
pub mod providers;
pub mod state;
