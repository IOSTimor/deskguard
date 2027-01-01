mod desktop;
mod state;

use desktop::{
    apply_launch_at_login, build_organize_preview, build_shelf_item, copy_paths_to_clipboard_macos,
    count_scope_items, execute_planned_moves, generate_image_thumbnail, get_desktop_dir,
    get_downloads_dir, is_desktop_icons_hidden, move_to_trash, normalize_scope, open_path,
    organize_dropped_paths, pick_folder_macos, reveal_path_in_finder, scan_disk_insights,
    scan_scope_items, set_desktop_icons_hidden, undo_batch, DesktopOverview, DiskInsights,
    OrganizePreview, OrganizeResult, UndoResult,
};
use notify::{RecursiveMode, Watcher};
use state::{
    AppConfig, AppState, CustomFolder, KeywordRule, OrganizeBatch, ShelfItem, WindowPosition,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
#[cfg(target_os = "macos")]
use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};

/// 在 macOS 上为悬浮小狗/星河层开启全桌面空间与全屏应用上方常驻显示
#[cfg(target_os = "macos")]
fn enable_all_spaces_and_fullscreen_overlay(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    if let Ok(ns_win_ptr) = window.ns_window() {
        let ns_window = unsafe { &*(ns_win_ptr as *const NSWindow) };
        let current = ns_window.collectionBehavior();
        ns_window.setCollectionBehavior(
            (current & !NSWindowCollectionBehavior::MoveToActiveSpace)
                | NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
    }
}

/// 在 macOS 上为管理面板设置单空间独占 + 唤起时自动迁移至当前活跃空间（不重复出现在其他桌面）
#[cfg(target_os = "macos")]
fn enable_move_to_active_space(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    if let Ok(ns_win_ptr) = window.ns_window() {
        let ns_window = unsafe { &*(ns_win_ptr as *const NSWindow) };
        let current = ns_window.collectionBehavior();
        ns_window.setCollectionBehavior(
            (current & !NSWindowCollectionBehavior::CanJoinAllSpaces)
                | NSWindowCollectionBehavior::MoveToActiveSpace
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
    }
}

/// 检查窗口当前是否正显示在用户所处的 macOS 活跃桌面空间中
#[cfg(target_os = "macos")]
fn is_window_on_active_space(window: &tauri::WebviewWindow) -> bool {
    use objc2_app_kit::NSWindow;

    window
        .ns_window()
        .ok()
        .map(|ptr| unsafe { (&*(ptr as *const NSWindow)).isOnActiveSpace() })
        .unwrap_or(true)
}

#[cfg(not(target_os = "macos"))]
fn is_window_on_active_space(_window: &tauri::WebviewWindow) -> bool {
    true
}

#[tauri::command]
async fn scan_desktop(
    state: State<'_, AppState>,
    scope: Option<String>,
) -> Result<DesktopOverview, String> {
    let scope_key = normalize_scope(scope.as_deref());
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let undo_count = state
        .history
        .lock()
        .map_err(|_| "读取历史锁失败".to_string())?
        .len();

    tauri::async_runtime::spawn_blocking(move || {
        let (scope_dir, items, total_size) = scan_scope_items(&config, &scope_key)?;
        let desktop_count = if scope_key == "desktop" {
            items.len()
        } else {
            count_scope_items(&config, "desktop")
        };
        let downloads_count = if scope_key == "downloads" {
            items.len()
        } else {
            count_scope_items(&config, "downloads")
        };

        let mut custom_counts = HashMap::new();
        for folder in &config.custom_folders {
            let key = format!("custom:{}", folder.id);
            let count = if scope_key == key {
                items.len()
            } else {
                count_scope_items(&config, &key)
            };
            custom_counts.insert(folder.id.clone(), count);
        }

        Ok(DesktopOverview {
            scope: scope_key,
            desktop_path: scope_dir.to_string_lossy().to_string(),
            items,
            total_size,
            desktop_count,
            downloads_count,
            custom_counts,
            undo_count,
            config,
        })
    })
    .await
    .map_err(|e| format!("扫描目录任务中断: {}", e))?
}

#[tauri::command]
async fn scan_disk_cleanup(
    state: State<'_, AppState>,
    scope: Option<String>,
) -> Result<DiskInsights, String> {
    let scope_key = normalize_scope(scope.as_deref());
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();

    tauri::async_runtime::spawn_blocking(move || scan_disk_insights(&config, &scope_key))
        .await
        .map_err(|e| format!("磁盘瘦身扫描任务中断: {}", e))?
}

#[tauri::command]
fn preview_organize(
    state: State<'_, AppState>,
    scope: Option<String>,
) -> Result<OrganizePreview, String> {
    let scope_key = normalize_scope(scope.as_deref());
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    build_organize_preview(&config, &scope_key)
}

#[tauri::command]
fn execute_organize(
    app: AppHandle,
    state: State<'_, AppState>,
    scope: Option<String>,
) -> Result<OrganizeResult, String> {
    let scope_key = normalize_scope(scope.as_deref());
    let result = run_organize_internal(&app, &state, "one_click", &scope_key)?;
    Ok(result)
}

fn run_organize_internal(
    app: &AppHandle,
    state: &AppState,
    source: &str,
    scope: &str,
) -> Result<OrganizeResult, String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let preview = build_organize_preview(&config, scope)?;
    let (result, batch) = execute_planned_moves(preview.moves, preview.skipped_count, source);

    if let Some(b) = batch {
        let mut history = state
            .history
            .lock()
            .map_err(|_| "写入历史锁失败".to_string())?;
        history.push(b);
        if history.len() > 20 {
            let drain_count = history.len() - 20;
            history.drain(0..drain_count);
        }
        state.save_history(&history)?;
    }

    let _ = app.emit("desktop-updated", ());
    if result.moved_count > 0 {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.stats.total_organized_files = cfg
                .stats
                .total_organized_files
                .saturating_add(result.moved_count as u64);
            cfg.stats.total_organize_runs = cfg.stats.total_organize_runs.saturating_add(1);
            let _ = state.save_config(&cfg);
        }
        trigger_organize_celebration(app, result.moved_count);
    }
    Ok(result)
}

fn is_orb_label(label: &str) -> bool {
    label == "floating-icon" || label.starts_with("floating-icon-")
}

fn get_active_orb_label(app: &AppHandle) -> String {
    app.try_state::<AppState>()
        .and_then(|st| st.window_sync.lock().ok().and_then(|s| s.active_orb_label.clone()))
        .unwrap_or_else(|| "floating-icon".to_string())
}

fn monitor_signature(window: &tauri::WebviewWindow) -> Option<(i32, i32, u32, u32)> {
    window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height))
}

/// 确保每个物理显示器上都有一只常驻悬浮小狗（主屏为 floating-icon，其余屏为 floating-icon-1..N）
fn sync_orb_windows_for_monitors(app: &AppHandle) {
    let Ok(monitors) = app.available_monitors() else {
        return;
    };

    let primary_sig = app
        .get_webview_window("floating-icon")
        .and_then(|w| monitor_signature(&w));

    let mut extra_idx = 1usize;
    for mon in monitors {
        let sig = (
            mon.position().x,
            mon.position().y,
            mon.size().width,
            mon.size().height,
        );
        if Some(sig) == primary_sig {
            continue;
        }
        let label = format!("floating-icon-{}", extra_idx);
        extra_idx += 1;

        if app.get_webview_window(&label).is_some() {
            continue;
        }

        let wa = mon.work_area();
        let scale = mon.scale_factor().max(0.5);
        let orb_w_px = (84.0 * scale).round() as i32;
        let pad_px = (28.0 * scale).round() as i32;
        let x = wa.position.x + wa.size.width as i32 - orb_w_px - pad_px;
        let y = wa.position.y + (96.0 * scale).round() as i32;

        if let Ok(extra_orb) = tauri::WebviewWindowBuilder::new(
            app,
            &label,
            tauri::WebviewUrl::App("index.html?window=orb".into()),
        )
        .title("旺财守护 Orb")
        .inner_size(84.0, 88.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .visible(true)
        .build()
        {
            let _ = extra_orb.set_position(PhysicalPosition::new(x, y));
            let _ = extra_orb.set_visible_on_all_workspaces(true);
            #[cfg(target_os = "macos")]
            enable_all_spaces_and_fullscreen_overlay(&extra_orb);
        }
    }

    // 清理已拔出外接显示器遗留的多余悬浮小狗窗口
    for stale_idx in extra_idx..=8 {
        let stale_label = format!("floating-icon-{}", stale_idx);
        if let Some(win) = app.get_webview_window(&stale_label) {
            let _ = win.close();
        }
    }
}

/// 整理完成后的星辉庆祝动效（通知 3D 小狗开心庆祝 + 在小狗位置绽放星辉涟漪）
fn trigger_organize_celebration(app: &AppHandle, moved_count: usize) {
    let _ = app.emit("organize-celebrate", moved_count);

    let app_clone = app.clone();
    std::thread::spawn(move || {
        let orb_label = get_active_orb_label(&app_clone);
        let Some(orb) = app_clone
            .get_webview_window(&orb_label)
            .or_else(|| app_clone.get_webview_window("floating-icon"))
        else {
            return;
        };
        let Some(trail_win) = app_clone.get_webview_window("trail-overlay") else {
            return;
        };
        let (Ok(orb_pos), Ok(orb_size)) = (orb.outer_position(), orb.outer_size()) else {
            return;
        };
        let (mon_x, mon_y, mon_w, mon_h, mon_scale) = orb
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| {
                (
                    m.position().x,
                    m.position().y,
                    m.size().width as i32,
                    m.size().height as i32,
                    m.scale_factor(),
                )
            })
            .unwrap_or((0, 0, 1440, 900, 1.0));

        let safe_scale = mon_scale.max(0.5);
        let cx = (orb_pos.x as f64 + orb_size.width as f64 * 0.5 - mon_x as f64) / safe_scale;
        let cy = (orb_pos.y as f64 + orb_size.height as f64 * 0.5 - mon_y as f64) / safe_scale;

        let _ = trail_win.set_ignore_cursor_events(true);
        let _ = trail_win.set_position(PhysicalPosition::new(mon_x, mon_y));
        let _ = trail_win.set_size(PhysicalSize::new(mon_w.max(1) as u32, mon_h.max(1) as u32));
        let _ = trail_win.show();

        let _ = trail_win.emit("galaxy-celebrate", [cx, cy]);

        std::thread::sleep(Duration::from_millis(1200));
        if let Some(state) = app_clone.try_state::<AppState>() {
            // 仅在没有进行中的滑行动画时隐藏
            let _ = state.anim_generation.load(Ordering::SeqCst);
            let _ = trail_win.hide();
        }
    });
}

#[tauri::command]
fn organize_dropped_files(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<OrganizeResult, String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let (result, batch) = organize_dropped_paths(paths, &config)?;

    if let Some(b) = batch {
        let mut history = state
            .history
            .lock()
            .map_err(|_| "写入历史锁失败".to_string())?;
        history.push(b);
        if history.len() > 20 {
            let drain_count = history.len() - 20;
            history.drain(0..drain_count);
        }
        state.save_history(&history)?;
    }

    if result.moved_count > 0 {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.stats.total_organized_files = cfg
                .stats
                .total_organized_files
                .saturating_add(result.moved_count as u64);
            cfg.stats.total_organize_runs = cfg.stats.total_organize_runs.saturating_add(1);
            let _ = state.save_config(&cfg);
        }
    }

    let _ = app.emit("desktop-updated", ());
    Ok(result)
}

#[tauri::command]
fn get_shelf_items(state: State<'_, AppState>) -> Result<Vec<ShelfItem>, String> {
    let mut shelf = state
        .shelf
        .lock()
        .map_err(|_| "读取中转篮锁失败".to_string())?;
    let before = shelf.len();
    shelf.retain(|item| Path::new(&item.path).exists());
    if shelf.len() != before {
        let _ = state.save_shelf(&shelf);
    }
    Ok(shelf.clone())
}

#[tauri::command]
fn add_shelf_items(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<ShelfItem>, String> {
    let mut shelf = state
        .shelf
        .lock()
        .map_err(|_| "写入中转篮锁失败".to_string())?;
    shelf.retain(|item| Path::new(&item.path).exists());

    for raw in paths {
        let p = PathBuf::from(&raw);
        if shelf.iter().any(|existing| existing.path == raw) {
            continue;
        }
        if let Some(item) = build_shelf_item(&p) {
            shelf.insert(0, item);
        }
    }
    state.save_shelf(&shelf)?;
    let out = shelf.clone();
    drop(shelf);
    let _ = app.emit("shelf-updated", out.len());
    Ok(out)
}

#[tauri::command]
fn remove_shelf_item(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<ShelfItem>, String> {
    let mut shelf = state
        .shelf
        .lock()
        .map_err(|_| "更新中转篮锁失败".to_string())?;
    shelf.retain(|item| item.path != path);
    state.save_shelf(&shelf)?;
    let out = shelf.clone();
    drop(shelf);
    let _ = app.emit("shelf-updated", out.len());
    Ok(out)
}

#[tauri::command]
fn clear_shelf(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut shelf = state
        .shelf
        .lock()
        .map_err(|_| "清空中转篮锁失败".to_string())?;
    shelf.clear();
    state.save_shelf(&shelf)?;
    drop(shelf);
    let _ = app.emit("shelf-updated", 0usize);
    Ok(())
}

#[tauri::command]
fn copy_shelf_to_clipboard(
    state: State<'_, AppState>,
    paths: Option<Vec<String>>,
) -> Result<usize, String> {
    let targets = match paths {
        Some(list) if !list.is_empty() => list,
        _ => {
            let shelf = state
                .shelf
                .lock()
                .map_err(|_| "读取中转篮锁失败".to_string())?;
            shelf.iter().map(|i| i.path.clone()).collect()
        }
    };
    copy_paths_to_clipboard_macos(&targets)
}

#[tauri::command]
fn organize_shelf_items(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OrganizeResult, String> {
    let paths: Vec<String> = {
        let shelf = state
            .shelf
            .lock()
            .map_err(|_| "读取中转篮锁失败".to_string())?;
        shelf.iter().map(|i| i.path.clone()).collect()
    };
    if paths.is_empty() {
        return Err("中转篮暂无可归类的文件".to_string());
    }
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let (result, batch) = organize_dropped_paths(paths, &config)?;
    if let Some(b) = batch {
        let mut history = state
            .history
            .lock()
            .map_err(|_| "写入历史锁失败".to_string())?;
        history.push(b);
        if history.len() > 20 {
            let drain_count = history.len() - 20;
            history.drain(0..drain_count);
        }
        state.save_history(&history)?;
    }
    if result.moved_count > 0 {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.stats.total_organized_files = cfg
                .stats
                .total_organized_files
                .saturating_add(result.moved_count as u64);
            cfg.stats.total_organize_runs = cfg.stats.total_organize_runs.saturating_add(1);
            let _ = state.save_config(&cfg);
        }
        if let Ok(mut shelf) = state.shelf.lock() {
            shelf.retain(|item| Path::new(&item.path).exists());
            let _ = state.save_shelf(&shelf);
            let _ = app.emit("shelf-updated", shelf.len());
        }
        trigger_organize_celebration(&app, result.moved_count);
    }
    let _ = app.emit("desktop-updated", ());
    Ok(result)
}

#[tauri::command]
async fn pick_custom_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<AppConfig>, String> {
    let picked = tauri::async_runtime::spawn_blocking(pick_folder_macos)
        .await
        .map_err(|e| format!("选择文件夹任务中断: {}", e))??;

    let Some(path_buf) = picked else {
        return Ok(None);
    };

    let path_str = path_buf.to_string_lossy().to_string();
    let name = path_buf
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| path_str.clone());

    let updated = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "写入配置锁失败".to_string())?;
        if !cfg
            .custom_folders
            .iter()
            .any(|f| f.path.eq_ignore_ascii_case(&path_str))
        {
            let id = format!(
                "cf_{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis())
                    .unwrap_or(0)
            );
            cfg.custom_folders.push(CustomFolder {
                id,
                name,
                path: path_str,
            });
            state.save_config(&cfg)?;
        }
        cfg.clone()
    };

    let _ = app.emit("desktop-updated", ());
    Ok(Some(updated))
}

#[tauri::command]
fn remove_custom_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "写入配置锁失败".to_string())?;
        cfg.custom_folders.retain(|f| f.id != id);
        state.save_config(&cfg)?;
        cfg.clone()
    };
    let _ = app.emit("desktop-updated", ());
    Ok(updated)
}

#[tauri::command]
fn toggle_orb_drop_mode(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let next_mode = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "写入配置锁失败".to_string())?;
        cfg.orb_drop_mode = if cfg.orb_drop_mode == "shelf" {
            "organize".to_string()
        } else {
            "shelf".to_string()
        };
        state.save_config(&cfg)?;
        cfg.orb_drop_mode.clone()
    };
    let _ = app.emit("orb-drop-mode-changed", &next_mode);
    let _ = app.emit("desktop-updated", ());
    Ok(next_mode)
}

#[tauri::command]
fn undo_last_organize(app: AppHandle, state: State<'_, AppState>) -> Result<UndoResult, String> {
    let last_batch = {
        let mut history = state
            .history
            .lock()
            .map_err(|_| "读取历史锁失败".to_string())?;
        let popped = history.pop();
        if popped.is_some() {
            state.save_history(&history)?;
        }
        popped
    };

    let Some(batch) = last_batch else {
        return Err("没有可撤销的整理记录".to_string());
    };

    let result = undo_batch(&batch);
    let _ = app.emit("desktop-updated", ());
    Ok(result)
}

#[tauri::command]
fn get_history(state: State<'_, AppState>) -> Result<Vec<OrganizeBatch>, String> {
    let history = state
        .history
        .lock()
        .map_err(|_| "读取历史锁失败".to_string())?;
    Ok(history.iter().rev().cloned().collect())
}

#[tauri::command]
fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<AppConfig, String> {
    let mut current = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?;
    let sanitized_dir = config
        .archive_dir_name
        .trim()
        .replace(['/', '\\'], "");
    let archive_dir_name = if sanitized_dir.is_empty() || sanitized_dir == "." || sanitized_dir == ".." {
        "整理归档".to_string()
    } else {
        sanitized_dir
    };
    let mut protected_names: Vec<String> = config
        .protected_names
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    protected_names.sort();
    protected_names.dedup();

    let mut protected_patterns: Vec<String> = config
        .protected_patterns
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    protected_patterns.sort();
    protected_patterns.dedup();

    let custom_keyword_rules: Vec<KeywordRule> = config
        .custom_keyword_rules
        .into_iter()
        .filter_map(|r| {
            let kw = r.keyword.trim().to_string();
            let folder = r.folder_name.trim().replace(['/', '\\'], "");
            if kw.is_empty() || folder.is_empty() || folder == "." || folder == ".." {
                None
            } else {
                Some(KeywordRule {
                    keyword: kw,
                    folder_name: folder,
                })
            }
        })
        .collect();

    let prev_launch = current.launch_at_login;
    let prev_hide_dock = current.hide_dock_icon;

    let orb_drop_mode = if config.orb_drop_mode == "shelf" {
        "shelf".to_string()
    } else {
        "organize".to_string()
    };
    let theme_preset = match config.theme_preset.as_str() {
        "glacier" | "amber" | "minimal" => config.theme_preset,
        _ => "galaxy".to_string(),
    };

    let merged = AppConfig {
        archive_dir_name,
        include_folders: config.include_folders,
        enabled_categories: config.enabled_categories,
        protected_names,
        protected_patterns,
        setup_completed: config.setup_completed,
        auto_organize_enabled: config.auto_organize_enabled,
        auto_organize_delay_secs: config.auto_organize_delay_secs.clamp(5, 300),
        organize_by_month: config.organize_by_month,
        custom_keyword_rules,
        hide_dock_icon: config.hide_dock_icon,
        launch_at_login: config.launch_at_login,
        orb_position: current.orb_position.clone(),
        custom_folders: if config.custom_folders.is_empty() && !current.custom_folders.is_empty() {
            current.custom_folders.clone()
        } else {
            config.custom_folders
        },
        orb_drop_mode: orb_drop_mode.clone(),
        theme_preset,
        stats: current.stats.clone(),
    };
    *current = merged.clone();
    state.save_config(&merged)?;
    let _ = app.emit("orb-drop-mode-changed", &orb_drop_mode);

    if merged.launch_at_login != prev_launch {
        let _ = apply_launch_at_login(merged.launch_at_login);
    }

    #[cfg(target_os = "macos")]
    if merged.hide_dock_icon != prev_hide_dock {
        let policy = if merged.hide_dock_icon {
            tauri::ActivationPolicy::Accessory
        } else {
            tauri::ActivationPolicy::Regular
        };
        let _ = app.set_activation_policy(policy);
    }

    let _ = app.emit("desktop-updated", ());
    Ok(merged)
}

#[tauri::command]
fn toggle_protect_item(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<AppConfig, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("文件或文件夹名称不能为空".to_string());
    }

    let mut current = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?;

    if let Some(idx) = current
        .protected_names
        .iter()
        .position(|p| p.eq_ignore_ascii_case(&trimmed))
    {
        current.protected_names.remove(idx);
    } else {
        current.protected_names.push(trimmed);
    }

    let updated = current.clone();
    state.save_config(&updated)?;
    let _ = app.emit("desktop-updated", ());
    Ok(updated)
}

#[tauri::command]
fn open_item(path: String) -> Result<(), String> {
    open_path(&path)
}

#[tauri::command]
fn reveal_in_finder(path: String) -> Result<(), String> {
    reveal_path_in_finder(&path)
}

#[tauri::command]
fn trash_item(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let file_size = std::fs::metadata(&path)
        .ok()
        .filter(|m| !m.is_dir())
        .map(|m| m.len())
        .unwrap_or(0);
    move_to_trash(&path, &config)?;
    if let Ok(mut cfg) = state.config.lock() {
        cfg.stats.total_cleaned_files = cfg.stats.total_cleaned_files.saturating_add(1);
        cfg.stats.total_freed_bytes = cfg.stats.total_freed_bytes.saturating_add(file_size);
        let _ = state.save_config(&cfg);
    }
    let _ = app.emit("desktop-updated", ());
    Ok(())
}

#[tauri::command]
fn trash_items(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<usize, String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "读取配置锁失败".to_string())?
        .clone();
    let mut deleted = 0usize;
    let mut freed_bytes = 0u64;
    for path in paths {
        let size = std::fs::metadata(&path)
            .ok()
            .filter(|m| !m.is_dir())
            .map(|m| m.len())
            .unwrap_or(0);
        if move_to_trash(&path, &config).is_ok() {
            deleted += 1;
            freed_bytes = freed_bytes.saturating_add(size);
        }
    }
    if deleted > 0 {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.stats.total_cleaned_files = cfg
                .stats
                .total_cleaned_files
                .saturating_add(deleted as u64);
            cfg.stats.total_freed_bytes = cfg.stats.total_freed_bytes.saturating_add(freed_bytes);
            let _ = state.save_config(&cfg);
        }
        let _ = app.emit("desktop-updated", ());
    }
    Ok(deleted)
}

#[tauri::command]
async fn get_image_thumbnail(
    state: State<'_, AppState>,
    path: String,
    max_size: Option<u32>,
) -> Result<String, String> {
    let size = max_size.unwrap_or(180).clamp(64, 960);
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || generate_image_thumbnail(&path, &data_dir, size))
        .await
        .map_err(|e| format!("缩略图任务中断: {}", e))?
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct OrbGlidePayload {
    state: &'static str,
    roll: f64,
    rotate_x: f64,
    rotate_y: f64,
    lift: f64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct GalaxyTrailPayload {
    points: Vec<[f64; 2]>,
    duration_ms: f64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PanelDragPointPayload {
    x: f64,
    y: f64,
    reset: bool,
}

/// 获取显示器可用工作区（自动排除 macOS 顶部菜单栏与底部/侧边 Dock 工作栏）
fn monitor_work_area(window: &tauri::WebviewWindow) -> (i32, i32, i32, i32, f64) {
    window
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let wa = m.work_area();
            (
                wa.position.x,
                wa.position.y,
                wa.size.width as i32,
                wa.size.height as i32,
                m.scale_factor(),
            )
        })
        .unwrap_or((0, 28, 1440, 800, 1.0))
}

/// Chaikin 折线平滑，保留精确起点与终点，消除拖动采样折角
fn smooth_polyline(points: &[(f64, f64)]) -> Vec<(f64, f64)> {
    if points.len() <= 2 {
        return points.to_vec();
    }
    let mut out = Vec::with_capacity(points.len() * 2);
    out.push(points[0]);
    for pair in points.windows(2) {
        let (x0, y0) = pair[0];
        let (x1, y1) = pair[1];
        out.push((0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1));
        out.push((0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1));
    }
    out.push(*points.last().unwrap());
    out
}

/// 按弧长在平滑路径上采样坐标及切线方向（单位向量）
fn sample_polyline_with_tangent(
    points: &[(f64, f64)],
    cum_lengths: &[f64],
    target_dist: f64,
) -> ((i32, i32), (f64, f64)) {
    if points.is_empty() {
        return ((0, 0), (0.0, 0.0));
    }
    if points.len() == 1 || target_dist <= 0.0 {
        let dir = if points.len() >= 2 {
            let dx = points[1].0 - points[0].0;
            let dy = points[1].1 - points[0].1;
            let len = dx.hypot(dy).max(0.0001);
            (dx / len, dy / len)
        } else {
            (0.0, 0.0)
        };
        return ((points[0].0.round() as i32, points[0].1.round() as i32), dir);
    }
    let total = *cum_lengths.last().unwrap_or(&0.0);
    if target_dist >= total {
        let last = *points.last().unwrap();
        let prev = points[points.len() - 2];
        let dx = last.0 - prev.0;
        let dy = last.1 - prev.1;
        let len = dx.hypot(dy).max(0.0001);
        return (
            (last.0.round() as i32, last.1.round() as i32),
            (dx / len, dy / len),
        );
    }

    for i in 1..cum_lengths.len() {
        if cum_lengths[i] >= target_dist {
            let seg_len = (cum_lengths[i] - cum_lengths[i - 1]).max(0.0001);
            let local_t = (target_dist - cum_lengths[i - 1]) / seg_len;
            let (x0, y0) = points[i - 1];
            let (x1, y1) = points[i];
            let x = x0 + (x1 - x0) * local_t;
            let y = y0 + (y1 - y0) * local_t;
            let dx = x1 - x0;
            let dy = y1 - y0;
            let len = dx.hypot(dy).max(0.0001);
            return ((x.round() as i32, y.round() as i32), (dx / len, dy / len));
        }
    }

    let last = *points.last().unwrap();
    ((last.0.round() as i32, last.1.round() as i32), (0.0, 0.0))
}

/// C2 连续五次平滑曲线（smootherstep）：起止速度与加速度均为 0，丝滑优雅、零顿挫
fn graceful_smootherstep(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

/// smootherstep 导数（归一化瞬时速度 0..1），用于驱动飞行侧倾与悬浮高度的自然呼吸
fn graceful_speed_envelope(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    // 导数 30 * t^2 * (1 - t)^2 在 t=0.5 处峰值为 1.875，归一化到 0..1
    (16.0 * t * t * (1.0 - t) * (1.0 - t)).clamp(0.0, 1.0)
}

/// 在列表停止拖动后，让悬浮图标沿列表拖动轨迹柔和匀速运动到列表右上角
fn schedule_orb_follow_trail(app: AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let my_gen = state.anim_generation.fetch_add(1, Ordering::SeqCst) + 1;

    std::thread::spawn(move || {
        // 等待列表拖动停止（140ms 内无新的 panel Moved 事件）
        std::thread::sleep(Duration::from_millis(140));

        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        if state.anim_generation.load(Ordering::SeqCst) != my_gen {
            return;
        }

        let Some(panel) = app.get_webview_window("panel") else {
            return;
        };
        let _ = panel.emit("panel-drag", "settled");
        let orb_label = get_active_orb_label(&app);
        let Some(orb) = app
            .get_webview_window(&orb_label)
            .or_else(|| app.get_webview_window("floating-icon"))
        else {
            return;
        };
        if !panel.is_visible().unwrap_or(false) {
            return;
        }

        let (Ok(mut panel_pos), Ok(panel_size), Ok(orb_pos), Ok(orb_size)) = (
            panel.outer_position(),
            panel.outer_size(),
            orb.outer_position(),
            orb.outer_size(),
        ) else {
            return;
        };

        let gap = 14i32;
        let panel_w = panel_size.width as i32;
        let panel_h = panel_size.height as i32;
        let orb_w = orb_size.width as i32;
        let orb_h = orb_size.height as i32;

        // 全屏坐标系用于星河画布，可用工作区（排除菜单栏与 Dock）用于约束窗口位置
        let (mon_x, mon_y, mon_w, mon_h, mon_scale) = panel
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| {
                (
                    m.position().x,
                    m.position().y,
                    m.size().width as i32,
                    m.size().height as i32,
                    m.scale_factor(),
                )
            })
            .unwrap_or((0, 0, 1440, 900, 1.0));
        let (wa_x, wa_y, wa_w, wa_h, _) = monitor_work_area(&panel);
        let margin = (10.0 * mon_scale).round() as i32;

        // 若用户将列表拖至底部 Dock 下方或顶部菜单栏上方，松手后自动轻柔约束回可用工作区内
        let max_panel_y = (wa_y + wa_h - panel_h - margin).max(wa_y + margin);
        let clamped_panel_y = panel_pos.y.clamp(wa_y + margin, max_panel_y);
        if clamped_panel_y != panel_pos.y {
            panel_pos.y = clamped_panel_y;
            if let Ok(mut sync) = state.window_sync.lock() {
                sync.active_source = Some(("panel-anim", Instant::now()));
                sync.last_panel_pos = Some((panel_pos.x, clamped_panel_y));
            }
            let _ = panel.set_position(PhysicalPosition::new(panel_pos.x, clamped_panel_y));
        }

        let raw_target_x = panel_pos.x + panel_w + gap;
        let target_x = if raw_target_x + orb_w > wa_x + wa_w - margin {
            // 若右侧超出工作区，紧贴工作区右缘并停在列表右上角区域
            (wa_x + wa_w - orb_w - margin).max(wa_x + margin)
        } else {
            raw_target_x.max(wa_x + margin)
        };
        let target_y = panel_pos
            .y
            .clamp(wa_y + margin, (wa_y + wa_h - orb_h - margin).max(wa_y + margin));

        let trail_points = if let Ok(mut sync) = state.window_sync.lock() {
            std::mem::take(&mut sync.panel_trail)
        } else {
            Vec::new()
        };

        // 构造图标飞行轨迹：起点(当前图标位置) -> 列表拖动轨迹(映射到右上角偏移) -> 终点(列表右上角)
        let mut raw_path: Vec<(f64, f64)> = vec![(orb_pos.x as f64, orb_pos.y as f64)];
        for (px, py) in trail_points {
            let wx = (px + panel_w + gap).clamp(wa_x + margin, (wa_x + wa_w - orb_w - margin).max(wa_x + margin)) as f64;
            let wy = py.clamp(wa_y + margin, (wa_y + wa_h - orb_h - margin).max(wa_y + margin)) as f64;
            if let Some(&(lx, ly)) = raw_path.last() {
                if (wx - lx).hypot(wy - ly) >= 18.0 {
                    raw_path.push((wx, wy));
                }
            }
        }
        let end_pt = (target_x as f64, target_y as f64);
        if let Some(&(lx, ly)) = raw_path.last() {
            if (end_pt.0 - lx).hypot(end_pt.1 - ly) >= 2.0 {
                raw_path.push(end_pt);
            } else {
                *raw_path.last_mut().unwrap() = end_pt;
            }
        }

        // 若几乎已在目标位置则直接结束
        if raw_path.len() < 2 {
            return;
        }

        // 两阶 Chaikin 丝带平滑：把折线化作柔顺无折角的丝绸轨迹
        let smoothed_once = smooth_polyline(&raw_path);
        let smoothed = smooth_polyline(&smoothed_once);
        let mut cum_lengths = Vec::with_capacity(smoothed.len());
        cum_lengths.push(0.0);
        for pair in smoothed.windows(2) {
            let seg = (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1);
            cum_lengths.push(cum_lengths.last().unwrap() + seg);
        }
        let total_len = *cum_lengths.last().unwrap_or(&0.0);
        if total_len < 3.0 {
            return;
        }

        // 从容优雅的巡航时长（约 760 物理像素/秒，限制在 480ms ~ 960ms）
        let duration_ms = ((total_len / 760.0) * 1000.0).clamp(480.0, 960.0);
        let duration = Duration::from_millis(duration_ms as u64);

        // 启动全屏鼠标穿透「星河轨道」覆盖层，与小狗中心 1:1 像素同步绘制
        if let Some(trail_win) = app.get_webview_window("trail-overlay") {
            let _ = trail_win.set_ignore_cursor_events(true);
            let _ = trail_win.set_position(PhysicalPosition::new(mon_x, mon_y));
            let _ = trail_win.set_size(PhysicalSize::new(mon_w.max(1) as u32, mon_h.max(1) as u32));
            let _ = trail_win.show();

            let half_w = orb_w as f64 * 0.5;
            let half_h = orb_h as f64 * 0.5;
            let safe_scale = mon_scale.max(0.5);
            let logical_points: Vec<[f64; 2]> = smoothed
                .iter()
                .map(|&(px, py)| {
                    [
                        (px + half_w - mon_x as f64) / safe_scale,
                        (py + half_h - mon_y as f64) / safe_scale,
                    ]
                })
                .collect();

            let _ = trail_win.emit(
                "galaxy-trail-start",
                GalaxyTrailPayload {
                    points: logical_points,
                    duration_ms,
                },
            );
        }

        let start_time = Instant::now();
        let mut frame_idx: u32 = 0;

        loop {
            if state.anim_generation.load(Ordering::SeqCst) != my_gen {
                let _ = orb.emit(
                    "orb-glide",
                    OrbGlidePayload {
                        state: "idle",
                        roll: 0.0,
                        rotate_x: 0.0,
                        rotate_y: 0.0,
                        lift: 0.0,
                    },
                );
                return;
            }

            let elapsed = start_time.elapsed();
            let t = (elapsed.as_secs_f64() / duration.as_secs_f64()).min(1.0);
            let eased = graceful_smootherstep(t);
            let speed_env = graceful_speed_envelope(t);
            let ((nx, ny), (tx, ty)) =
                sample_polyline_with_tangent(&smoothed, &cum_lengths, eased * total_len);

            if let Ok(mut sync) = state.window_sync.lock() {
                sync.last_orb_pos = Some((nx, ny));
                sync.active_source = Some(("orb-anim", Instant::now()));
            }
            let _ = orb.set_position(PhysicalPosition::new(nx, ny));

            // 每 3 帧（约 40Hz）推送一次实时方向侧倾与悬浮高度，由前端 GPU 平滑插值
            if frame_idx % 3 == 0 || t >= 1.0 {
                let _ = orb.emit(
                    "orb-glide",
                    OrbGlidePayload {
                        state: "flying",
                        roll: (tx * 9.5 * speed_env).clamp(-10.0, 10.0),
                        rotate_y: (tx * 13.0 * speed_env).clamp(-14.0, 14.0),
                        rotate_x: (-ty * 8.0 * speed_env).clamp(-9.0, 9.0),
                        lift: (speed_env * 5.5).clamp(0.0, 5.5),
                    },
                );
            }
            frame_idx = frame_idx.wrapping_add(1);

            if t >= 1.0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(8));
        }

        if orb_label == "floating-icon" {
            if let Ok(mut cfg) = state.config.lock() {
                cfg.orb_position = Some(WindowPosition {
                    x: target_x,
                    y: target_y,
                });
                let _ = state.save_config(&cfg);
            }
        }

        let _ = orb.emit(
            "orb-glide",
            OrbGlidePayload {
                state: "docked",
                roll: 0.0,
                rotate_x: 0.0,
                rotate_y: 0.0,
                lift: 0.0,
            },
        );

        // 等待星河轨道余晖与星尘粒子优雅消散后隐藏覆盖层（空闲零资源占用）
        std::thread::sleep(Duration::from_millis(950));
        if state.anim_generation.load(Ordering::SeqCst) == my_gen {
            if let Some(trail_win) = app.get_webview_window("trail-overlay") {
                let _ = trail_win.hide();
            }
        }
    });
}

/// 在小狗停止拖动后，让展开的列表沿小狗拖动轨迹柔和滑行并停靠在小狗身旁
fn schedule_panel_follow_trail(app: AppHandle, orb_label: String) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let my_gen = state.anim_generation.fetch_add(1, Ordering::SeqCst) + 1;

    std::thread::spawn(move || {
        // 等待小狗拖动停止（140ms 内无新的 floating-icon Moved 事件）
        std::thread::sleep(Duration::from_millis(140));

        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        if state.anim_generation.load(Ordering::SeqCst) != my_gen {
            return;
        }

        let Some(orb) = app.get_webview_window(&orb_label) else {
            return;
        };
        let Some(panel) = app.get_webview_window("panel") else {
            return;
        };
        if !panel.is_visible().unwrap_or(false) {
            return;
        }

        let (Ok(orb_pos), Ok(orb_size), Ok(panel_pos), Ok(panel_size)) = (
            orb.outer_position(),
            orb.outer_size(),
            panel.outer_position(),
            panel.outer_size(),
        ) else {
            return;
        };

        let gap = 14i32;
        let panel_w = panel_size.width as i32;
        let panel_h = panel_size.height as i32;
        let orb_w = orb_size.width as i32;

        let (mon_x, mon_y, mon_w, mon_h, mon_scale) = orb
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| {
                (
                    m.position().x,
                    m.position().y,
                    m.size().width as i32,
                    m.size().height as i32,
                    m.scale_factor(),
                )
            })
            .unwrap_or((0, 0, 1440, 900, 1.0));
        let (wa_x, wa_y, wa_w, wa_h, _) = monitor_work_area(&orb);
        let margin = (12.0 * mon_scale).round() as i32;

        let max_panel_x = (wa_x + wa_w - panel_w - margin).max(wa_x + margin);
        let max_panel_y = (wa_y + wa_h - panel_h - margin).max(wa_y + margin);

        // 优先停靠在小狗左侧，若左侧空间不够则停靠在右侧
        let place_on_right = orb_pos.x - panel_w - gap < wa_x + margin;
        let x_offset = if place_on_right {
            orb_w + gap
        } else {
            -(panel_w + gap)
        };

        let target_x = (orb_pos.x + x_offset).clamp(wa_x + margin, max_panel_x);
        let target_y = orb_pos.y.clamp(wa_y + margin, max_panel_y);

        let orb_trail = if let Ok(mut sync) = state.window_sync.lock() {
            std::mem::take(&mut sync.orb_trail)
        } else {
            Vec::new()
        };

        // 构造列表飞行轨迹：当前列表位置 -> 沿小狗拖动轨迹映射 -> 最终停靠在小狗身旁
        let mut raw_path: Vec<(f64, f64)> = vec![(panel_pos.x as f64, panel_pos.y as f64)];
        for (ox, oy) in orb_trail {
            let wx = (ox + x_offset).clamp(wa_x + margin, max_panel_x) as f64;
            let wy = oy.clamp(wa_y + margin, max_panel_y) as f64;
            if let Some(&(lx, ly)) = raw_path.last() {
                if (wx - lx).hypot(wy - ly) >= 18.0 {
                    raw_path.push((wx, wy));
                }
            }
        }
        let end_pt = (target_x as f64, target_y as f64);
        if let Some(&(lx, ly)) = raw_path.last() {
            if (end_pt.0 - lx).hypot(end_pt.1 - ly) >= 2.0 {
                raw_path.push(end_pt);
            } else {
                *raw_path.last_mut().unwrap() = end_pt;
            }
        }

        if raw_path.len() < 2 {
            return;
        }

        let smoothed_once = smooth_polyline(&raw_path);
        let smoothed = smooth_polyline(&smoothed_once);
        let mut cum_lengths = Vec::with_capacity(smoothed.len());
        cum_lengths.push(0.0);
        for pair in smoothed.windows(2) {
            let seg = (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1);
            cum_lengths.push(cum_lengths.last().unwrap() + seg);
        }
        let total_len = *cum_lengths.last().unwrap_or(&0.0);
        if total_len < 3.0 {
            return;
        }

        // 从容柔和的滑行时长（约 780 物理像素/秒，限制在 460ms ~ 920ms）
        let duration_ms = ((total_len / 780.0) * 1000.0).clamp(460.0, 920.0);
        let duration = Duration::from_millis(duration_ms as u64);

        // 同步在星河画布上点亮柔和星河尾迹（跟踪面板顶部中心）
        if let Some(trail_win) = app.get_webview_window("trail-overlay") {
            let _ = trail_win.set_ignore_cursor_events(true);
            let _ = trail_win.set_position(PhysicalPosition::new(mon_x, mon_y));
            let _ = trail_win.set_size(PhysicalSize::new(mon_w.max(1) as u32, mon_h.max(1) as u32));
            let _ = trail_win.show();

            let anchor_dx = if place_on_right { 0.0 } else { panel_w as f64 };
            let safe_scale = mon_scale.max(0.5);
            let logical_points: Vec<[f64; 2]> = smoothed
                .iter()
                .map(|&(px, py)| {
                    [
                        (px + anchor_dx - mon_x as f64) / safe_scale,
                        (py + 36.0 - mon_y as f64) / safe_scale,
                    ]
                })
                .collect();

            let _ = trail_win.emit(
                "galaxy-trail-start",
                GalaxyTrailPayload {
                    points: logical_points,
                    duration_ms,
                },
            );
        }

        let _ = panel.emit("panel-drag", "dragging");
        let start_time = Instant::now();

        loop {
            if state.anim_generation.load(Ordering::SeqCst) != my_gen {
                let _ = panel.emit("panel-drag", "settled");
                return;
            }

            let elapsed = start_time.elapsed();
            let t = (elapsed.as_secs_f64() / duration.as_secs_f64()).min(1.0);
            let eased = graceful_smootherstep(t);
            let ((nx, ny), _) =
                sample_polyline_with_tangent(&smoothed, &cum_lengths, eased * total_len);

            if let Ok(mut sync) = state.window_sync.lock() {
                sync.last_panel_pos = Some((nx, ny));
                sync.active_source = Some(("panel-anim", Instant::now()));
            }
            let _ = panel.set_position(PhysicalPosition::new(nx, ny));

            if t >= 1.0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(8));
        }

        let _ = panel.emit("panel-drag", "settled");

        std::thread::sleep(Duration::from_millis(900));
        if state.anim_generation.load(Ordering::SeqCst) == my_gen {
            if let Some(trail_win) = app.get_webview_window("trail-overlay") {
                let _ = trail_win.hide();
            }
        }
    });
}

#[tauri::command]
fn get_desktop_icons_hidden() -> bool {
    is_desktop_icons_hidden()
}

#[tauri::command]
fn toggle_desktop_icons(app: AppHandle) -> Result<bool, String> {
    let next = !is_desktop_icons_hidden();
    let result = set_desktop_icons_hidden(next)?;
    let _ = app.emit("desktop-icons-visibility", result);
    Ok(result)
}

#[tauri::command]
fn show_orb_context_menu(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    let orb = if is_orb_label(window.label()) {
        window
    } else {
        app.get_webview_window("floating-icon")
            .ok_or_else(|| "找不到悬浮小狗窗口".to_string())?
    };
    let hidden = is_desktop_icons_hidden();
    let toggle_label = if hidden {
        "显示桌面全部图标"
    } else {
        "隐藏桌面全部图标（投屏模式）"
    };

    let is_shelf_mode = app
        .try_state::<AppState>()
        .and_then(|st| st.config.lock().ok().map(|c| c.orb_drop_mode == "shelf"))
        .unwrap_or(false);
    let drop_mode_label = if is_shelf_mode {
        "拖入小狗：当前「暂存中转篮」（点此切回自动归类）"
    } else {
        "拖入小狗：当前「自动归类」（点此切为暂存中转篮）"
    };

    let item_open = MenuItem::with_id(&app, "orb_toggle_panel", "打开 / 收起整理面板 (⌘⇧D)", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let item_drop_mode = MenuItem::with_id(&app, "orb_toggle_drop_mode", drop_mode_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let item_organize = MenuItem::with_id(&app, "orb_organize", "一键整理桌面", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let item_icons = MenuItem::with_id(&app, "orb_toggle_icons", toggle_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let item_quit = MenuItem::with_id(&app, "orb_quit", "退出 旺财守护", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        &app,
        &[&item_open, &item_drop_mode, &item_organize, &item_icons, &sep, &item_quit],
    )
    .map_err(|e| e.to_string())?;
    orb.popup_menu(&menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// 启动 macOS 原生 FSEvents 实时监听桌面与下载双目录（毫秒级同步 + 可选静默自动整理）
fn start_desktop_fs_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let desktop_dir = get_desktop_dir().ok();
        let downloads_dir = get_downloads_dir().ok();
        if desktop_dir.is_none() && downloads_dir.is_none() {
            return;
        }

        let (tx, rx) = std::sync::mpsc::channel();
        let Ok(mut watcher) = notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        }) else {
            return;
        };

        if let Some(ref d) = desktop_dir {
            let _ = watcher.watch(d, RecursiveMode::NonRecursive);
        }
        if let Some(ref dl) = downloads_dir {
            let _ = watcher.watch(dl, RecursiveMode::NonRecursive);
        }
        if let Some(st) = app.try_state::<AppState>() {
            if let Ok(cfg) = st.config.lock() {
                for folder in &cfg.custom_folders {
                    let p = PathBuf::from(&folder.path);
                    if p.is_dir() {
                        let _ = watcher.watch(&p, RecursiveMode::NonRecursive);
                    }
                }
            }
        }

        let mut last_emit = Instant::now() - Duration::from_secs(5);
        for res in rx {
            if res.is_err() {
                continue;
            }
            let now = Instant::now();
            if now.duration_since(last_emit) < Duration::from_millis(350) {
                continue;
            }
            last_emit = now;
            let _ = app.emit("desktop-updated", ());

            // 若开启了自动整理模式，在延迟倒计时结束后静默归档
            if let Some(state) = app.try_state::<AppState>() {
                let (enabled, delay_secs) = state
                    .config
                    .lock()
                    .map(|c| (c.auto_organize_enabled, c.auto_organize_delay_secs))
                    .unwrap_or((false, 30));

                if enabled {
                    let my_gen = state.auto_organize_gen.fetch_add(1, Ordering::SeqCst) + 1;
                    let app_for_auto = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(delay_secs.max(5)));
                        if let Some(st) = app_for_auto.try_state::<AppState>() {
                            if st.auto_organize_gen.load(Ordering::SeqCst) != my_gen {
                                return;
                            }
                            let still_enabled = st
                                .config
                                .lock()
                                .map(|c| c.auto_organize_enabled)
                                .unwrap_or(false);
                            if still_enabled {
                                let _ = run_organize_internal(&app_for_auto, &st, "auto", "desktop");
                            }
                        }
                    });
                }
            }
        }
    });
}

/// 全局唯一面板开关：同屏已展开则关闭；若在另一块屏幕点击小狗，则直接将唯一面板切到当前屏幕展开
fn toggle_panel_for_orb(app: &AppHandle, clicked_orb_label: Option<&str>) -> Result<bool, String> {
    sync_orb_windows_for_monitors(app);

    let panel = app
        .get_webview_window("panel")
        .ok_or_else(|| "找不到管理面板窗口".to_string())?;

    let target_orb_label = clicked_orb_label
        .map(|s| s.to_string())
        .unwrap_or_else(|| get_active_orb_label(app));

    let orb_opt = app
        .get_webview_window(&target_orb_label)
        .or_else(|| app.get_webview_window("floating-icon"));

    if panel.is_visible().unwrap_or(false) {
        let on_active_space = is_window_on_active_space(&panel);
        let same_monitor = match &orb_opt {
            Some(orb) => monitor_signature(&panel) == monitor_signature(orb),
            None => true,
        };
        // 仅当面板正显示在当前活跃桌面空间且在同一物理屏幕时，再次点击才关闭；否则将这唯一面板迁移至当前空间/屏幕
        if on_active_space && (clicked_orb_label.is_none() || same_monitor) {
            panel.hide().map_err(|e| format!("隐藏面板失败: {}", e))?;
            return Ok(false);
        }
        // 跨桌面空间或跨物理屏幕唤起 -> 先短暂隐藏再在当前活跃空间重新展示，确保 MoveToActiveSpace 生效且全局只有一个面板
        if !on_active_space {
            let _ = panel.hide();
        }
        if let Some(state) = app.try_state::<AppState>() {
            let saved = state
                .window_sync
                .lock()
                .ok()
                .and_then(|mut s| s.saved_panel_bounds.take());
            if let Some((_, _, w, h)) = saved {
                let _ = panel.set_size(PhysicalSize::new(w, h));
            }
        }
    }

    if let Some(orb) = orb_opt {
        if let (Ok(orb_pos), Ok(orb_size), Ok(panel_size)) =
            (orb.outer_position(), orb.outer_size(), panel.outer_size())
        {
            let gap = 14i32;
            let (wa_x, wa_y, wa_w, wa_h, scale) = monitor_work_area(&orb);
            let margin = (12.0 * scale).round() as i32;

            let panel_w = panel_size.width as i32;
            let panel_h = panel_size.height as i32;
            let orb_w = orb_size.width as i32;

            // 优先在悬浮图标左侧弹出，若左侧空间不够则放到右侧（严格限制在排除菜单栏与 Dock 的可用工作区内）
            let mut target_x = orb_pos.x - panel_w - gap;
            if target_x < wa_x + margin {
                target_x = orb_pos.x + orb_w + gap;
            }
            target_x = target_x.clamp(wa_x + margin, (wa_x + wa_w - panel_w - margin).max(wa_x + margin));

            let max_y = (wa_y + wa_h - panel_h - margin).max(wa_y + margin);
            let target_y = orb_pos.y.clamp(wa_y + margin, max_y);

            if let Some(state) = app.try_state::<AppState>() {
                state.anim_generation.fetch_add(1, Ordering::SeqCst);
                if let Ok(mut sync) = state.window_sync.lock() {
                    sync.active_orb_label = Some(orb.label().to_string());
                    sync.last_orb_pos = Some((orb_pos.x, orb_pos.y));
                    sync.last_panel_pos = Some((target_x, target_y));
                    sync.panel_trail.clear();
                    sync.orb_trail.clear();
                    sync.active_source = Some(("toggle", Instant::now()));
                }
            }

            let _ = panel.set_position(PhysicalPosition::new(target_x, target_y));
        }
    }

    panel.show().map_err(|e| format!("显示面板失败: {}", e))?;
    let _ = panel.set_focus();
    Ok(true)
}

#[tauri::command]
fn toggle_panel(app: AppHandle, window: tauri::WebviewWindow) -> Result<bool, String> {
    let orb_label = if is_orb_label(window.label()) {
        Some(window.label())
    } else {
        None
    };
    toggle_panel_for_orb(&app, orb_label)
}

#[tauri::command]
fn hide_panel(app: AppHandle) -> Result<(), String> {
    if let Some(panel) = app.get_webview_window("panel") {
        panel.hide().map_err(|e| format!("隐藏面板失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn toggle_panel_fullscreen(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let panel = app
        .get_webview_window("panel")
        .ok_or_else(|| "找不到管理面板窗口".to_string())?;

    let saved = state
        .window_sync
        .lock()
        .ok()
        .and_then(|mut s| s.saved_panel_bounds.take());

    if let Some((x, y, w, h)) = saved {
        if let Ok(mut sync) = state.window_sync.lock() {
            sync.active_source = Some(("toggle", Instant::now()));
            sync.last_panel_pos = Some((x, y));
        }
        let _ = panel.set_size(PhysicalSize::new(w, h));
        let _ = panel.set_position(PhysicalPosition::new(x, y));
        return Ok(false);
    }

    let (Ok(cur_pos), Ok(cur_size)) = (panel.outer_position(), panel.outer_size()) else {
        return Err("无法读取当前窗口尺寸".to_string());
    };

    let (wa_x, wa_y, wa_w, wa_h, scale) = monitor_work_area(&panel);
    let pad = (10.0 * scale).round() as i32;

    let target_x = wa_x + pad;
    let target_y = wa_y + pad;
    let target_w = (wa_w - pad * 2).max(600) as u32;
    let target_h = (wa_h - pad * 2).max(500) as u32;

    if let Ok(mut sync) = state.window_sync.lock() {
        sync.saved_panel_bounds = Some((cur_pos.x, cur_pos.y, cur_size.width, cur_size.height));
        sync.active_source = Some(("toggle", Instant::now()));
        sync.last_panel_pos = Some((target_x, target_y));
    }

    let _ = panel.set_position(PhysicalPosition::new(target_x, target_y));
    let _ = panel.set_size(PhysicalSize::new(target_w, target_h));
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = toggle_panel_for_orb(app, None);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("deskguard"));
            let app_state = AppState::load(data_dir);

            // 启动时按配置应用 Dock 隐藏策略
            #[cfg(target_os = "macos")]
            {
                let hide_dock = app_state
                    .config
                    .lock()
                    .map(|c| c.hide_dock_icon)
                    .unwrap_or(false);
                if hide_dock {
                    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                }
            }

            // 注册全局快捷键 Cmd+Shift+D 随时呼出/收起面板
            let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyD);
            let _ = app.global_shortcut().register(shortcut);

            // 构建 macOS 顶部菜单栏常驻图标（Tray）
            let tray_open = MenuItem::with_id(app, "orb_toggle_panel", "打开 / 收起整理面板 (⌘⇧D)", true, None::<&str>)?;
            let tray_org = MenuItem::with_id(app, "orb_organize", "一键整理桌面", true, None::<&str>)?;
            let tray_icons = MenuItem::with_id(app, "orb_toggle_icons", "隐藏 / 显示桌面图标", true, None::<&str>)?;
            let tray_sep = PredefinedMenuItem::separator(app)?;
            let tray_quit = MenuItem::with_id(app, "orb_quit", "退出 旺财守护", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&tray_open, &tray_org, &tray_icons, &tray_sep, &tray_quit])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("旺财守护 (⌘⇧D)")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let _ = toggle_panel_for_orb(tray.app_handle(), None);
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            // 统一处理顶部菜单栏 & 3D 小狗右键原生菜单点击事件
            app.on_menu_event(|app_handle, event| {
                match event.id().as_ref() {
                    "orb_toggle_panel" => {
                        let _ = toggle_panel_for_orb(app_handle, None);
                    }
                    "orb_toggle_drop_mode" => {
                        if let Some(st) = app_handle.try_state::<AppState>() {
                            let next_mode = if let Ok(mut cfg) = st.config.lock() {
                                cfg.orb_drop_mode = if cfg.orb_drop_mode == "shelf" {
                                    "organize".to_string()
                                } else {
                                    "shelf".to_string()
                                };
                                let _ = st.save_config(&cfg);
                                Some(cfg.orb_drop_mode.clone())
                            } else {
                                None
                            };
                            if let Some(mode) = next_mode {
                                let _ = app_handle.emit("orb-drop-mode-changed", &mode);
                                let _ = app_handle.emit("desktop-updated", ());
                            }
                        }
                    }
                    "orb_organize" => {
                        if let Some(st) = app_handle.try_state::<AppState>() {
                            let _ = run_organize_internal(app_handle, &st, "one_click", "desktop");
                        }
                    }
                    "orb_toggle_icons" => {
                        let _ = toggle_desktop_icons(app_handle.clone());
                    }
                    "orb_quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                }
            });

            // 恢复悬浮图标上次位置，或放到屏幕右上角偏下位置；并开启跨桌面/全屏空间常驻可见
            if let Some(orb) = app.get_webview_window("floating-icon") {
                let _ = orb.set_visible_on_all_workspaces(true);
                #[cfg(target_os = "macos")]
                enable_all_spaces_and_fullscreen_overlay(&orb);
                let saved_pos = app_state
                    .config
                    .lock()
                    .ok()
                    .and_then(|c| c.orb_position.clone());

                if let Some(pos) = saved_pos {
                    let _ = orb.set_position(PhysicalPosition::new(pos.x, pos.y));
                } else if let Ok(Some(monitor)) = orb.current_monitor() {
                    let x = monitor.position().x + monitor.size().width as i32 - 120;
                    let y = monitor.position().y + 120;
                    let _ = orb.set_position(PhysicalPosition::new(x, y));
                }
            }

            // 为展开面板启用 macOS 原生深邃磨砂玻璃材质，并设为单空间独占（仅在唤起的当前桌面展示，切屏不重复出现）
            if let Some(panel) = app.get_webview_window("panel") {
                let _ = panel.set_visible_on_all_workspaces(false);
                #[cfg(target_os = "macos")]
                {
                    enable_move_to_active_space(&panel);
                    let _ = apply_vibrancy(
                        &panel,
                        NSVisualEffectMaterial::HudWindow,
                        Some(NSVisualEffectState::Active),
                        Some(20.0),
                    );
                }
            }

            // 星河轨道覆盖层默认完全鼠标穿透，绝不阻挡桌面点击与拖动
            if let Some(trail) = app.get_webview_window("trail-overlay") {
                let _ = trail.set_visible_on_all_workspaces(true);
                #[cfg(target_os = "macos")]
                enable_all_spaces_and_fullscreen_overlay(&trail);
                let _ = trail.set_ignore_cursor_events(true);
            }

            app.manage(app_state);

            // 为所有外接物理显示器各同步创建一只常驻悬浮小狗
            sync_orb_windows_for_monitors(app.handle());

            // 启动 macOS 原生 FSEvents 实时监听桌面目录
            start_desktop_fs_watcher(app.handle().clone());

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            let app_handle = window.app_handle();
            let Some(state) = app_handle.try_state::<AppState>() else {
                return;
            };

            match (label, event) {
                (lbl, WindowEvent::Moved(pos)) if is_orb_label(lbl) => {
                    if lbl == "floating-icon" {
                        if let Ok(mut cfg) = state.config.lock() {
                            cfg.orb_position = Some(WindowPosition { x: pos.x, y: pos.y });
                        }
                    }

                    let panel_visible = app_handle
                        .get_webview_window("panel")
                        .and_then(|p| p.is_visible().ok())
                        .unwrap_or(false);

                    let (should_schedule, pushed_new_point, is_drag_start) =
                        if let Ok(mut sync) = state.window_sync.lock() {
                            let now = Instant::now();
                            let suppressed = matches!(
                                sync.active_source,
                                Some((src, t)) if src != "floating-icon" && now.duration_since(t) < Duration::from_millis(160)
                            );
                            sync.last_orb_pos = Some((pos.x, pos.y));

                            if suppressed || !panel_visible {
                                (false, false, false)
                            } else {
                                sync.active_orb_label = Some(lbl.to_string());
                                let drag_start = sync.orb_trail.is_empty();
                                sync.panel_trail.clear();
                                sync.active_source = Some(("floating-icon", now));

                                let should_push = match sync.orb_trail.last() {
                                    Some(&(lx, ly)) => {
                                        let dist =
                                            ((pos.x - lx) as f64).hypot((pos.y - ly) as f64);
                                        dist >= 14.0
                                    }
                                    None => true,
                                };
                                if should_push {
                                    sync.orb_trail.push((pos.x, pos.y));
                                    if sync.orb_trail.len() > 48 {
                                        let excess = sync.orb_trail.len() - 48;
                                        sync.orb_trail.drain(0..excess);
                                    }
                                }
                                (true, should_push, drag_start)
                            }
                        } else {
                            (false, false, false)
                        };

                    if should_schedule {
                        // 拖动小狗时实时绘制轻盈星尘引路丝线，列表暂不跟随
                        if pushed_new_point {
                            if let (Some(trail_win), Ok(orb_size)) = (
                                app_handle.get_webview_window("trail-overlay"),
                                window.outer_size(),
                            ) {
                                let (mon_x, mon_y, mon_w, mon_h, mon_scale) = window
                                    .current_monitor()
                                    .ok()
                                    .flatten()
                                    .map(|m| {
                                        (
                                            m.position().x,
                                            m.position().y,
                                            m.size().width as i32,
                                            m.size().height as i32,
                                            m.scale_factor(),
                                        )
                                    })
                                    .unwrap_or((0, 0, 1440, 900, 1.0));

                                if is_drag_start {
                                    let _ = trail_win.set_ignore_cursor_events(true);
                                    let _ = trail_win
                                        .set_position(PhysicalPosition::new(mon_x, mon_y));
                                    let _ = trail_win.set_size(PhysicalSize::new(
                                        mon_w.max(1) as u32,
                                        mon_h.max(1) as u32,
                                    ));
                                    let _ = trail_win.show();
                                }

                                let safe_scale = mon_scale.max(0.5);
                                let cx = (pos.x as f64 + orb_size.width as f64 * 0.5
                                    - mon_x as f64)
                                    / safe_scale;
                                let cy = (pos.y as f64 + orb_size.height as f64 * 0.5
                                    - mon_y as f64)
                                    / safe_scale;
                                let _ = trail_win.emit(
                                    "panel-drag-point",
                                    PanelDragPointPayload {
                                        x: cx,
                                        y: cy,
                                        reset: is_drag_start,
                                    },
                                );
                            }
                        }

                        schedule_panel_follow_trail(app_handle.clone(), lbl.to_string());
                    }
                }
                ("panel", WindowEvent::Moved(pos)) => {
                    let (should_schedule, pushed_new_point, is_drag_start) =
                        if let Ok(mut sync) = state.window_sync.lock() {
                            let now = Instant::now();
                            let suppressed = matches!(
                                sync.active_source,
                                Some((src, t)) if (src == "floating-icon" || src == "toggle" || src == "panel-anim") && now.duration_since(t) < Duration::from_millis(160)
                            );
                            sync.last_panel_pos = Some((pos.x, pos.y));

                            if suppressed {
                                (false, false, false)
                            } else {
                                let drag_start = sync.panel_trail.is_empty();
                                sync.orb_trail.clear();
                                sync.active_source = Some(("panel", now));
                                sync.last_panel_move_at = Some(now);

                                let should_push = match sync.panel_trail.last() {
                                    Some(&(lx, ly)) => {
                                        let dist =
                                            ((pos.x - lx) as f64).hypot((pos.y - ly) as f64);
                                        dist >= 14.0
                                    }
                                    None => true,
                                };
                                if should_push {
                                    sync.panel_trail.push((pos.x, pos.y));
                                    if sync.panel_trail.len() > 48 {
                                        let excess = sync.panel_trail.len() - 48;
                                        sync.panel_trail.drain(0..excess);
                                    }
                                }
                                (true, should_push, drag_start)
                            }
                        } else {
                            (false, false, false)
                        };

                    if should_schedule {
                        if is_drag_start {
                            let _ = window.emit("panel-drag", "dragging");
                        }

                        // 实时向星河画布推送列表右上角锚点，绘制拖动星尘引路丝线
                        if pushed_new_point {
                            if let (Some(trail_win), Ok(panel_size)) = (
                                app_handle.get_webview_window("trail-overlay"),
                                window.outer_size(),
                            ) {
                                let (mon_x, mon_y, mon_w, mon_h, mon_scale) = window
                                    .current_monitor()
                                    .ok()
                                    .flatten()
                                    .map(|m| {
                                        (
                                            m.position().x,
                                            m.position().y,
                                            m.size().width as i32,
                                            m.size().height as i32,
                                            m.scale_factor(),
                                        )
                                    })
                                    .unwrap_or((0, 0, 1440, 900, 1.0));

                                if is_drag_start {
                                    let _ = trail_win.set_ignore_cursor_events(true);
                                    let _ = trail_win
                                        .set_position(PhysicalPosition::new(mon_x, mon_y));
                                    let _ = trail_win.set_size(PhysicalSize::new(
                                        mon_w.max(1) as u32,
                                        mon_h.max(1) as u32,
                                    ));
                                    let _ = trail_win.show();
                                }

                                let safe_scale = mon_scale.max(0.5);
                                let anchor_x = (pos.x as f64 + panel_size.width as f64 + 14.0
                                    - mon_x as f64)
                                    / safe_scale;
                                let anchor_y =
                                    (pos.y as f64 + 42.0 - mon_y as f64) / safe_scale;
                                let _ = trail_win.emit(
                                    "panel-drag-point",
                                    PanelDragPointPayload {
                                        x: anchor_x,
                                        y: anchor_y,
                                        reset: is_drag_start,
                                    },
                                );
                            }
                        }

                        schedule_orb_follow_trail(app_handle.clone());
                    }
                }
                (lbl, WindowEvent::Focused(false)) if is_orb_label(lbl) || lbl == "panel" => {
                    if let Ok(cfg) = state.config.lock() {
                        let _ = state.save_config(&cfg);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            scan_desktop,
            scan_disk_cleanup,
            preview_organize,
            execute_organize,
            organize_dropped_files,
            get_shelf_items,
            add_shelf_items,
            remove_shelf_item,
            clear_shelf,
            copy_shelf_to_clipboard,
            organize_shelf_items,
            pick_custom_folder,
            remove_custom_folder,
            toggle_orb_drop_mode,
            undo_last_organize,
            get_history,
            update_config,
            toggle_protect_item,
            open_item,
            reveal_in_finder,
            trash_item,
            trash_items,
            get_image_thumbnail,
            get_desktop_icons_hidden,
            toggle_desktop_icons,
            show_orb_context_menu,
            toggle_panel,
            toggle_panel_fullscreen,
            hide_panel,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DeskGuard")
        .run(|app_handle, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    if let Ok(cfg) = state.config.lock() {
                        let _ = state.save_config(&cfg);
                    }
                }
            }
        });
}
