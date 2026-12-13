use crate::{
    diary_storage::{self, DiaryDate},
    error::AppError,
    workspace::WorkspaceState,
};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};
use tauri::State;

const LIMIT: u64 = 24 * 1024 * 1024;

#[derive(Serialize)]
pub struct Sidecar {
    json: String,
    revision: String,
}

pub fn directory(base: &Path, name: &str, create: bool) -> Result<PathBuf, AppError> {
    let path = base.join(name);
    if create {
        match fs::create_dir(&path) {
            Ok(()) => (),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => (),
            Err(e) => return Err(AppError::from_io(e)),
        }
    }
    match fs::symlink_metadata(&path) {
        Ok(meta) if !meta.is_dir() || meta.file_type().is_symlink() => {
            Err(AppError::new("permission_denied", "记录目录必须是真实目录"))
        }
        Err(e) if e.kind() != ErrorKind::NotFound => Err(AppError::from_io(e)),
        _ => Ok(path),
    }
}

fn path(root: &Path, date: Option<&DiaryDate>, create: bool) -> Result<PathBuf, AppError> {
    let Some(date) = date else {
        return Ok(root.join("Footprints.json"));
    };
    Ok(
        directory(&directory(root, "Echoes", create)?, date.year(), create)?
            .join(format!("{}.json", date.as_str())),
    )
}

pub fn checked_file(path: &Path) -> Result<(), AppError> {
    match fs::symlink_metadata(path) {
        Ok(m) if !m.is_file() || m.file_type().is_symlink() => {
            Err(AppError::new("permission_denied", "记录文件必须是普通文件"))
        }
        Err(e) if e.kind() != ErrorKind::NotFound => Err(AppError::from_io(e)),
        _ => Ok(()),
    }
}

fn read(path: &Path) -> Result<Option<Sidecar>, AppError> {
    checked_file(path)?;
    let file = match crate::platform::open_read_no_follow(path) {
        Ok(file) => file,
        Err(e) if e.code == "not_found" => return Ok(None),
        Err(e) => return Err(e),
    };
    if !file.metadata().map_err(AppError::from_io)?.is_file() {
        return Err(AppError::new("invalid_data", "记录文件不是普通文件"));
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::from_io)?;
    let revision = diary_storage::revision(&bytes);
    let json = String::from_utf8(bytes).map_err(|_| invalid())?;
    if json.len() as u64 > LIMIT {
        return Err(invalid());
    }
    Ok(Some(Sidecar { revision, json }))
}

fn invalid() -> AppError {
    AppError::new("invalid_data", "记录格式无效、版本未知或文件超过 24 MiB")
}

fn validate(json: &str, echo: bool) -> Result<Value, AppError> {
    if json.len() as u64 > LIMIT {
        return Err(invalid());
    }
    let document: Value = serde_json::from_str(json).map_err(|_| invalid())?;
    let collections = if echo {
        &["threads"][..]
    } else {
        &["categories", "items"][..]
    };
    if document["version"].as_u64() != Some(1)
        || collections.iter().any(|name| !document[name].is_array())
        || (echo && !document["diaryId"].as_str().is_some_and(valid_id))
    {
        return Err(invalid());
    }
    Ok(document)
}

pub fn valid_id(id: &str) -> bool {
    id.len() >= 12 && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

pub fn same_root(root: &Path, expected: &str) -> Result<(), AppError> {
    if root == Path::new(expected) {
        Ok(())
    } else {
        Err(AppError::new("conflict", "日记文件夹已切换"))
    }
}

#[cfg(target_os = "macos")]
mod identity {
    use super::*;
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    const ATTR: &std::ffi::CStr = c"com.yangsw.diary.echo-id";

    pub fn get(path: &Path) -> Result<Option<String>, AppError> {
        let name = CString::new(path.as_os_str().as_bytes()).map_err(|_| invalid())?;
        let mut out = [0u8; 64];
        let size = unsafe {
            libc::getxattr(
                name.as_ptr(),
                ATTR.as_ptr(),
                out.as_mut_ptr().cast(),
                out.len(),
                0,
                libc::XATTR_NOFOLLOW,
            )
        };
        if size < 0 {
            let error = std::io::Error::last_os_error();
            return if matches!(
                error.raw_os_error(),
                Some(libc::ENOATTR | libc::ENOENT | libc::ENOTSUP)
            ) {
                Ok(None)
            } else {
                Err(AppError::from_io(error))
            };
        }
        let id = std::str::from_utf8(&out[..size as usize]).map_err(|_| invalid())?;
        if !valid_id(id) {
            return Err(invalid());
        }
        Ok(Some(id.to_owned()))
    }

    pub fn set(path: &Path, id: &str) -> Result<(), AppError> {
        let name = CString::new(path.as_os_str().as_bytes()).map_err(|_| invalid())?;
        if unsafe {
            libc::setxattr(
                name.as_ptr(),
                ATTR.as_ptr(),
                id.as_ptr().cast(),
                id.len(),
                0,
                libc::XATTR_NOFOLLOW | libc::XATTR_CREATE,
            )
        } < 0
        {
            return Err(AppError::from_io(std::io::Error::last_os_error()));
        }
        Ok(())
    }
}

#[cfg(not(target_os = "macos"))]
mod identity {
    use super::*;
    pub fn get(_: &Path) -> Result<Option<String>, AppError> {
        Ok(None)
    }
    pub fn set(_: &Path, _: &str) -> Result<(), AppError> {
        Err(AppError::new("unsupported", "回响绑定目前适用于 macOS"))
    }
}

pub fn transfer_identity(source: &Path, temporary: &Path) -> Result<(), AppError> {
    if let Some(id) = identity::get(source)? {
        identity::set(temporary, &id)?;
    }
    Ok(())
}

fn diary_identity(root: &Path, date: &DiaryDate) -> Result<Option<String>, AppError> {
    let year = directory(root, date.year(), false)?;
    let file = year.join(date.file_name());
    checked_file(&file)?;
    identity::get(&file)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarRead {
    file: Option<Sidecar>,
    diary_id: Option<String>,
}

#[tauri::command]
pub async fn read_sidecar(
    state: State<'_, WorkspaceState>,
    root: String,
    date: Option<String>,
) -> Result<SidecarRead, AppError> {
    let workspace = state.inner().clone();
    let date = date.as_deref().map(DiaryDate::parse).transpose()?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|selected| {
            same_root(selected, &root)?;
            Ok(SidecarRead {
                file: read(&path(selected, date.as_ref(), false)?)?,
                diary_id: date
                    .as_ref()
                    .map(|d| diary_identity(selected, d))
                    .transpose()?
                    .flatten(),
            })
        })
    })
    .await
    .map_err(|_| AppError::new("unexpected", "无法读取记录"))?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarWrite {
    root: String,
    date: Option<String>,
    json: String,
    expected_revision: Option<String>,
    diary_revision: Option<String>,
    rebind: bool,
}

fn save(root: &Path, date: Option<&DiaryDate>, input: &SidecarWrite) -> Result<Sidecar, AppError> {
    let document = validate(&input.json, date.is_some())?;
    let destination = path(root, date, false)?;
    let check = || {
        let current = read(&path(root, date, false)?)?;
        if current.as_ref().map(|f| f.revision.as_str()) != input.expected_revision.as_deref() {
            return Err(AppError::new(
                "conflict",
                "记录已被外部修改。请先复制草稿，再重读磁盘版本",
            ));
        }
        if let Some(file) = current {
            let old = validate(&file.json, date.is_some())?;
            if date.is_some() && !input.rebind && old["diaryId"] != document["diaryId"] {
                return Err(AppError::new("conflict", "这份回响需要确认重新关联"));
            }
        }
        Ok(())
    };
    check()?;
    if let Some(date) = date {
        let entry = diary_storage::read(root, date)?;
        let id = document["diaryId"].as_str().ok_or_else(invalid)?;
        match diary_identity(root, date)? {
            Some(existing) if existing == id => (),
            Some(_) => return Err(AppError::new("conflict", "日记已绑定另一组回响")),
            None if input.diary_revision.as_deref() == Some(&entry.revision) => {
                identity::set(&root.join(date.year()).join(date.file_name()), id)?;
            }
            None => {
                return Err(AppError::new(
                    "conflict",
                    "日记正文已变更，请保存并重新打开后再关联",
                ));
            }
        }
    }
    path(root, date, true)?;
    diary_storage::atomic_write_checked(
        &destination,
        input.json.as_bytes(),
        check,
        input.expected_revision.is_none(),
    )?;
    Ok(Sidecar {
        revision: diary_storage::revision(input.json.as_bytes()),
        json: input.json.clone(),
    })
}

#[tauri::command]
pub async fn save_sidecar(
    state: State<'_, WorkspaceState>,
    input: SidecarWrite,
) -> Result<Sidecar, AppError> {
    let workspace = state.inner().clone();
    let date = input.date.as_deref().map(DiaryDate::parse).transpose()?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|root| {
            same_root(root, &input.root)?;
            save(root, date.as_ref(), &input)
        })
    })
    .await
    .map_err(|_| AppError::new("unexpected", "无法保存记录"))?
}

/// Keep the previous copy if migration is interrupted or the destination has history.
pub fn move_echo(root: &Path, old: &DiaryDate, new: &DiaryDate) -> Result<(), AppError> {
    if old == new {
        return Ok(());
    }
    let source = path(root, Some(old), false)?;
    let Some(file) = read(&source)? else {
        return Ok(());
    };
    let id = diary_identity(root, new)?;
    if validate(&file.json, true)?["diaryId"].as_str() != id.as_deref() {
        return Ok(());
    }
    let destination = path(root, Some(new), true)?;
    if let Some(existing) = read(&destination)? {
        if existing.revision == file.revision {
            return Ok(());
        }
        return Err(AppError::new("conflict", "目标日期有待恢复的回响"));
    }
    diary_storage::atomic_write_checked(
        &destination,
        file.json.as_bytes(),
        || {
            if read(&destination)?.is_some() {
                return Err(AppError::new("conflict", "目标日期有待恢复的回响"));
            }
            Ok(())
        },
        true,
    )?;
    // Retain the original as a recovery copy. Its diary identity no longer exists at the old date.
    Ok(())
}

#[tauri::command]
pub async fn bind_related_diary(
    state: State<'_, WorkspaceState>,
    root: String,
    date: String,
    revision: String,
    id: String,
) -> Result<String, AppError> {
    let workspace = state.inner().clone();
    let date = DiaryDate::parse(&date)?;
    if !valid_id(&id) {
        return Err(invalid());
    }
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|selected| {
            same_root(selected, &root)?;
            let entry = diary_storage::read(selected, &date)?;
            if entry.revision != revision {
                return Err(AppError::new("conflict", "日记已修改，请重新打开后关联"));
            }
            if let Some(old) = diary_identity(selected, &date)? {
                return Ok(old);
            }
            identity::set(&selected.join(date.year()).join(date.file_name()), &id)?;
            Ok(id)
        })
    })
    .await
    .map_err(|_| invalid())?
}
#[tauri::command]
pub async fn locate_related_diary(
    state: State<'_, WorkspaceState>,
    root: String,
    date: String,
    id: String,
) -> Result<Option<String>, AppError> {
    let workspace = state.inner().clone();
    let date = DiaryDate::parse(&date)?;
    if !valid_id(&id) {
        return Err(invalid());
    }
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|selected| {
            same_root(selected, &root)?;
            if diary_identity(selected, &date)?.as_deref() == Some(&id) {
                return Ok(Some(date.as_str().to_owned()));
            }
            let mut matches = Vec::new();
            for year in fs::read_dir(selected).map_err(AppError::from_io)?.flatten() {
                let name = year.file_name();
                let name = name.to_string_lossy();
                if name.len() != 4
                    || !name.bytes().all(|b| b.is_ascii_digit())
                    || !year.file_type().is_ok_and(|ty| ty.is_dir())
                {
                    continue;
                }
                let Ok(entries) = fs::read_dir(directory(selected, &name, false)?) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    let Some(candidate) = name
                        .strip_suffix(".md")
                        .and_then(|value| DiaryDate::parse(value).ok())
                    else {
                        continue;
                    };
                    if candidate.year() != year.file_name().to_string_lossy() {
                        continue;
                    }
                    if diary_identity(selected, &candidate)
                        .ok()
                        .flatten()
                        .as_deref()
                        == Some(&id)
                    {
                        matches.push(candidate.as_str().to_owned());
                    }
                    if matches.len() > 1 {
                        return Ok(None);
                    }
                }
            }
            Ok(matches.pop())
        })
    })
    .await
    .map_err(|_| invalid())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diary_storage::RevisionExpectation;
    struct Fixture(PathBuf);
    impl Fixture {
        fn new(label: &str) -> Self {
            let root =
                std::env::temp_dir().join(format!("diary-sidecars-{}-{label}", std::process::id()));
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn input(root: &Path, date: Option<&DiaryDate>, json: &str) -> SidecarWrite {
        SidecarWrite {
            root: root.to_string_lossy().to_string(),
            date: date.map(|d| d.as_str().to_owned()),
            json: json.to_owned(),
            expected_revision: None,
            diary_revision: None,
            rebind: false,
        }
    }

    #[test]
    fn does_not_create_files_on_read_and_fails_closed_on_conflict_and_corruption() {
        let fixture = Fixture::new("conflicts");
        let root = &fixture.0;
        let target = path(root, None, false).unwrap();
        assert!(read(&target).unwrap().is_none());
        assert_eq!(fs::read_dir(root).unwrap().count(), 0);
        let first = input(root, None, r#"{"version":1,"categories":[],"items":[]}"#);
        let stored = save(root, None, &first).unwrap();
        assert_eq!(save(root, None, &first).err().unwrap().code, "conflict");
        let corrupt = r#"{"version":9,"categories":[],"items":[]}"#;
        fs::write(&target, corrupt).unwrap();
        let mut forced = first;
        forced.expected_revision = Some(diary_storage::revision(corrupt.as_bytes()));
        assert!(save(root, None, &forced).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), corrupt);
        assert_ne!(read(&target).unwrap().unwrap().revision, stored.revision);
        assert!(same_root(root, "/different-workspace").is_err());
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn echo_binding_preserves_markdown_then_follows_rename_but_not_recreation() {
        let fixture = Fixture::new("lifecycle");
        let root = &fixture.0;
        let day = DiaryDate::parse("2026-12-13").unwrap();
        let moved = DiaryDate::parse("2025-02-28").unwrap();
        let source = "# 2026-12-13\n\n合成文本\n";
        let entry = diary_storage::save(root, &day, source, RevisionExpectation::New).unwrap();
        let markdown_path = root.join(day.year()).join(day.file_name());
        let before = fs::metadata(&markdown_path).unwrap().modified().unwrap();
        let mut first = input(
            root,
            Some(&day),
            r#"{"version":1,"diaryId":"a1234567-89ab-cdef","threads":[]}"#,
        );
        first.diary_revision = Some(entry.revision.clone());
        let saved = save(root, Some(&day), &first).unwrap();
        assert_eq!(fs::read_to_string(&markdown_path).unwrap(), source);
        assert_eq!(
            fs::metadata(&markdown_path).unwrap().modified().unwrap(),
            before
        );
        let edited = diary_storage::save(
            root,
            &day,
            "# 2026-12-13\n\n改写文本\n",
            RevisionExpectation::Match {
                revision: entry.revision,
            },
        )
        .unwrap();
        assert_eq!(
            diary_identity(root, &day).unwrap().as_deref(),
            Some("a1234567-89ab-cdef")
        );
        let renamed =
            diary_storage::rename(root, &day, "# 2025-02-28\n\n改写文本\n", &edited.revision)
                .unwrap();
        assert_eq!(
            diary_identity(root, &moved).unwrap().as_deref(),
            Some("a1234567-89ab-cdef")
        );
        assert_eq!(
            read(&path(root, Some(&moved), false).unwrap())
                .unwrap()
                .unwrap()
                .revision,
            saved.revision
        );
        assert!(
            read(&path(root, Some(&day), false).unwrap())
                .unwrap()
                .is_some()
        );
        diary_storage::trash(root, &moved, &renamed.revision).unwrap();
        diary_storage::save(root, &moved, &renamed.markdown, RevisionExpectation::New).unwrap();
        assert!(diary_identity(root, &moved).unwrap().is_none());
        assert!(
            read(&path(root, Some(&moved), false).unwrap())
                .unwrap()
                .is_some()
        );
        assert!(save(root, Some(&day), &first).is_err());
    }

    #[test]
    #[cfg(unix)]
    fn rejects_sidecar_links_and_directory_links() {
        let fixture = Fixture::new("links");
        let root = &fixture.0;
        fs::write(root.join("sentinel"), "unchanged").unwrap();
        std::os::unix::fs::symlink(root.join("sentinel"), root.join("Footprints.json")).unwrap();
        std::os::unix::fs::symlink(root, root.join("Echoes")).unwrap();
        assert!(read(&path(root, None, false).unwrap()).is_err());
        assert!(path(root, Some(&DiaryDate::parse("2024-02-29").unwrap()), true).is_err());
        assert_eq!(
            fs::read_to_string(root.join("sentinel")).unwrap(),
            "unchanged"
        );
    }
}

fn recovery_dir(root: &Path, create: bool) -> Result<PathBuf, AppError> {
    directory(&directory(root, "Echoes", create)?, "Recovery", create)
}
#[tauri::command]
pub async fn archive_echo(
    state: State<'_, WorkspaceState>,
    root: String,
    date: String,
    expected_revision: String,
) -> Result<(), AppError> {
    let workspace = state.inner().clone();
    let day = DiaryDate::parse(&date)?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|selected| {
            same_root(selected, &root)?;
            let source = path(selected, Some(&day), false)?;
            let file =
                read(&source)?.ok_or_else(|| AppError::new("not_found", "找不到要隔离的回响"))?;
            if file.revision != expected_revision {
                return Err(AppError::new("conflict", "回响已被外部修改，请重新读取"));
            }
            let target =
                recovery_dir(selected, true)?.join(format!("{}-{}.json", date, file.revision));
            if let Some(recovered) = read(&target)? {
                if recovered.revision != file.revision {
                    return Err(AppError::new("conflict", "恢复区已有不同内容"));
                }
            } else {
                diary_storage::atomic_write_checked(
                    &target,
                    file.json.as_bytes(),
                    || checked_file(&target),
                    true,
                )?;
            }
            if read(&source)?.as_ref().map(|value| value.revision.as_str()) != Some(&file.revision)
            {
                return Err(AppError::new("conflict", "原文件已有更新，恢复副本已保留"));
            }
            fs::remove_file(source).map_err(AppError::from_io)
        })
    })
    .await
    .map_err(|_| invalid())?
}

#[derive(Serialize)]
pub struct RecoverableEcho {
    key: String,
    date: String,
}
fn valid_archive_key(key: &str) -> bool {
    key.len() == 75
        && key.is_ascii()
        && key.as_bytes()[10] == b'-'
        && DiaryDate::parse(&key[..10]).is_ok()
        && key.as_bytes()[11..].iter().all(u8::is_ascii_hexdigit)
}

#[tauri::command]
pub async fn list_recoverable_echoes(
    state: State<'_, WorkspaceState>,
    root: String,
) -> Result<Vec<RecoverableEcho>, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|selected| {
            same_root(selected, &root)?;
            let dir = recovery_dir(selected, false)?;
            let mut records = Vec::new();
            match fs::read_dir(dir) {
                Ok(entries) => {
                    for entry in entries.flatten().take(1200) {
                        let name = entry.file_name();
                        let name = name.to_string_lossy();
                        if let Some(key) = name
                            .strip_suffix(".json")
                            .filter(|key| valid_archive_key(key))
                            && entry.file_type().is_ok_and(|kind| kind.is_file())
                        {
                            records.push(RecoverableEcho {
                                key: key.to_owned(),
                                date: key[..10].to_owned(),
                            });
                        }
                    }
                }
                Err(e) if e.kind() == ErrorKind::NotFound => (),
                Err(e) => return Err(AppError::from_io(e)),
            }
            records.sort_unstable_by(|a, b| b.key.cmp(&a.key));
            Ok(records)
        })
    })
    .await
    .map_err(|_| invalid())?
}

#[tauri::command]
pub async fn read_recoverable_echo(
    state: State<'_, WorkspaceState>,
    root: String,
    key: String,
) -> Result<Sidecar, AppError> {
    if !valid_archive_key(&key) {
        return Err(invalid());
    }
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|selected| {
            same_root(selected, &root)?;
            let archived = read(&recovery_dir(selected, false)?.join(format!("{key}.json")))?
                .ok_or_else(|| AppError::new("not_found", "找不到此恢复副本"))?;
            if archived.revision != key[11..] {
                return Err(AppError::new("conflict", "恢复副本校验失败"));
            }
            Ok(archived)
        })
    })
    .await
    .map_err(|_| invalid())?
}
