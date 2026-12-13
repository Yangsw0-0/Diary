//! Read metadata only. Never accept a path from the WebView.
use crate::{diary_storage::DiaryDate, error::AppError, workspace::WorkspaceState};
use serde::Serialize;
use std::{collections::BTreeMap, fs, path::Path};
use tauri::State;

#[derive(Default, Serialize)]
pub struct Report {
    root: String,
    groups: BTreeMap<&'static str, Usage>,
    skipped: usize,
    recovery: Vec<String>,
}

#[derive(Default, Serialize)]
struct Usage {
    files: u64,
    bytes: u64,
}

fn group(name: &str, dir: bool, parent: Option<&'static str>) -> Option<&'static str> {
    if !dir && name.starts_with(".diary-") && name.ends_with(".tmp") {
        return Some("temporary");
    }
    if let Some(kind) = parent {
        return match kind {
            "entries"
                if dir
                    || !name
                        .strip_suffix(".md")
                        .is_some_and(|date| DiaryDate::parse(date).is_ok()) =>
            {
                None
            }
            "echoes" if dir && name == "Recovery" => Some("backups"),
            _ => Some(kind),
        };
    }
    match (name, dir) {
        ("assets", true) => Some("assets"),
        ("Trash" | ".diary-trash", true) => Some("trash"),
        (".diary-fonts", true) => Some("fonts"),
        ("Echoes", true) => Some("echoes"),
        ("Nodes.json" | "WordCloud.json" | "Spark.json", false) => Some("notes"),
        ("Footprints.json", false) => Some("footprints"),
        (_, false)
            if (name.starts_with("Spark.v1-") && name.ends_with(".backup.json"))
                || name.ends_with(".nodes-backup.json") =>
        {
            Some("backups")
        }
        (_, true) if name.len() == 4 && name.bytes().all(|b| b.is_ascii_digit()) => Some("entries"),
        _ => None,
    }
}

fn scan(root: &Path) -> Result<Report, AppError> {
    let mut report = Report {
        root: root.to_string_lossy().into_owned(),
        ..Report::default()
    };
    let mut pending = vec![(root.to_owned(), None, 0)];
    let mut remaining = 100_000;
    while let Some((dir, parent, depth)) = pending.pop() {
        if depth > 16 || !fs::canonicalize(&dir).is_ok_and(|path| path == dir) {
            report.skipped += 1;
            continue;
        }
        let Ok(items) = fs::read_dir(&dir) else {
            report.skipped += 1;
            continue;
        };
        for item in items {
            if remaining == 0 {
                return Err(AppError::new("limit", "目录项目超过十万，已停止统计"));
            }
            remaining -= 1;
            let Ok(item) = item else {
                report.skipped += 1;
                continue;
            };
            let Ok(meta) = item.metadata() else {
                report.skipped += 1;
                continue;
            };
            if !meta.is_dir() && !meta.is_file() {
                report.skipped += 1;
                continue;
            }
            let Some(kind) = group(&item.file_name().to_string_lossy(), meta.is_dir(), parent)
            else {
                continue;
            };
            if meta.is_dir() {
                pending.push((item.path(), Some(kind), depth + 1));
            } else {
                let usage = report.groups.entry(kind).or_default();
                usage.files += 1;
                usage.bytes += meta.len();
                if matches!(kind, "temporary" | "backups")
                    && report.recovery.len() < 20
                    && let Ok(path) = item.path().strip_prefix(root)
                {
                    report.recovery.push(path.to_string_lossy().into_owned());
                }
            }
        }
    }
    report.recovery.sort();
    Ok(report)
}

#[tauri::command]
pub async fn storage_report(state: State<'_, WorkspaceState>) -> Result<Report, AppError> {
    let workspace = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace.with_root(|p| Ok(p.to_owned()))?;
        scan(&root)
    })
    .await
    .map_err(|e| AppError::new("unexpected", e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn inventory_preserves_recovery_files_and_ignores_unrelated_folders() {
        let dir = std::env::temp_dir().join(format!("diary-report-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let root = fs::canonicalize(dir).unwrap();
        for name in [
            "2026/2026-01-01.md",
            "2026/unrelated.md",
            "assets/sub/pic",
            "other/private",
            "Echoes/Recovery/copy.json",
            "Spark.v1-old.backup.json",
            "2026/.diary-1-2-3.tmp",
            "Trash/file",
        ] {
            let path = root.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"abc").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("assets/link")).unwrap();
        let report = scan(&root).unwrap();
        assert_eq!(report.groups["entries"].bytes, 3);
        assert_eq!(report.groups["backups"].files, 2);
        assert_eq!(report.groups["assets"].files, 1);
        assert_eq!(report.groups["trash"].files, 1);
        assert_eq!(report.recovery.len(), 3);
        assert_eq!(
            fs::read(root.join("2026/.diary-1-2-3.tmp")).unwrap(),
            b"abc"
        );
        fs::remove_dir_all(root).unwrap();
    }
}
