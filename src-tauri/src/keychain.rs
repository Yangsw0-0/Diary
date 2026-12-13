use crate::error::AppError;

fn unavailable() -> AppError {
    AppError::new("keychain", "钥匙串不可用或访问被拒绝")
}

#[cfg(target_os = "macos")]
mod native {
    use super::*;
    use std::{ffi::c_void, ptr};
    const SERVICE: &[u8] = b"com.yangsw.diary.network";
    const NOT_FOUND: i32 = -25300;
    type Item = *mut c_void;
    #[link(name = "Security", kind = "framework")]
    unsafe extern "C" {
        fn SecKeychainFindGenericPassword(
            keychain: Item,
            service_len: u32,
            service: *const u8,
            account_len: u32,
            account: *const u8,
            length: *mut u32,
            data: *mut Item,
            item: *mut Item,
        ) -> i32;
        fn SecKeychainAddGenericPassword(
            keychain: Item,
            service_len: u32,
            service: *const u8,
            account_len: u32,
            account: *const u8,
            size: u32,
            data: *const u8,
            item: *mut Item,
        ) -> i32;
        fn SecKeychainItemModifyAttributesAndData(
            item: Item,
            attrs: Item,
            length: u32,
            data: *const u8,
        ) -> i32;
        fn SecKeychainItemFreeContent(attrs: Item, data: Item) -> i32;
        fn SecKeychainItemDelete(item: Item) -> i32;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(item: Item);
    }
    struct Reference(Item);
    impl Drop for Reference {
        fn drop(&mut self) {
            unsafe { CFRelease(self.0) }
        }
    }
    fn find(
        keychain: Item,
        account: &str,
        data: *mut Item,
        size: *mut u32,
        item: *mut Item,
    ) -> i32 {
        unsafe {
            SecKeychainFindGenericPassword(
                keychain,
                SERVICE.len() as u32,
                SERVICE.as_ptr(),
                account.len() as u32,
                account.as_ptr(),
                size,
                data,
                item,
            )
        }
    }
    pub fn get(account: &str) -> Result<Option<String>, AppError> {
        get_from(ptr::null_mut(), account)
    }
    fn get_from(keychain: Item, account: &str) -> Result<Option<String>, AppError> {
        let mut data = ptr::null_mut();
        let mut size = 0;
        match find(keychain, account, &mut data, &mut size, ptr::null_mut()) {
            0 if !data.is_null() => {
                let result = std::str::from_utf8(unsafe {
                    std::slice::from_raw_parts(data.cast::<u8>(), size as usize)
                })
                .map(str::to_owned)
                .map_err(|_| unavailable());
                unsafe { SecKeychainItemFreeContent(ptr::null_mut(), data) };
                result.map(Some)
            }
            NOT_FOUND => Ok(None),
            _ => Err(unavailable()),
        }
    }
    pub fn exists(account: &str) -> Result<bool, AppError> {
        let mut item = ptr::null_mut();
        match find(
            ptr::null_mut(),
            account,
            ptr::null_mut(),
            ptr::null_mut(),
            &mut item,
        ) {
            0 if !item.is_null() => {
                let _reference = Reference(item);
                Ok(true)
            }
            NOT_FOUND => Ok(false),
            _ => Err(unavailable()),
        }
    }
    pub fn change(account: &str, secret: Option<&str>) -> Result<(), AppError> {
        change_in(ptr::null_mut(), account, secret)
    }
    fn change_in(keychain: Item, account: &str, secret: Option<&str>) -> Result<(), AppError> {
        let mut item = ptr::null_mut();
        let status = match (
            find(
                keychain,
                account,
                ptr::null_mut(),
                ptr::null_mut(),
                &mut item,
            ),
            secret,
        ) {
            (NOT_FOUND, None) => 0,
            (NOT_FOUND, Some(value)) => unsafe {
                SecKeychainAddGenericPassword(
                    keychain,
                    SERVICE.len() as u32,
                    SERVICE.as_ptr(),
                    account.len() as u32,
                    account.as_ptr(),
                    value.len() as u32,
                    value.as_ptr(),
                    ptr::null_mut(),
                )
            },
            (0, next) if !item.is_null() => {
                let reference = Reference(item);
                unsafe {
                    match next {
                        Some(value) => SecKeychainItemModifyAttributesAndData(
                            reference.0,
                            ptr::null_mut(),
                            value.len() as u32,
                            value.as_ptr(),
                        ),
                        None => SecKeychainItemDelete(reference.0),
                    }
                }
            }
            _ => return Err(unavailable()),
        };
        if status == 0 {
            Ok(())
        } else {
            Err(unavailable())
        }
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        use std::{
            ffi::{CString, c_char},
            os::unix::ffi::OsStrExt,
        };
        #[link(name = "Security", kind = "framework")]
        unsafe extern "C" {
            fn SecKeychainCreate(
                path: *const c_char,
                length: u32,
                password: *const u8,
                prompt_user: u8,
                access: Item,
                keychain: *mut Item,
            ) -> i32;
        }
        #[test]
        #[ignore = "requires an isolated macOS keychain test directory and security session"]
        fn writes_replaces_and_clears_synthetic_secret_in_project_test_keychain() {
            // Avoid touching the user's default keychain or persistent search list.
            // CI security sessions may refuse temporary keychains; the GUI lane runs this opt-in test.
            let directory = std::env::var_os("DIARY_KEYCHAIN_TEST_DIR")
                .expect("set DIARY_KEYCHAIN_TEST_DIR to an isolated directory");
            let path = std::path::PathBuf::from(directory)
                .join(format!("isolated-{}.keychain", std::process::id()));
            let name = CString::new(path.as_os_str().as_bytes()).unwrap();
            let password = b"synthetic-fixture-only";
            let mut keychain = ptr::null_mut();
            let status = unsafe {
                SecKeychainCreate(
                    name.as_ptr(),
                    password.len() as u32,
                    password.as_ptr(),
                    0,
                    ptr::null_mut(),
                    &mut keychain,
                )
            };
            assert_eq!(status, 0, "could not open isolated test keychain");
            let keychain = Reference(keychain);
            assert!(get_from(keychain.0, "fixture-a").unwrap().is_none());
            change_in(keychain.0, "fixture-a", Some("synthetic-alpha")).unwrap();
            assert_eq!(
                get_from(keychain.0, "fixture-a").unwrap().as_deref(),
                Some("synthetic-alpha")
            );
            assert!(get_from(keychain.0, "fixture-b").unwrap().is_none());
            change_in(keychain.0, "fixture-a", Some("synthetic-beta")).unwrap();
            assert_eq!(
                get_from(keychain.0, "fixture-a").unwrap().as_deref(),
                Some("synthetic-beta")
            );
            change_in(keychain.0, "fixture-a", None).unwrap();
            assert!(get_from(keychain.0, "fixture-a").unwrap().is_none());
        }
    }
}
#[cfg(not(target_os = "macos"))]
mod native {
    use super::*;
    pub fn get(_: &str) -> Result<Option<String>, AppError> {
        Err(unavailable())
    }
    pub fn exists(_: &str) -> Result<bool, AppError> {
        Err(unavailable())
    }
    pub fn change(_: &str, _: Option<&str>) -> Result<(), AppError> {
        Err(unavailable())
    }
}
pub use native::{change, exists, get};
