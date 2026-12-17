//! Native Windows OS integrations: settings deep-links, permission checks,
//! HKCU startup toggle, running window app list, SAPI TTS, clipboard, microphones,
//! Codex CLI detection, and DWM/display affinity window styling.

use std::collections::BTreeSet;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use freefall_windows_ui_core::providers::{self, ChatGptSignIn};
use freefall_windows_ui_core::state::{AudioDeviceInfo, PermissionsState};

#[cfg(windows)]
mod imp {
    use super::*;
    use std::ffi::OsStr;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};

    use windows::Graphics::Capture::GraphicsCaptureSession;
    use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND, LPARAM, TRUE};
    use windows::Win32::Graphics::Dwm::{
        DWMWA_CLOAKED, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmGetWindowAttribute, DwmSetWindowAttribute,
    };
    use windows::Win32::Media::Audio::{
        HWAVEIN, WAVE_MAPPER, WAVEFORMATEX, WAVEHDR, WHDR_DONE, waveInAddBuffer, waveInClose,
        waveInGetDevCapsW, waveInGetNumDevs, waveInOpen, waveInPrepareHeader, waveInReset,
        waveInStart, waveInStop, waveInUnprepareHeader, WAVEINCAPSW,
    };
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW,
    };
    use windows::Win32::System::Threading::{
        CREATE_NO_WINDOW, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GWL_EXSTYLE, GetWindowLongPtrW, GetWindowThreadProcessId, IsWindowVisible,
        SW_SHOWNORMAL, SetWindowDisplayAffinity, SetWindowLongPtrW, WDA_EXCLUDEFROMCAPTURE,
        WDA_NONE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };
    use windows::core::{BOOL, PCWSTR, PSTR, PWSTR};

    const CF_UNICODETEXT_FORMAT: u32 = 13;

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn open_settings_pane(pane: &str) -> Result<(), String> {
        let uri = match pane {
            "microphone" | "Privacy_Microphone" => "ms-settings:privacy-microphone",
            "screen" | "Privacy_ScreenCapture" => "ms-settings:privacy-graphics",
            "accessibility" | "Privacy_Accessibility" => "ms-settings:easeofaccess",
            _ => "ms-settings:privacy",
        };
        let verb = wide("open");
        let target = wide(uri);
        // SAFETY: valid null-terminated UTF-16 strings for ShellExecuteW.
        let h = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(target.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (h.0 as isize) <= 32 {
            return Err(format!("Could not open Windows Settings ({uri})"));
        }
        Ok(())
    }

    fn registry_read_string(subkey: &str, value_name: &str) -> Option<String> {
        let sub = wide(subkey);
        let val = wide(value_name);
        let mut hkey = HKEY::default();
        unsafe {
            if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sub.as_ptr()), Some(0), KEY_READ, &mut hkey).is_err() {
                return None;
            }
            let mut size: u32 = 0;
            let status = RegQueryValueExW(hkey, PCWSTR(val.as_ptr()), None, None, None, Some(&mut size));
            if status.is_err() || size < 2 {
                let _ = RegCloseKey(hkey);
                return None;
            }
            let mut buf = vec![0u16; (size as usize) / 2 + 1];
            let mut bytes = size;
            let ok = RegQueryValueExW(
                hkey,
                PCWSTR(val.as_ptr()),
                None,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&mut bytes),
            )
            .is_ok();
            let _ = RegCloseKey(hkey);
            if !ok {
                return None;
            }
            let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..end]))
        }
    }

    pub fn check_permissions() -> PermissionsState {
        let consent = registry_read_string(
            r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone",
            "Value",
        );
        let mic_devices = unsafe { waveInGetNumDevs() };
        let mic_ok = mic_devices > 0 && consent.as_deref().is_none_or(|v| v.eq_ignore_ascii_case("Allow"));
        let mic_detail = if mic_devices == 0 {
            Some("No microphone input device detected.".to_string())
        } else if consent.as_deref().is_some_and(|v| v.eq_ignore_ascii_case("Deny")) {
            Some("Turn on Microphone access in Windows Settings > Privacy & security.".to_string())
        } else {
            None
        };

        let screen_ok = GraphicsCaptureSession::IsSupported().unwrap_or(true);
        // UI Automation runs in-process on Windows without a separate TCC grant;
        // elevated targets still require running elevated or clicking a normal window.
        let accessibility_ok = true;

        PermissionsState {
            microphone: mic_ok,
            screen: screen_ok,
            accessibility: accessibility_ok,
            microphone_detail: mic_detail,
        }
    }

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const RUN_VALUE: &str = "Freefall";

    pub fn get_launch_at_login() -> bool {
        registry_read_string(RUN_KEY, RUN_VALUE).is_some()
    }

    pub fn set_launch_at_login(enabled: bool) -> Result<bool, String> {
        let sub = wide(RUN_KEY);
        let name = wide(RUN_VALUE);
        let mut hkey = HKEY::default();
        unsafe {
            let open_err = RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(sub.as_ptr()),
                Some(0),
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                None,
                &mut hkey,
                None,
            );
            if open_err.is_err() {
                return Err(format!("Registry open failed: {:?}", open_err));
            }

            let result = if enabled {
                let exe = std::env::current_exe().map_err(|e| format!("current_exe: {e}"))?;
                let quoted = format!("\"{}\"", exe.display());
                let w = wide(&quoted);
                let bytes = std::slice::from_raw_parts(w.as_ptr().cast::<u8>(), w.len() * 2);
                let set_err = RegSetValueExW(hkey, PCWSTR(name.as_ptr()), Some(0), REG_SZ, Some(bytes));
                if set_err.is_err() {
                    Err(format!("Registry write failed: {:?}", set_err))
                } else {
                    Ok(())
                }
            } else {
                let _ = RegDeleteValueW(hkey, PCWSTR(name.as_ptr()));
                Ok(())
            };
            let _ = RegCloseKey(hkey);
            result?;
        }
        Ok(get_launch_at_login())
    }

    pub fn list_running_apps() -> Vec<String> {
        struct Ctx {
            own_pid: u32,
            names: BTreeSet<String>,
        }
        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            unsafe {
                if !IsWindowVisible(hwnd).as_bool() {
                    return TRUE;
                }
                let mut cloaked: u32 = 0;
                let _ = DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_CLOAKED,
                    (&raw mut cloaked).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
                if cloaked != 0 {
                    return TRUE;
                }
                let mut pid: u32 = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                let ctx = &mut *(lparam.0 as *mut Ctx);
                if pid == 0 || pid == ctx.own_pid {
                    return TRUE;
                }
                if let Ok(proc_handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                    let mut buf = [0u16; 512];
                    let mut len = buf.len() as u32;
                    if QueryFullProcessImageNameW(proc_handle, Default::default(), PWSTR(buf.as_mut_ptr()), &mut len)
                        .is_ok()
                    {
                        let os = std::ffi::OsString::from_wide(&buf[..len as usize]);
                        if let Some(stem) = Path::new(&os).file_stem().and_then(|s| s.to_str()) {
                            let lower = stem.to_ascii_lowercase();
                            if lower != "windowsterminal"
                                && lower != "applicationframehost"
                                && lower != "textinputhost"
                                && lower != "shellexperiencehost"
                            {
                                ctx.names.insert(stem.to_string());
                            }
                        }
                    }
                    let _ = windows::Win32::Foundation::CloseHandle(proc_handle);
                }
                TRUE
            }
        }
        let mut ctx = Ctx {
            own_pid: std::process::id(),
            names: BTreeSet::new(),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM((&raw mut ctx) as isize));
        }
        ctx.names.into_iter().collect()
    }

    pub fn list_microphones() -> Vec<AudioDeviceInfo> {
        let count = unsafe { waveInGetNumDevs() };
        let mut out = Vec::new();
        for i in 0..count {
            let mut caps = WAVEINCAPSW::default();
            let res = unsafe { waveInGetDevCapsW(i as usize, &mut caps, std::mem::size_of::<WAVEINCAPSW>() as u32) };
            if res == 0 {
                let pname = caps.szPname;
                let end = pname.iter().position(|&c| c == 0).unwrap_or(pname.len());
                let name = String::from_utf16_lossy(&pname[..end]).trim().to_string();
                if !name.is_empty() {
                    out.push(AudioDeviceInfo {
                        id: i.to_string(),
                        name,
                    });
                }
            }
        }
        out
    }

    pub fn copy_to_clipboard(text: &str) -> Result<(), String> {
        let w: Vec<u16> = OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect();
        let bytes = w.len() * 2;
        unsafe {
            OpenClipboard(None).map_err(|e| format!("OpenClipboard: {e}"))?;
            let _ = EmptyClipboard();
            let hmem: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, bytes).map_err(|e| {
                let _ = CloseClipboard();
                format!("GlobalAlloc: {e}")
            })?;
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                let _ = CloseClipboard();
                return Err("GlobalLock failed".into());
            }
            std::ptr::copy_nonoverlapping(w.as_ptr().cast::<u8>(), ptr.cast::<u8>(), bytes);
            let _ = GlobalUnlock(hmem);
            if SetClipboardData(CF_UNICODETEXT_FORMAT, Some(HANDLE(hmem.0))).is_err() {
                let _ = CloseClipboard();
                return Err("SetClipboardData failed".into());
            }
            let _ = CloseClipboard();
        }
        Ok(())
    }

    pub fn configure_dark_titlebar(hwnd_raw: isize) {
        let hwnd = HWND(hwnd_raw as *mut _);
        let dark: BOOL = TRUE;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&raw const dark).cast(),
                std::mem::size_of::<BOOL>() as u32,
            );
        }
    }

    pub fn configure_overlay_window(hwnd_raw: isize, exclude_from_capture: bool, click_through: bool) {
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            let affinity = if exclude_from_capture {
                WDA_EXCLUDEFROMCAPTURE
            } else {
                WDA_NONE
            };
            let _ = SetWindowDisplayAffinity(hwnd, affinity);
            let cur = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            let mut next = cur | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0;
            if click_through {
                next |= WS_EX_TRANSPARENT.0;
            } else {
                next &= !WS_EX_TRANSPARENT.0;
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next as isize);
        }
    }

    static SPEECH_CHILD: OnceLock<Mutex<Option<std::process::Child>>> = OnceLock::new();

    pub fn speak_reply(text: &str, voice: &str, rate: f64) {
        stop_speaking();
        let clean = text.replace('\'', "''");
        let sapi_rate = ((rate.clamp(0.0, 1.0) * 10.0) - 5.0).round() as i32;
        let voice_cmd = if voice.trim().is_empty() {
            String::new()
        } else {
            format!("$s.SelectVoice('{}');", voice.replace('\'', "''"))
        };
        let ps = format!(
            "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; {voice_cmd} $s.Rate={sapi_rate}; $s.Speak('{clean}')"
        );
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[allow(unused_imports)]
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW.0);
        if let Ok(child) = cmd.spawn() {
            let lock = SPEECH_CHILD.get_or_init(|| Mutex::new(None));
            if let Ok(mut guard) = lock.lock() {
                *guard = Some(child);
            }
        }
    }

    pub fn stop_speaking() {
        let lock = SPEECH_CHILD.get_or_init(|| Mutex::new(None));
        if let Ok(mut guard) = lock.lock()
            && let Some(mut child) = guard.take()
        {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    pub fn list_system_voices() -> Vec<String> {
        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-Command",
            "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | % { $_.VoiceInfo.Name }",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW.0);
        match cmd.output() {
            Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout)
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty())
                .collect(),
            _ => Vec::new(),
        }
    }

    /// Lightweight Windows audio level monitor using `waveIn` at 24 kHz mono PCM.
    /// Emits RMS levels [0..1] via `on_level` while active.
    pub struct MicMonitor {
        stop_flag: Arc<AtomicBool>,
        handle: Option<std::thread::JoinHandle<()>>,
    }

    impl MicMonitor {
        pub fn start(device_id: Option<&str>, mut on_level: impl FnMut(f64) + Send + 'static) -> Self {
            let stop_flag = Arc::new(AtomicBool::new(false));
            let flag = stop_flag.clone();
            let dev_idx: u32 = device_id
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(WAVE_MAPPER);
            let handle = std::thread::spawn(move || unsafe {
                let fmt = WAVEFORMATEX {
                    wFormatTag: 1, // PCM
                    nChannels: 1,
                    nSamplesPerSec: 24_000,
                    nAvgBytesPerSec: 48_000,
                    nBlockAlign: 2,
                    wBitsPerSample: 16,
                    cbSize: 0,
                };
                let mut hwi = HWAVEIN::default();
                if waveInOpen(Some(&raw mut hwi), dev_idx, &fmt, None, None, Default::default()) != 0 {
                    return;
                }
                const SAMPLES: usize = 960; // 40ms @ 24kHz
                let mut bufs = vec![vec![0i16; SAMPLES]; 2];
                let mut hdrs = [WAVEHDR::default(), WAVEHDR::default()];
                for i in 0..2 {
                    hdrs[i].lpData = PSTR(bufs[i].as_mut_ptr().cast());
                    hdrs[i].dwBufferLength = (SAMPLES * 2) as u32;
                    let _ = waveInPrepareHeader(hwi, &mut hdrs[i], std::mem::size_of::<WAVEHDR>() as u32);
                    let _ = waveInAddBuffer(hwi, &mut hdrs[i], std::mem::size_of::<WAVEHDR>() as u32);
                }
                let _ = waveInStart(hwi);
                while !flag.load(Ordering::Relaxed) {
                    for i in 0..2 {
                        if (hdrs[i].dwFlags & WHDR_DONE) != 0 {
                            let recorded = (hdrs[i].dwBytesRecorded as usize / 2).min(SAMPLES);
                            if recorded > 0 {
                                let sum_sq: f64 = bufs[i][..recorded]
                                    .iter()
                                    .map(|&s| {
                                        let v = s as f64 / 32768.0;
                                        v * v
                                    })
                                    .sum();
                                let rms = (sum_sq / recorded as f64).sqrt();
                                let level = (rms * 5.0).clamp(0.0, 1.0);
                                on_level(level);
                            }
                            hdrs[i].dwFlags &= !WHDR_DONE;
                            let _ = waveInAddBuffer(hwi, &mut hdrs[i], std::mem::size_of::<WAVEHDR>() as u32);
                        }
                    }
                    std::thread::sleep(Duration::from_millis(33));
                }
                let _ = waveInStop(hwi);
                let _ = waveInReset(hwi);
                for hdr in &mut hdrs {
                    let _ = waveInUnprepareHeader(hwi, hdr, std::mem::size_of::<WAVEHDR>() as u32);
                }
                let _ = waveInClose(hwi);
            });
            Self {
                stop_flag,
                handle: Some(handle),
            }
        }
    }

    impl Drop for MicMonitor {
        fn drop(&mut self) {
            self.stop_flag.store(true, Ordering::Relaxed);
            if let Some(h) = self.handle.take() {
                let _ = h.join();
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn open_settings_pane(_pane: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn check_permissions() -> PermissionsState {
        PermissionsState::default()
    }
    pub fn get_launch_at_login() -> bool {
        false
    }
    pub fn set_launch_at_login(enabled: bool) -> Result<bool, String> {
        Ok(enabled)
    }
    pub fn list_running_apps() -> Vec<String> {
        vec!["Notepad".into(), "Chrome".into(), "Explorer".into()]
    }
    pub fn list_microphones() -> Vec<AudioDeviceInfo> {
        Vec::new()
    }
    pub fn copy_to_clipboard(_text: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn configure_dark_titlebar(_hwnd: isize) {}
    pub fn configure_overlay_window(_hwnd: isize, _exclude: bool, _click_through: bool) {}
    pub fn speak_reply(_text: &str, _voice: &str, _rate: f64) {}
    pub fn stop_speaking() {}
    pub fn list_system_voices() -> Vec<String> {
        Vec::new()
    }
    pub struct MicMonitor;
    impl MicMonitor {
        pub fn start(_device_id: Option<&str>, _on_level: impl FnMut(f64) + Send + 'static) -> Self {
            Self
        }
    }
}

pub use imp::*;

/// Check `codex login status` on PATH (with Windows `.cmd` support) without reading
/// Codex's credential files directly.
pub fn check_codex_cli() -> ChatGptSignIn {
    let candidates = if cfg!(windows) {
        vec!["codex.cmd", "codex.exe", "codex"]
    } else {
        vec!["codex"]
    };
    for bin in candidates {
        let mut cmd = Command::new(bin);
        cmd.args(["login", "status"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let Ok(mut child) = cmd.spawn() else {
            continue;
        };
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    let out = child.wait_with_output().ok();
                    let text = out
                        .map(|o| {
                            let mut s = String::from_utf8_lossy(&o.stdout).into_owned();
                            s.push_str(&String::from_utf8_lossy(&o.stderr));
                            s
                        })
                        .unwrap_or_default();
                    return providers::classify_codex_status(status.code().unwrap_or(1), &text);
                }
                Ok(None) => {
                    if Instant::now() >= deadline {
                        let _ = child.kill();
                        let _ = child.wait();
                        return ChatGptSignIn::Unknown;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(_) => return ChatGptSignIn::Unknown,
            }
        }
    }
    ChatGptSignIn::Missing
}
