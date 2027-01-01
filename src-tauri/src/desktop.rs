use crate::state::{AppConfig, FileMoveRecord, OrganizeBatch, ShelfItem};
use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};
use std::collections::{hash_map::DefaultHasher, HashMap};
use std::fs;
use std::hash::Hasher;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopItem {
    pub name: String,
    pub path: String,
    pub extension: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_at: u64,
    pub category: String,
    pub category_label: String,
    pub is_protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopOverview {
    pub scope: String,
    pub desktop_path: String,
    pub items: Vec<DesktopItem>,
    pub total_size: u64,
    pub desktop_count: usize,
    pub downloads_count: usize,
    pub custom_counts: HashMap<String, usize>,
    pub undo_count: usize,
    pub config: AppConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub fingerprint: String,
    pub size: u64,
    pub reclaimable_bytes: u64,
    pub items: Vec<DesktopItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInsights {
    pub scope: String,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub total_duplicate_files: usize,
    pub total_reclaimable_bytes: u64,
    pub largest_files: Vec<DesktopItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedMove {
    pub from: String,
    pub to: String,
    pub file_name: String,
    pub category: String,
    pub category_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizePreview {
    pub target_root: String,
    pub moves: Vec<PlannedMove>,
    pub skipped_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizeResult {
    pub batch_id: String,
    pub moved_count: usize,
    pub skipped_count: usize,
    pub failed: Vec<String>,
    pub moves: Vec<FileMoveRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    pub restored_count: usize,
    pub failed: Vec<String>,
}

const TEMP_EXTENSIONS: &[&str] = &["download", "crdownload", "part", "tmp", "opdownload"];

pub fn get_desktop_dir() -> Result<PathBuf, String> {
    dirs::desktop_dir().ok_or_else(|| "无法获取当前用户的 macOS 桌面目录".to_string())
}

pub fn get_downloads_dir() -> Result<PathBuf, String> {
    dirs::download_dir().ok_or_else(|| "无法获取当前用户的 macOS 下载目录".to_string())
}

pub fn normalize_scope(scope: Option<&str>) -> String {
    match scope {
        Some("downloads") => "downloads".to_string(),
        Some(s) if s.starts_with("custom:") && s.len() > 7 => s.to_string(),
        _ => "desktop".to_string(),
    }
}

pub fn get_scope_dir_with_config(config: &AppConfig, scope: &str) -> Result<(PathBuf, String), String> {
    if scope == "downloads" {
        return Ok((get_downloads_dir()?, "下载".to_string()));
    }
    if let Some(custom_id) = scope.strip_prefix("custom:") {
        let folder = config
            .custom_folders
            .iter()
            .find(|f| f.id == custom_id)
            .ok_or_else(|| "找不到指定的自定义监控目录".to_string())?;
        let path = PathBuf::from(&folder.path);
        if !path.is_dir() {
            return Err(format!("自定义目录不存在或已移除: {}", folder.path));
        }
        return Ok((path, folder.name.clone()));
    }
    Ok((get_desktop_dir()?, "桌面".to_string()))
}

pub fn category_label(category: &str) -> &'static str {
    match category {
        "screenshots" => "截图",
        "images" => "图片",
        "documents" => "文档",
        "archives" => "压缩包",
        "installers" => "安装包",
        "media" => "音视频",
        "code" => "代码与配置",
        "folders" => "文件夹",
        _ => "其他",
    }
}

pub fn classify_path(path: &Path, is_dir: bool) -> &'static str {
    if is_dir {
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            if ext.eq_ignore_ascii_case("app") {
                return "installers";
            }
        }
        return "folders";
    }

    let name_lower = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_lowercase();

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let is_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "heic" | "svg" | "bmp" | "tiff" | "tif" | "ico" | "raw"
    );

    if is_image
        && (name_lower.contains("截屏")
            || name_lower.contains("屏幕快照")
            || name_lower.contains("screenshot")
            || name_lower.contains("screen shot"))
    {
        return "screenshots";
    }

    if is_image {
        return "images";
    }

    if matches!(
        ext.as_str(),
        "pdf"
            | "doc"
            | "docx"
            | "xls"
            | "xlsx"
            | "ppt"
            | "pptx"
            | "txt"
            | "md"
            | "csv"
            | "pages"
            | "numbers"
            | "key"
            | "rtf"
            | "epub"
            | "wps"
    ) {
        return "documents";
    }

    if matches!(
        ext.as_str(),
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "tgz"
    ) {
        return "archives";
    }

    if matches!(ext.as_str(), "dmg" | "pkg" | "iso" | "app") {
        return "installers";
    }

    if matches!(
        ext.as_str(),
        "mp4" | "mov" | "mkv" | "avi" | "webm" | "mp3" | "wav" | "m4a" | "flac" | "aac"
    ) {
        return "media";
    }

    if matches!(
        ext.as_str(),
        "js" | "ts"
            | "tsx"
            | "jsx"
            | "py"
            | "rs"
            | "go"
            | "java"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "html"
            | "css"
            | "sh"
            | "sql"
            | "xml"
            | "env"
    ) {
        return "code";
    }

    "others"
}

fn should_ignore_entry(name: &str, archive_dir_name: &str, ext: &str) -> bool {
    if name.is_empty()
        || name.starts_with('.')
        || name == ".DS_Store"
        || name == ".localized"
        || name.starts_with("Icon\r")
        || name == archive_dir_name
    {
        return true;
    }

    TEMP_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

/// 判断文件或文件夹是否命中“不可操作”保护规则
pub fn is_item_protected(name: &str, config: &AppConfig) -> bool {
    if config
        .protected_names
        .iter()
        .any(|p| p.eq_ignore_ascii_case(name))
    {
        return true;
    }

    let name_lower = name.to_lowercase();
    for raw_pattern in &config.protected_patterns {
        let pattern = raw_pattern.trim().to_lowercase();
        if pattern.is_empty() {
            continue;
        }
        if let Some(suffix) = pattern.strip_prefix("*.") {
            if !suffix.is_empty() && name_lower.ends_with(&format!(".{}", suffix)) {
                return true;
            }
        } else if pattern.starts_with('.') {
            if name_lower.ends_with(&pattern) {
                return true;
            }
        } else if name_lower.contains(&pattern) {
            return true;
        }
    }

    false
}

pub fn is_path_protected(path: &Path, config: &AppConfig) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    is_item_protected(name, config)
}

pub fn scan_dir_items(
    target_dir: &Path,
    config: &AppConfig,
    label_name: &str,
) -> Result<(PathBuf, Vec<DesktopItem>, u64), String> {
    let read_dir = fs::read_dir(target_dir)
        .map_err(|e| format!("无法读取{}目录（请确认已授予文件访问权限）: {}", label_name, e))?;

    let mut items = Vec::new();
    let mut total_size: u64 = 0;

    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        if should_ignore_entry(&name, &config.archive_dir_name, &ext) {
            continue;
        }

        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        let is_dir = metadata.is_dir();
        let size = if is_dir { 0 } else { metadata.len() };
        total_size = total_size.saturating_add(size);

        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let category = classify_path(&path, is_dir).to_string();
        let label = category_label(&category).to_string();
        let is_protected = is_item_protected(&name, config);

        items.push(DesktopItem {
            name,
            path: path.to_string_lossy().to_string(),
            extension: ext,
            is_dir,
            size,
            modified_at,
            category,
            category_label: label,
            is_protected,
        });
    }

    items.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    Ok((target_dir.to_path_buf(), items, total_size))
}

pub fn scan_scope_items(
    config: &AppConfig,
    scope: &str,
) -> Result<(PathBuf, Vec<DesktopItem>, u64), String> {
    let (dir, label) = get_scope_dir_with_config(config, scope)?;
    scan_dir_items(&dir, config, &label)
}

pub fn count_scope_items(config: &AppConfig, scope: &str) -> usize {
    let Ok((dir, _)) = get_scope_dir_with_config(config, scope) else {
        return 0;
    };
    let Ok(read_dir) = fs::read_dir(&dir) else {
        return 0;
    };
    let mut count = 0usize;
    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !should_ignore_entry(&name, &config.archive_dir_name, &ext) && entry.metadata().is_ok() {
            count += 1;
        }
    }
    count
}

/// 快速双 64 位内容指纹（FNV-1a + SipHash 流式 64KB 分块，零额外依赖，碰撞概率可忽略）
fn compute_file_fingerprint(path: &Path) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut fnv: u64 = 0xcbf29ce484222325;
    let mut sip = DefaultHasher::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        sip.write(chunk);
        for &b in chunk {
            fnv ^= b as u64;
            fnv = fnv.wrapping_mul(0x100000001b3);
        }
    }
    Some(format!("{:016x}{:016x}", fnv, sip.finish()))
}

/// 扫描当前分区的重复文件分组与大文件 Top 20 排行
pub fn scan_disk_insights(config: &AppConfig, scope: &str) -> Result<DiskInsights, String> {
    let (_, items, _) = scan_scope_items(config, scope)?;

    let regular_files: Vec<DesktopItem> = items
        .into_iter()
        .filter(|i| !i.is_dir && i.size > 0)
        .collect();

    // 1. 大文件 Top 20 排行
    let mut largest_files = regular_files.clone();
    largest_files.sort_by(|a, b| b.size.cmp(&a.size));
    largest_files.truncate(20);

    // 2. 先按精确字节大小预分组，仅对大小相同的文件计算内容指纹（毫秒级）
    let mut by_size: HashMap<u64, Vec<DesktopItem>> = HashMap::new();
    for item in regular_files {
        by_size.entry(item.size).or_default().push(item);
    }

    let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
    let mut total_duplicate_files = 0usize;
    let mut total_reclaimable_bytes = 0u64;

    for (size, candidates) in by_size {
        if candidates.len() < 2 {
            continue;
        }
        let mut by_hash: HashMap<String, Vec<DesktopItem>> = HashMap::new();
        for item in candidates {
            if let Some(fp) = compute_file_fingerprint(Path::new(&item.path)) {
                by_hash.entry(fp).or_default().push(item);
            }
        }
        for (fingerprint, mut group_items) in by_hash {
            if group_items.len() < 2 {
                continue;
            }
            // 最新修改的排在第一位，默认建议保留
            group_items.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
            let dup_count = group_items.len() - 1;
            let reclaimable = size.saturating_mul(dup_count as u64);
            total_duplicate_files += dup_count;
            total_reclaimable_bytes = total_reclaimable_bytes.saturating_add(reclaimable);
            duplicate_groups.push(DuplicateGroup {
                fingerprint,
                size,
                reclaimable_bytes: reclaimable,
                items: group_items,
            });
        }
    }

    duplicate_groups.sort_by(|a, b| b.reclaimable_bytes.cmp(&a.reclaimable_bytes));

    Ok(DiskInsights {
        scope: scope.to_string(),
        duplicate_groups,
        total_duplicate_files,
        total_reclaimable_bytes,
        largest_files,
    })
}

/// 构造中转篮条目元数据
pub fn build_shelf_item(path: &Path) -> Option<ShelfItem> {
    if !path.exists() {
        return None;
    }
    let metadata = fs::metadata(path).ok()?;
    let is_dir = metadata.is_dir();
    let size = if is_dir { 0 } else { metadata.len() };
    let name = path.file_name()?.to_string_lossy().to_string();
    let category = classify_path(path, is_dir).to_string();
    let label = category_label(&category).to_string();
    Some(ShelfItem {
        path: path.to_string_lossy().to_string(),
        name,
        is_dir,
        size,
        category,
        category_label: label,
    })
}

/// 调用 macOS 原生 NSPasteboard 将多个文件/文件夹写入系统剪贴板（支持直接 ⌘V 粘贴到微信/邮件/访达）
pub fn copy_paths_to_clipboard_macos(paths: &[String]) -> Result<usize, String> {
    let existing: Vec<&String> = paths.iter().filter(|p| Path::new(p).exists()).collect();
    if existing.is_empty() {
        return Err("没有可复制的有效文件".to_string());
    }
    let jxa = r#"
function run(argv) {
  ObjC.import('AppKit');
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  var arr = $.NSMutableArray.alloc.init;
  for (var i = 0; i < argv.length; i++) {
    arr.addObject($.NSURL.fileURLWithPath($(argv[i])));
  }
  pb.writeObjects(arr);
  return argv.length;
}
"#;
    let mut cmd = Command::new("osascript");
    cmd.args(["-l", "JavaScript", "-e", jxa, "--"]);
    for p in &existing {
        cmd.arg(p);
    }
    let status = cmd
        .status()
        .map_err(|e| format!("调用 macOS 剪贴板失败: {}", e))?;
    if !status.success() {
        return Err("写入系统文件剪贴板失败".to_string());
    }
    Ok(existing.len())
}

/// 调用 macOS 原生文件夹选择器
pub fn pick_folder_macos() -> Result<Option<PathBuf>, String> {
    let output = Command::new("osascript")
        .args([
            "-e",
            "POSIX path of (choose folder with prompt \"选择要添加到旺财守护的监控目录\")",
        ])
        .output()
        .map_err(|e| format!("无法打开文件夹选择器: {}", e))?;

    if !output.status.success() {
        // 用户点击了取消
        return Ok(None);
    }
    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let trimmed = raw.trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(None);
    }
    Ok(Some(PathBuf::from(trimmed)))
}

fn resolve_unique_target(target_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = target_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(file_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name);
    let ext = path.extension().and_then(|e| e.to_str());

    for index in 1..=999 {
        let renamed = match ext {
            Some(e) if !e.is_empty() => format!("{} ({}).{}", stem, index, e),
            _ => format!("{} ({})", stem, index),
        };
        let next = target_dir.join(renamed);
        if !next.exists() {
            return next;
        }
    }

    target_dir.join(format!("{}_{}", Local::now().timestamp(), file_name))
}

fn sanitize_folder_segment(raw: &str) -> Option<String> {
    let clean = raw.trim().replace(['/', '\\'], "");
    if clean.is_empty() || clean == "." || clean == ".." {
        None
    } else {
        Some(clean)
    }
}

/// 根据自定义关键词规则 + 分类 + 可选按月份子目录，计算最终目标文件夹
fn resolve_destination_dir(
    archive_root: &Path,
    file_name: &str,
    category_label: &str,
    modified_at: u64,
    config: &AppConfig,
) -> (PathBuf, String) {
    let name_lower = file_name.to_lowercase();
    let mut matched_folder = category_label.to_string();

    for rule in &config.custom_keyword_rules {
        let kw = rule.keyword.trim().to_lowercase();
        if kw.is_empty() {
            continue;
        }
        if name_lower.contains(&kw) {
            if let Some(clean_folder) = sanitize_folder_segment(&rule.folder_name) {
                matched_folder = clean_folder;
                break;
            }
        }
    }

    let mut target_dir = archive_root.join(&matched_folder);
    if config.organize_by_month {
        let month_str = DateTime::from_timestamp(modified_at as i64, 0)
            .map(|dt| dt.with_timezone(&Local).format("%Y-%m").to_string())
            .unwrap_or_else(|| Local::now().format("%Y-%m").to_string());
        target_dir = target_dir.join(&month_str);
        matched_folder = format!("{}/{}", matched_folder, month_str);
    }

    (target_dir, matched_folder)
}

pub fn build_organize_preview(config: &AppConfig, scope: &str) -> Result<OrganizePreview, String> {
    let (scope_dir, items, _) = scan_scope_items(config, scope)?;
    let archive_root = scope_dir.join(&config.archive_dir_name);

    let mut moves = Vec::new();
    let mut skipped_count = 0usize;

    for item in items {
        if item.is_protected {
            skipped_count += 1;
            continue;
        }

        if item.category == "folders" && !config.include_folders {
            skipped_count += 1;
            continue;
        }

        if !config.enabled_categories.contains(&item.category) && item.category != "folders" {
            skipped_count += 1;
            continue;
        }

        let (target_dir, display_label) = resolve_destination_dir(
            &archive_root,
            &item.name,
            &item.category_label,
            item.modified_at,
            config,
        );
        let target_path = resolve_unique_target(&target_dir, &item.name);

        moves.push(PlannedMove {
            from: item.path,
            to: target_path.to_string_lossy().to_string(),
            file_name: item.name,
            category: item.category,
            category_label: display_label,
        });
    }

    Ok(OrganizePreview {
        target_root: archive_root.to_string_lossy().to_string(),
        moves,
        skipped_count,
    })
}

fn safe_move(from: &Path, to: &Path) -> Result<(), String> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {}", e))?;
    }

    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(rename_err) => {
            if from.is_file() {
                fs::copy(from, to).map_err(|e| format!("跨磁盘复制失败: {}", e))?;
                fs::remove_file(from).map_err(|e| format!("清理源文件失败: {}", e))?;
                Ok(())
            } else {
                Err(format!("移动失败: {}", rename_err))
            }
        }
    }
}

pub fn execute_planned_moves(
    planned: Vec<PlannedMove>,
    skipped_count: usize,
    source: &str,
) -> (OrganizeResult, Option<OrganizeBatch>) {
    let batch_id = format!("batch_{}", Local::now().timestamp_millis());
    let mut completed = Vec::new();
    let mut failed = Vec::new();

    for mv in planned {
        let from_path = PathBuf::from(&mv.from);
        let to_path = PathBuf::from(&mv.to);

        if !from_path.exists() {
            failed.push(format!("文件不存在: {}", mv.file_name));
            continue;
        }

        let actual_target = if to_path.exists() {
            let parent = to_path.parent().unwrap_or_else(|| Path::new("."));
            resolve_unique_target(parent, &mv.file_name)
        } else {
            to_path
        };

        match safe_move(&from_path, &actual_target) {
            Ok(()) => {
                completed.push(FileMoveRecord {
                    from: mv.from,
                    to: actual_target.to_string_lossy().to_string(),
                    file_name: mv.file_name,
                    category: mv.category,
                    category_label: mv.category_label,
                });
            }
            Err(err) => {
                failed.push(format!("{}: {}", mv.file_name, err));
            }
        }
    }

    let moved_count = completed.len();
    let batch = if completed.is_empty() {
        None
    } else {
        Some(OrganizeBatch {
            id: batch_id.clone(),
            timestamp: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
            source: source.to_string(),
            moves: completed.clone(),
        })
    };

    let result = OrganizeResult {
        batch_id,
        moved_count,
        skipped_count,
        failed,
        moves: completed,
    };

    (result, batch)
}

pub fn organize_dropped_paths(
    paths: Vec<String>,
    config: &AppConfig,
) -> Result<(OrganizeResult, Option<OrganizeBatch>), String> {
    let desktop_dir = get_desktop_dir()?;
    let archive_root = desktop_dir.join(&config.archive_dir_name);

    let mut planned = Vec::new();
    let mut skipped_count = 0usize;

    for raw in paths {
        let src = PathBuf::from(&raw);
        if !src.exists() {
            skipped_count += 1;
            continue;
        }

        let file_name = match src.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => {
                skipped_count += 1;
                continue;
            }
        };

        // 防止把归档根目录自身或受保护项拖进来操作
        if src == archive_root || src.starts_with(&archive_root) || is_item_protected(&file_name, config) {
            skipped_count += 1;
            continue;
        }

        let is_dir = src.is_dir();
        let category = classify_path(&src, is_dir).to_string();
        let label = category_label(&category).to_string();
        let modified_at = src
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let (target_dir, display_label) =
            resolve_destination_dir(&archive_root, &file_name, &label, modified_at, config);
        let target_path = resolve_unique_target(&target_dir, &file_name);

        planned.push(PlannedMove {
            from: src.to_string_lossy().to_string(),
            to: target_path.to_string_lossy().to_string(),
            file_name,
            category,
            category_label: display_label,
        });
    }

    Ok(execute_planned_moves(planned, skipped_count, "drop"))
}

pub fn undo_batch(batch: &OrganizeBatch) -> UndoResult {
    let mut restored_count = 0usize;
    let mut failed = Vec::new();

    for record in batch.moves.iter().rev() {
        let current_path = PathBuf::from(&record.to);
        let original_path = PathBuf::from(&record.from);

        if !current_path.exists() {
            failed.push(format!("找不到待还原文件: {}", record.file_name));
            continue;
        }

        let restore_target = if original_path.exists() {
            let parent = original_path.parent().unwrap_or_else(|| Path::new("."));
            resolve_unique_target(parent, &record.file_name)
        } else {
            original_path
        };

        match safe_move(&current_path, &restore_target) {
            Ok(()) => {
                restored_count += 1;
                // 若分类目录已空则自动清理
                if let Some(parent) = current_path.parent() {
                    let _ = fs::remove_dir(parent);
                }
            }
            Err(err) => failed.push(format!("{}: {}", record.file_name, err)),
        }
    }

    UndoResult {
        restored_count,
        failed,
    }
}

pub fn open_path(path: &str) -> Result<(), String> {
    Command::new("open")
        .arg(path)
        .spawn()
        .map_err(|e| format!("打开文件失败: {}", e))?;
    Ok(())
}

pub fn reveal_path_in_finder(path: &str) -> Result<(), String> {
    Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn()
        .map_err(|e| format!("在 Finder 中显示失败: {}", e))?;
    Ok(())
}

pub fn move_to_trash(path: &str, config: &AppConfig) -> Result<(), String> {
    let target = Path::new(path);
    if is_path_protected(target, config) {
        return Err("该文件或文件夹已设为受保护，禁止删除或移动".to_string());
    }
    trash::delete(path).map_err(|e| format!("移至废纸篓失败: {}", e))
}

pub fn generate_image_thumbnail(
    path: &str,
    cache_dir: &Path,
    max_px: u32,
) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let src = Path::new(path);
    if !src.exists() || src.is_dir() {
        return Err("文件不存在".to_string());
    }

    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let is_image = matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "heic" | "bmp" | "tiff" | "tif"
    );
    let is_quicklook_doc = matches!(
        ext.as_str(),
        "pdf" | "mp4" | "mov" | "m4v" | "mkv" | "avi" | "docx" | "pptx" | "xlsx" | "pages" | "key" | "numbers"
    );

    if !is_image && !is_quicklook_doc {
        return Err("不支持的预览格式".to_string());
    }

    let mtime = src
        .metadata()
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut hasher = DefaultHasher::new();
    path.hash(&mut hasher);
    mtime.hash(&mut hasher);
    max_px.hash(&mut hasher);
    let key = hasher.finish();

    let thumbs_dir = cache_dir.join("thumbs");
    let _ = fs::create_dir_all(&thumbs_dir);

    if is_image {
        let cached_path = thumbs_dir.join(format!("{:x}.jpg", key));
        if !cached_path.exists() {
            let status = Command::new("sips")
                .args([
                    "-s",
                    "format",
                    "jpeg",
                    "-s",
                    "formatOptions",
                    "82",
                    "-Z",
                    &max_px.to_string(),
                    path,
                    "--out",
                    &cached_path.to_string_lossy(),
                ])
                .output()
                .map_err(|e| format!("生成图片缩略图失败: {}", e))?;

            if !status.status.success() || !cached_path.exists() {
                return Err("无法转换该图片缩略图".to_string());
            }
        }
        let bytes = fs::read(&cached_path).map_err(|e| format!("读取缩略图失败: {}", e))?;
        return Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)));
    }

    // 使用 macOS 原生 QuickLook (qlmanage -t) 为 PDF/录屏视频/Office 生成真实首帧与封面缩略图
    let cached_png = thumbs_dir.join(format!("{:x}.png", key));
    if !cached_png.exists() {
        let tmp_dir = thumbs_dir.join(format!("ql_{:x}", key));
        let _ = fs::create_dir_all(&tmp_dir);
        let output = Command::new("qlmanage")
            .args([
                "-t",
                "-s",
                &max_px.to_string(),
                "-o",
                &tmp_dir.to_string_lossy(),
                path,
            ])
            .output()
            .map_err(|e| format!("调用 QuickLook 生成缩略图失败: {}", e))?;

        let mut found_png = None;
        if output.status.success() {
            if let Ok(entries) = fs::read_dir(&tmp_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.extension().and_then(|e| e.to_str()) == Some("png") {
                        found_png = Some(p);
                        break;
                    }
                }
            }
        }

        if let Some(src_png) = found_png {
            let _ = fs::rename(&src_png, &cached_png);
        }
        let _ = fs::remove_dir_all(&tmp_dir);

        if !cached_png.exists() {
            return Err("QuickLook 无法生成该文件缩略图".to_string());
        }
    }

    let bytes = fs::read(&cached_png).map_err(|e| format!("读取 QuickLook 缩略图失败: {}", e))?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

/// 读取当前 macOS 桌面图标是否处于隐藏状态
pub fn is_desktop_icons_hidden() -> bool {
    let output = Command::new("defaults")
        .args(["read", "com.apple.finder", "CreateDesktop"])
        .output();

    match output {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_lowercase();
            text == "0" || text == "false"
        }
        _ => false,
    }
}

/// 一键隐藏 / 显示 macOS 桌面全部图标（会议投屏神器）
pub fn set_desktop_icons_hidden(hidden: bool) -> Result<bool, String> {
    let val = if hidden { "false" } else { "true" };
    let status = Command::new("defaults")
        .args(["write", "com.apple.finder", "CreateDesktop", "-bool", val])
        .status()
        .map_err(|e| format!("设置 Finder 桌面图标显隐失败: {}", e))?;
    if !status.success() {
        return Err("写入 Finder 配置失败".to_string());
    }
    let _ = Command::new("killall").arg("Finder").status();
    Ok(hidden)
}

/// 管理 macOS 开机自启 LaunchAgent plist
pub fn apply_launch_at_login(enabled: bool) -> Result<(), String> {
    let Some(home) = dirs::home_dir() else {
        return Err("无法获取用户主目录".to_string());
    };
    let agents_dir = home.join("Library/LaunchAgents");
    let plist_path = agents_dir.join("com.iostimor.deskguard.plist");

    if !enabled {
        if plist_path.exists() {
            let _ = fs::remove_file(&plist_path);
        }
        return Ok(());
    }

    let exe = std::env::current_exe().map_err(|e| format!("无法获取应用路径: {}", e))?;
    let exe_str = exe.to_string_lossy();
    let _ = fs::create_dir_all(&agents_dir);

    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.iostimor.deskguard</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
</dict>
</plist>
"#,
        exe_str
    );

    fs::write(&plist_path, plist).map_err(|e| format!("写入开机自启配置失败: {}", e))
}
