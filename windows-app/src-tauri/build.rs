fn main() {
    let has_llvm_rc = std::process::Command::new("llvm-rc")
        .arg("/?")
        .output()
        .is_ok();
    if cfg!(not(target_os = "windows")) && !has_llvm_rc {
        // `tauri-winres` panics inside `try_build` when cross-compiling on a
        // non-Windows host without `llvm-rc`, AFTER `tauri-build` has already
        // generated ACL permissions and env vars needed for `cargo check`.
        let res = std::panic::catch_unwind(|| tauri_build::try_build(tauri_build::Attributes::default()));
        match res {
            Ok(Ok(())) => {}
            Ok(Err(e)) => panic!("tauri_build failed: {e:#}"),
            Err(_) => {
                println!(
                    "cargo:warning=Cross-checking on non-Windows host without `llvm-rc`: skipped .res icon embedding."
                );
            }
        }
    } else {
        tauri_build::build();
    }
}
