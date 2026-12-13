//! A user-triggered backup of display settings. Credentials, roles and diary data are excluded.
use crate::{
    diary_storage::atomic_write, error::AppError, platform::open_read_no_follow, workspace,
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io::Read, path::Path};

const LIMIT: u64 = 256 * 1024;
type Values = BTreeMap<String, String>;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Backup {
    version: u8,
    values: Values,
}

fn invalid() -> AppError {
    AppError::new("invalid_data", "界面偏好备份无效或版本不受支持")
}
fn validate(backup: &Backup) -> Result<(), AppError> {
    if backup.version != 1
        || backup.values.is_empty()
        || !backup.values.keys().all(|k| {
            matches!(
                k.as_str(),
                "diary.accentColor.v1"
                    | "diary.appearance.v1"
                    | "diary.typewriter.v1"
                    | "diary.nodeColors.v1"
                    | "diary.sparkColors.v1"
                    | "diary.fonts.v1"
                    | "diary.footprints.view"
                    | "diary.nodeTimelineHeight.v1"
            )
        })
    {
        return Err(invalid());
    }
    Ok(())
}
fn read(path: &Path) -> Result<Values, AppError> {
    let meta = fs::symlink_metadata(path).map_err(AppError::from_io)?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err(invalid());
    }
    let mut bytes = Vec::new();
    open_read_no_follow(path)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::from_io)?;
    if bytes.len() as u64 > LIMIT {
        return Err(invalid());
    }
    let backup: Backup = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    validate(&backup)?;
    Ok(backup.values)
}
fn save(path: &Path, values: Values) -> Result<(), AppError> {
    let backup = Backup { version: 1, values };
    validate(&backup)?;
    let bytes = serde_json::to_vec(&backup).map_err(|_| invalid())?;
    if bytes.len() as u64 > LIMIT {
        return Err(invalid());
    }
    match fs::symlink_metadata(path) {
        Ok(_) => {
            read(path)?;
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(AppError::from_io(e)),
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(AppError::from_io)?;
    }
    atomic_write(path, &bytes)?;
    if read(path)? != backup.values {
        return Err(invalid());
    }
    Ok(())
}
#[tauri::command]
pub fn backup_display_preferences(app: tauri::AppHandle, values: Values) -> Result<(), AppError> {
    save(
        &workspace::settings_path(&app)?.with_file_name("display-preferences.v1.json"),
        values,
    )
}
#[tauri::command]
pub fn read_display_preferences(app: tauri::AppHandle) -> Result<Values, AppError> {
    read(&workspace::settings_path(&app)?.with_file_name("display-preferences.v1.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backup_is_scoped_and_preserves_unknown_versions() {
        let dir = std::env::temp_dir().join(format!("diary-preferences-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("display.json");
        let values = Values::from([("diary.typewriter.v1".into(), "true".into())]);
        save(&path, values.clone()).unwrap();
        assert_eq!(read(&path).unwrap(), values);
        assert!(
            save(
                &path,
                Values::from([("diary.echo.preferences.v1".into(), "private".into())])
            )
            .is_err()
        );
        fs::write(&path, b"unknown").unwrap();
        assert!(save(&path, values).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"unknown");
        fs::remove_dir_all(dir).unwrap();
    }
}
