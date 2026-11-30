use crate::{diary_storage, error::AppError, workspace::WorkspaceState};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::State;
const LIMIT: u64 = 16 * 1024 * 1024;
#[derive(Serialize)]
pub struct SparkFile {
    json: String,
    revision: String,
}
fn path(root: &Path) -> Result<PathBuf, AppError> {
    let path = root.join("Spark.json");
    match fs::symlink_metadata(&path) {
        Ok(meta) if !meta.is_file() || meta.file_type().is_symlink() => {
            return Err(AppError::new("invalid_data", "灵感文件不能是链接或目录"));
        }
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(AppError::from_io(e)),
        _ => (),
    }
    Ok(path)
}
fn read(root: &Path) -> Result<Option<SparkFile>, AppError> {
    let file = match crate::platform::open_read_no_follow(&path(root)?) {
        Ok(file) => file,
        Err(e) if e.code == "not_found" => return Ok(None),
        Err(e) => return Err(e),
    };
    if !file.metadata().map_err(AppError::from_io)?.is_file() {
        return Err(AppError::new("invalid_data", "灵感文件不是普通文件"));
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::from_io)?;
    if bytes.len() as u64 > LIMIT {
        return Err(AppError::new("corrupt_file", "灵感文件超过16 MiB"));
    }
    let revision = diary_storage::revision(&bytes);
    let json =
        String::from_utf8(bytes).map_err(|_| AppError::new("corrupt_file", "灵感文件不是UTF-8"))?;
    Ok(Some(SparkFile { json, revision }))
}
fn validate(json: &str) -> Result<(), AppError> {
    let invalid = || AppError::new("invalid_data", "灵感数据格式、版本或配置无效");
    if json.len() as u64 > LIMIT {
        return Err(invalid());
    }
    let doc: Value = serde_json::from_str(json).map_err(|_| invalid())?;
    let version = doc["version"].as_u64().ok_or_else(invalid)?;
    if version != 1 && version != 2 {
        return Err(invalid());
    }
    let notes = doc["notes"].as_array().ok_or_else(invalid)?;
    if notes.len() > 1000 {
        return Err(invalid());
    }
    let mut ids = HashSet::new();
    let mut definitions = std::collections::HashMap::new();
    if version == 2 {
        let defs = doc["definitions"].as_array().ok_or_else(invalid)?;
        if defs.len() > 24000 {
            return Err(invalid());
        }
        let mut names = HashSet::new();
        for definition in defs {
            let id = definition["id"].as_str().ok_or_else(invalid)?;
            let name = definition["name"].as_str().ok_or_else(invalid)?.trim();
            let archived = definition["archived"].as_bool().ok_or_else(invalid)?;
            if id.trim().is_empty()
                || id.chars().count() > 128
                || !ids.insert(id)
                || name.is_empty()
                || name.chars().count() > 40
                || !names.insert(name.to_lowercase())
            {
                return Err(invalid());
            }
            validate_type(definition)?;
            definitions.insert(id, archived);
        }
        let defaults = doc["defaultDefinitionIds"].as_array().ok_or_else(invalid)?;
        let mut seen = HashSet::new();
        if defaults.len() > 24 {
            return Err(invalid());
        }
        for raw in defaults {
            let id = raw.as_str().ok_or_else(invalid)?;
            if definitions.get(id) != Some(&false) || !seen.insert(id) {
                return Err(invalid());
            }
        }
    }
    for note in notes {
        if version == 2 && !note["colorSlot"].as_u64().is_some_and(|n| n < 6) {
            return Err(invalid());
        }
        for field in ["id", "title", "body", "createdAt", "updatedAt"] {
            let value = note[field].as_str().ok_or_else(invalid)?;
            let max = match field {
                "title" => 200,
                "body" => 200000,
                "id" => 128,
                _ => 64,
            };
            if value.chars().count() > max {
                return Err(invalid());
            }
        }
        let id = note["id"].as_str().unwrap();
        if id.trim().is_empty() || !ids.insert(id) {
            return Err(invalid());
        }
        let properties = note["properties"].as_array().ok_or_else(invalid)?;
        if properties.len() > 24 {
            return Err(invalid());
        }
        let mut names = HashSet::new();
        let mut refs = HashSet::new();
        for property in properties {
            if version == 2 {
                validate_type(property)?;
                let id = property["definitionId"].as_str().ok_or_else(invalid)?;
                if !definitions.contains_key(id) || !refs.insert(id) {
                    return Err(invalid());
                }
            }
            let id = property["id"].as_str().ok_or_else(invalid)?;
            let name = property["name"].as_str().ok_or_else(invalid)?.trim();
            let value = property["value"].as_str().ok_or_else(invalid)?;
            if id.trim().is_empty()
                || id.chars().count() > 128
                || !ids.insert(id)
                || name.is_empty()
                || name.chars().count() > 40
                || !names.insert(name.to_lowercase())
                || value.chars().count() > 500
            {
                return Err(invalid());
            }
        }
    }
    Ok(())
}
fn validate_type(value: &Value) -> Result<(), AppError> {
    let invalid = || AppError::new("invalid_data", "灵感属性类型或候选项无效");
    let kind = value["type"].as_str().ok_or_else(invalid)?;
    if !["text", "date", "list", "color"].contains(&kind) {
        return Err(invalid());
    }
    let options = value["options"].as_array().ok_or_else(invalid)?;
    if options.len() > 100 {
        return Err(invalid());
    }
    let mut seen = HashSet::new();
    for raw in options {
        let option = raw.as_str().ok_or_else(invalid)?;
        if option.trim().is_empty()
            || option.chars().count() > 500
            || !seen.insert(option.trim().to_lowercase())
        {
            return Err(invalid());
        }
        if kind == "color"
            && !(option.len() == 7
                && option.starts_with('#')
                && option.as_bytes()[1..].iter().all(|b| b.is_ascii_hexdigit()))
        {
            return Err(invalid());
        }
    }
    Ok(())
}
fn save(
    root: &Path,
    json: &str,
    expected: Option<&str>,
    force: bool,
) -> Result<SparkFile, AppError> {
    validate(json)?;
    let destination = path(root)?;
    let current = read(root)?;
    let check = || {
        path(root)?;
        let latest = read(root)?;
        if !force && latest.as_ref().map(|f| f.revision.as_str()) != expected {
            return Err(AppError::new(
                "conflict",
                "灵感文件已被外部修改，请重新载入或覆盖保存",
            ));
        }
        Ok(())
    };
    check()?;
    if let Some(old) = current.as_ref()
        && serde_json::from_str::<Value>(&old.json)
            .ok()
            .is_some_and(|v| v["version"] == 1)
        && serde_json::from_str::<Value>(json)
            .ok()
            .is_some_and(|v| v["version"] == 2)
    {
        let backup = root.join(format!("Spark.v1-{}.backup.json", old.revision));
        match fs::symlink_metadata(&backup) {
            Ok(meta) => {
                if !meta.is_file() || meta.file_type().is_symlink() {
                    return Err(AppError::new("invalid_data", "灵感迁移备份不是普通文件"));
                }
                let file = crate::platform::open_read_no_follow(&backup)?;
                let mut bytes = Vec::new();
                file.take(LIMIT + 1)
                    .read_to_end(&mut bytes)
                    .map_err(AppError::from_io)?;
                if bytes != old.json.as_bytes() {
                    return Err(AppError::new(
                        "conflict",
                        "灵感迁移备份已被修改，请检查后重试",
                    ));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                diary_storage::atomic_write_checked(&backup, old.json.as_bytes(), check, true)?
            }
            Err(e) => return Err(AppError::from_io(e)),
        }
    }
    diary_storage::atomic_write_checked(&destination, json.as_bytes(), check, current.is_none())?;
    Ok(SparkFile {
        json: json.to_owned(),
        revision: diary_storage::revision(json.as_bytes()),
    })
}
#[tauri::command]
pub async fn read_sparks(state: State<'_, WorkspaceState>) -> Result<Option<SparkFile>, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || workspace.with_root(read))
        .await
        .map_err(|e| AppError::new("unexpected", e.to_string()))?
}
#[tauri::command]
pub async fn save_sparks(
    state: State<'_, WorkspaceState>,
    json: String,
    expected_revision: Option<String>,
    force: bool,
) -> Result<SparkFile, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workspace.with_write_root(|root| save(root, &json, expected_revision.as_deref(), force))
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn root() -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "diary-spark-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        root
    }
    const JSON: &str = r#"{"version":1,"notes":[{"id":"a","title":"想法","body":"正文","createdAt":"2026-11-30","updatedAt":"2026-11-30","properties":[{"id":"p","name":"日期","value":"2026-11-30"}]}]}"#;
    #[test]
    fn roundtrip_conflict_force_and_diary_isolation() {
        let root = root();
        assert!(read(&root).unwrap().is_none());
        let file = save(&root, JSON, None, false).unwrap();
        assert_eq!(read(&root).unwrap().unwrap().json, JSON);
        assert!(save(&root, JSON, None, false).is_err());
        save(&root, JSON, Some(&file.revision), false).unwrap();
        save(&root, JSON, None, true).unwrap();
        assert!(diary_storage::list(&root).unwrap().entries.is_empty());
        assert!(!root.join("Nodes.json").exists());
        assert!(!root.join("WordCloud.json").exists());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn refuses_bad_structure_duplicate_properties_and_oversize() {
        assert!(validate(&JSON.replace("\"version\":1", "\"version\":9")).is_err());
        assert!(validate(&JSON.replace("\"body\":\"正文\"", "\"body\":null")).is_err());
        assert!(validate(&JSON.replace("\"name\":\"日期\"", "\"name\":\" \"")).is_err());
        let root = root();
        fs::write(root.join("Spark.json"), vec![b'x'; LIMIT as usize + 1]).unwrap();
        assert!(read(&root).is_err());
        fs::write(root.join("Spark.json"), [0xff]).unwrap();
        assert!(read(&root).is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn v2_roundtrip_backup_and_invalid_references() {
        let root = root();
        let previous = save(&root, JSON, None, false).unwrap();
        let mut document: Value = serde_json::from_str(JSON).unwrap();
        document["version"] = 2.into();
        document["definitions"] = serde_json::json!([{"id":"definition","name":"日期","type":"text","options":[],"archived":false}]);
        document["defaultDefinitionIds"] = serde_json::json!(["definition"]);
        document["notes"][0]["colorSlot"] = 0.into();
        let property = &mut document["notes"][0]["properties"][0];
        property["definitionId"] = "definition".into();
        property["type"] = "text".into();
        property["options"] = serde_json::json!([]);
        let saved = save(
            &root,
            &document.to_string(),
            Some(&previous.revision),
            false,
        )
        .unwrap();
        assert_eq!(read(&root).unwrap().unwrap().revision, saved.revision);
        let backup = root.join(format!("Spark.v1-{}.backup.json", previous.revision));
        assert_eq!(fs::read_to_string(backup).unwrap(), JSON);
        document["notes"][0]["properties"][0]["definitionId"] = "missing".into();
        assert!(validate(&document.to_string()).is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn rejects_links_without_touching_the_target() {
        use std::os::unix::fs::symlink;
        let root = root();
        let target = root.join("target.json");
        fs::write(&target, JSON).unwrap();
        symlink(&target, root.join("Spark.json")).unwrap();
        assert!(read(&root).is_err());
        assert!(save(&root, JSON, None, true).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), JSON);
        fs::remove_dir_all(root).unwrap();
    }
}
