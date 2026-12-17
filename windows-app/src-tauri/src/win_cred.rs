//! Windows Credential Manager wrapper for Freefall API keys.
//! Keys are stored under target `Freefall:<ACCOUNT_NAME>` and never written to
//! config JSON or log files.

#[cfg(windows)]
mod imp {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;

    use windows::Win32::Foundation::{ERROR_NOT_FOUND, GetLastError};
    use windows::Win32::Security::Credentials::{
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW,
        CredWriteW,
    };
    use windows::core::PWSTR;

    fn target_wide(account: &str) -> Vec<u16> {
        let name = format!("Freefall:{account}");
        OsStr::new(&name).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn has(account: &str) -> bool {
        read(account).is_some()
    }

    pub fn read(account: &str) -> Option<String> {
        let target = target_wide(account);
        let mut cred_ptr: *mut CREDENTIALW = null_mut();
        // SAFETY: target is null-terminated UTF-16; CredFree releases cred_ptr on success.
        unsafe {
            if CredReadW(PWSTR(target.as_ptr().cast_mut()), CRED_TYPE_GENERIC, Some(0), &mut cred_ptr).is_err() {
                return None;
            }
            if cred_ptr.is_null() {
                return None;
            }
            let cred = &*cred_ptr;
            let len = cred.CredentialBlobSize as usize;
            let out = if len == 0 || cred.CredentialBlob.is_null() {
                None
            } else {
                let bytes = std::slice::from_raw_parts(cred.CredentialBlob, len);
                String::from_utf8(bytes.to_vec()).ok().filter(|s| !s.is_empty())
            };
            CredFree(cred_ptr.cast());
            out
        }
    }

    pub fn save(account: &str, value: &str) -> Result<(), String> {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return Err("API key cannot be empty".into());
        }
        let mut target = target_wide(account);
        let mut user: Vec<u16> = OsStr::new("Freefall")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let mut blob = trimmed.as_bytes().to_vec();
        let cred = CREDENTIALW {
            Flags: Default::default(),
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(target.as_mut_ptr()),
            Comment: PWSTR::null(),
            LastWritten: Default::default(),
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            AttributeCount: 0,
            Attributes: null_mut(),
            TargetAlias: PWSTR::null(),
            UserName: PWSTR(user.as_mut_ptr()),
        };
        // SAFETY: pointers remain valid for the synchronous CredWriteW call.
        let res = unsafe { CredWriteW(&cred, 0) };
        res.map_err(|e| format!("Windows Credential Manager write failed: {e}"))
    }

    pub fn delete(account: &str) -> Result<(), String> {
        let target = target_wide(account);
        // SAFETY: target is null-terminated UTF-16.
        let res = unsafe { CredDeleteW(PWSTR(target.as_ptr().cast_mut()), CRED_TYPE_GENERIC, Some(0)) };
        if let Err(e) = res {
            let err = unsafe { GetLastError() };
            if err != ERROR_NOT_FOUND {
                return Err(format!("Windows Credential Manager delete failed: {e}"));
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn has(_account: &str) -> bool {
        false
    }
    pub fn read(_account: &str) -> Option<String> {
        None
    }
    pub fn save(_account: &str, _value: &str) -> Result<(), String> {
        Err("Windows Credential Manager runs on Windows only".into())
    }
    pub fn delete(_account: &str) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::{delete, has, read, save};
