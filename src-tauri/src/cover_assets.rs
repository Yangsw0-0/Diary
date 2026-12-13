use crate::{diary_storage, error::AppError, platform, sidecars, workspace::WorkspaceState};
use std::{io::Read, path::Path};
use tauri::State;

const MAX: usize = 12 * 1024 * 1024;
fn invalid() -> AppError {
    AppError::new(
        "invalid_image",
        "图片格式、尺寸或体积无效。支持 PNG、JPEG、WebP 和 GIF，最大 12 MiB",
    )
}
fn check_image(bytes: &[u8]) -> Result<(), AppError> {
    if bytes.len() <= MAX && crate::image_bounds::verified_image(bytes, 8192) {
        Ok(())
    } else {
        Err(invalid())
    }
}

fn store(root: &Path, bytes: &[u8]) -> Result<String, AppError> {
    check_image(bytes)?;
    let id = diary_storage::revision(bytes);
    let destination = sidecars::directory(
        &sidecars::directory(root, "assets", true)?,
        "footprints",
        true,
    )?
    .join(format!("{id}.image"));
    sidecars::checked_file(&destination)?;
    if destination.exists() {
        let current = read(root, &id)?;
        if current != bytes {
            return Err(invalid());
        }
    } else {
        diary_storage::atomic_write_checked(
            &destination,
            bytes,
            || sidecars::checked_file(&destination),
            true,
        )?;
    }
    Ok(id)
}

fn read(root: &Path, id: &str) -> Result<Vec<u8>, AppError> {
    if id.len() != 64 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(invalid());
    }
    let file = sidecars::directory(
        &sidecars::directory(root, "assets", false)?,
        "footprints",
        false,
    )?
    .join(format!("{id}.image"));
    sidecars::checked_file(&file)?;
    let file = platform::open_read_no_follow(&file)?;
    if !file.metadata().map_err(AppError::from_io)?.is_file() {
        return Err(invalid());
    }
    let mut bytes = Vec::new();
    file.take(MAX as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::from_io)?;
    check_image(&bytes)?;
    if diary_storage::revision(&bytes) != id {
        return Err(invalid());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn save_footprint_image(
    state: State<'_, WorkspaceState>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, AppError> {
    let root = request
        .headers()
        .get("x-diary-root")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(invalid)?;
    let root = url::form_urlencoded::parse(root.as_bytes())
        .next()
        .ok_or_else(invalid)?
        .1
        .into_owned();
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(invalid());
    };
    if bytes.len() > MAX {
        return Err(invalid());
    }
    let bytes = bytes.clone();
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|selected| {
            sidecars::same_root(selected, &root)?;
            store(selected, &bytes)
        })
    })
    .await
    .map_err(|_| invalid())?
}

#[tauri::command]
pub async fn read_footprint_image(
    state: State<'_, WorkspaceState>,
    root: String,
    id: String,
) -> Result<tauri::ipc::Response, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_root(|selected| {
            sidecars::same_root(selected, &root)?;
            read(selected, &id).map(tauri::ipc::Response::new)
        })
    })
    .await
    .map_err(|_| invalid())?
}
