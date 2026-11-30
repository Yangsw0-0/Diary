use crate::{diary_storage, error::AppError, workspace::WorkspaceState};
use serde::Serialize;
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::{
    State,
    ipc::{InvokeBody, Request, Response},
};
const MAX: usize = 20 * 1024 * 1024;
const TOTAL: u64 = 100 * 1024 * 1024;
#[derive(Serialize)]
pub struct FontEntry {
    id: String,
    name: String,
    size: u64,
}
fn invalid() -> AppError {
    AppError::new(
        "invalid_font",
        "字体格式、路径或大小无效（单个20MiB、总100MiB、最多30个）",
    )
}
fn folder(root: &Path, create: bool) -> Result<Option<PathBuf>, AppError> {
    let path = root.join(".diary-fonts");
    match fs::symlink_metadata(&path) {
        Ok(meta) if !meta.is_dir() || meta.file_type().is_symlink() => Err(invalid()),
        Ok(_) => Ok(Some(path)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if create {
                fs::create_dir(&path).map_err(AppError::from_io)?;
                Ok(Some(path))
            } else {
                Ok(None)
            }
        }
        Err(e) => Err(AppError::from_io(e)),
    }
}
fn decode_id(id: &str) -> Result<(String, &str), AppError> {
    let (stem, ext) = id.rsplit_once('.').ok_or_else(invalid)?;
    let (hash, encoded) = stem.split_once('-').ok_or_else(invalid)?;
    if hash.len() != 64
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        || encoded.is_empty()
        || encoded.len() > 128
        || !encoded.len().is_multiple_of(2)
        || !["ttf", "otf", "woff", "woff2"].contains(&ext)
    {
        return Err(invalid());
    }
    let bytes = encoded
        .as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| {
            u8::from_str_radix(std::str::from_utf8(p).unwrap_or(""), 16).map_err(|_| invalid())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let name = String::from_utf8(bytes).map_err(|_| invalid())?;
    if name.is_empty()
        || name
            .chars()
            .any(|c| c.is_control() || c == '/' || c == '\\')
    {
        return Err(invalid());
    }
    Ok((format!("{name}.{ext}"), ext))
}
fn valid(bytes: &[u8], ext: &str) -> bool {
    bytes.len() >= 12
        && bytes.len() <= MAX
        && match ext {
            "ttf" => bytes.starts_with(&[0, 1, 0, 0]) || bytes.starts_with(b"true"),
            "otf" => bytes.starts_with(b"OTTO"),
            "woff" => bytes.starts_with(b"wOFF"),
            "woff2" => bytes.starts_with(b"wOF2"),
            _ => false,
        }
}
fn list(root: &Path) -> Result<Vec<FontEntry>, AppError> {
    let Some(dir) = folder(root, false)? else {
        return Ok(vec![]);
    };
    let mut fonts = vec![];
    for entry in fs::read_dir(dir).map_err(AppError::from_io)? {
        let entry = entry.map_err(AppError::from_io)?;
        let id = entry.file_name().to_string_lossy().into_owned();
        if id.starts_with('.') {
            continue;
        }
        let (name, _) = decode_id(&id)?;
        let meta = fs::symlink_metadata(entry.path()).map_err(AppError::from_io)?;
        if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > MAX as u64 {
            return Err(invalid());
        }
        fonts.push(FontEntry {
            id,
            name,
            size: meta.len(),
        });
        if fonts.len() > 30 {
            return Err(invalid());
        }
    }
    if fonts.iter().map(|f| f.size).sum::<u64>() > TOTAL {
        return Err(invalid());
    }
    fonts.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(fonts)
}
fn read(root: &Path, id: &str) -> Result<Vec<u8>, AppError> {
    let (_, ext) = decode_id(id)?;
    let dir = folder(root, false)?.ok_or_else(invalid)?;
    let file = crate::platform::open_read_no_follow(&dir.join(id))?;
    if !file.metadata().map_err(AppError::from_io)?.is_file() {
        return Err(invalid());
    }
    let mut bytes = vec![];
    file.take(MAX as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::from_io)?;
    if !valid(&bytes, ext) || id.split('-').next() != Some(diary_storage::revision(&bytes).as_str())
    {
        return Err(invalid());
    }
    Ok(bytes)
}
fn import(root: &Path, name: &str, bytes: &[u8]) -> Result<FontEntry, AppError> {
    let (stem, ext) = name.rsplit_once('.').ok_or_else(invalid)?;
    let ext = ext.to_ascii_lowercase();
    if name
        .chars()
        .any(|c| c == '/' || c == '\\' || c.is_control())
        || !valid(bytes, &ext)
    {
        return Err(invalid());
    }
    let hash = diary_storage::revision(bytes);
    let fonts = list(root)?;
    if let Some(font) = fonts.iter().find(|f| f.id.starts_with(&format!("{hash}-"))) {
        return Ok(FontEntry {
            id: font.id.clone(),
            name: font.name.clone(),
            size: font.size,
        });
    }
    if fonts.len() >= 30 || fonts.iter().map(|f| f.size).sum::<u64>() + bytes.len() as u64 > TOTAL {
        return Err(invalid());
    }
    let short = stem.chars().take(16).collect::<String>();
    let encoded = short
        .as_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let id = format!("{hash}-{encoded}.{ext}");
    let (name, _) = decode_id(&id)?;
    let dir = folder(root, true)?.ok_or_else(invalid)?;
    diary_storage::atomic_write_checked(
        &dir.join(&id),
        bytes,
        || {
            folder(root, false)?;
            Ok(())
        },
        true,
    )?;
    Ok(FontEntry {
        id,
        name,
        size: bytes.len() as u64,
    })
}
fn check_root(root: &Path, expected: Option<&str>) -> Result<(), AppError> {
    if expected.is_some_and(|s| s != root.to_string_lossy()) {
        return Err(AppError::new("conflict", "日记目录已切换，字体操作已取消"));
    }
    Ok(())
}
#[tauri::command]
pub async fn list_fonts(
    state: State<'_, WorkspaceState>,
    expected_root: Option<String>,
) -> Result<Vec<FontEntry>, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|root| {
            check_root(root, expected_root.as_deref())?;
            list(root)
        })
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))?
}
#[tauri::command]
pub async fn read_font(
    state: State<'_, WorkspaceState>,
    id: String,
    expected_root: Option<String>,
) -> Result<Response, AppError> {
    let workspace = state.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|r| {
            check_root(r, expected_root.as_deref())?;
            read(r, &id)
        })
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))??;
    Ok(Response::new(bytes))
}
#[tauri::command]
pub async fn remove_font(
    state: State<'_, WorkspaceState>,
    id: String,
    expected_root: Option<String>,
) -> Result<(), AppError> {
    decode_id(&id)?;
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|root| {
            check_root(root, expected_root.as_deref())?;
            let dir = folder(root, false)?.ok_or_else(invalid)?;
            let path = dir.join(id);
            let meta = fs::symlink_metadata(&path).map_err(AppError::from_io)?;
            if !meta.is_file() || meta.file_type().is_symlink() {
                return Err(invalid());
            }
            fs::remove_file(path).map_err(AppError::from_io)
        })
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))?
}
#[tauri::command]
pub async fn import_font(
    state: State<'_, WorkspaceState>,
    request: Request<'_>,
) -> Result<FontEntry, AppError> {
    let encoded_root = request
        .headers()
        .get("x-diary-font-root")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(invalid)?;
    if encoded_root.is_empty() || encoded_root.len() > 8192 || !encoded_root.len().is_multiple_of(2)
    {
        return Err(invalid());
    }
    let root_bytes = encoded_root
        .as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| {
            u8::from_str_radix(std::str::from_utf8(p).unwrap_or(""), 16).map_err(|_| invalid())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let expected_root = String::from_utf8(root_bytes).map_err(|_| invalid())?;
    let encoded = request
        .headers()
        .get("x-diary-font-name")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(invalid)?;
    if encoded.len() > 1024 || !encoded.len().is_multiple_of(2) {
        return Err(invalid());
    }
    let bytes = encoded
        .as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| {
            u8::from_str_radix(std::str::from_utf8(p).unwrap_or(""), 16).map_err(|_| invalid())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let name = String::from_utf8(bytes).map_err(|_| invalid())?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(invalid());
    };
    if bytes.len() > MAX {
        return Err(invalid());
    }
    let bytes = bytes.clone();
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|root| {
            check_root(root, Some(&expected_root))?;
            import(root, &name, &bytes)
        })
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounds_paths_signature_and_persistence() {
        let root = std::env::temp_dir().join(format!("diary-font-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        assert!(list(&root).unwrap().is_empty());
        assert!(check_root(&root, Some("/different-workspace")).is_err());
        assert!(import(&root, "font.zip", b"not-a-font").is_err());
        assert!(decode_id("../font.ttf").is_err());
        let mut bytes = vec![0; 24];
        bytes[..4].copy_from_slice(b"OTTO");
        assert!(import(&root, "../font.otf", &bytes).is_err());
        assert!(import(&root, "font.ttf", &bytes).is_err());
        let f = import(&root, "示例字体.otf", &bytes).unwrap();
        assert_eq!(list(&root).unwrap().len(), 1);
        assert_eq!(read(&root, &f.id).unwrap(), bytes);
        assert_eq!(import(&root, "another.otf", &bytes).unwrap().id, f.id);
        assert!(import(&root, "large.otf", &vec![0; MAX + 1]).is_err());
        #[cfg(unix)]
        {
            let path = root.join(".diary-fonts").join(&f.id);
            fs::remove_file(&path).unwrap();
            std::os::unix::fs::symlink(root.join("target"), &path).unwrap();
            assert!(read(&root, &f.id).is_err());
            assert!(list(&root).is_err());
        }
        fs::remove_dir_all(root).unwrap();
    }
}
