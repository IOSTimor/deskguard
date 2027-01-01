use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeywordRule {
    pub keyword: String,
    pub folder_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomFolder {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizeStats {
    #[serde(default)]
    pub total_organized_files: u64,
    #[serde(default)]
    pub total_cleaned_files: u64,
    #[serde(default)]
    pub total_freed_bytes: u64,
    #[serde(default)]
    pub total_organize_runs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfItem {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub category: String,
    pub category_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default = "default_archive_dir_name")]
    pub archive_dir_name: String,
    #[serde(default)]
    pub include_folders: bool,
    #[serde(default = "default_enabled_categories")]
    pub enabled_categories: Vec<String>,
    #[serde(default)]
    pub protected_names: Vec<String>,
    #[serde(default)]
    pub protected_patterns: Vec<String>,
    #[serde(default)]
    pub setup_completed: bool,
    #[serde(default)]
    pub auto_organize_enabled: bool,
    #[serde(default = "default_auto_organize_delay_secs")]
    pub auto_organize_delay_secs: u64,
    #[serde(default)]
    pub organize_by_month: bool,
    #[serde(default)]
    pub custom_keyword_rules: Vec<KeywordRule>,
    #[serde(default)]
    pub hide_dock_icon: bool,
    #[serde(default)]
    pub launch_at_login: bool,
    #[serde(default)]
    pub orb_position: Option<WindowPosition>,
    #[serde(default)]
    pub custom_folders: Vec<CustomFolder>,
    #[serde(default = "default_orb_drop_mode")]
    pub orb_drop_mode: String,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default)]
    pub stats: OrganizeStats,
}

fn default_orb_drop_mode() -> String {
    "organize".to_string()
}

fn default_theme_preset() -> String {
    "galaxy".to_string()
}

fn default_auto_organize_delay_secs() -> u64 {
    30
}

fn default_archive_dir_name() -> String {
    "整理归档".to_string()
}

fn default_enabled_categories() -> Vec<String> {
    vec![
        "screenshots".to_string(),
        "images".to_string(),
        "documents".to_string(),
        "archives".to_string(),
        "installers".to_string(),
        "media".to_string(),
        "code".to_string(),
        "others".to_string(),
    ]
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            archive_dir_name: default_archive_dir_name(),
            include_folders: false,
            enabled_categories: default_enabled_categories(),
            protected_names: Vec::new(),
            protected_patterns: Vec::new(),
            setup_completed: false,
            auto_organize_enabled: false,
            auto_organize_delay_secs: default_auto_organize_delay_secs(),
            organize_by_month: false,
            custom_keyword_rules: Vec::new(),
            hide_dock_icon: false,
            launch_at_login: false,
            orb_position: None,
            custom_folders: Vec::new(),
            orb_drop_mode: default_orb_drop_mode(),
            theme_preset: default_theme_preset(),
            stats: OrganizeStats::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMoveRecord {
    pub from: String,
    pub to: String,
    pub file_name: String,
    pub category: String,
    pub category_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizeBatch {
    pub id: String,
    pub timestamp: String,
    pub source: String, // "one_click" | "drop"
    pub moves: Vec<FileMoveRecord>,
}

#[derive(Debug, Default)]
pub struct WindowSyncState {
    pub last_orb_pos: Option<(i32, i32)>,
    pub last_panel_pos: Option<(i32, i32)>,
    pub active_source: Option<(&'static str, Instant)>,
    pub panel_trail: Vec<(i32, i32)>,
    pub orb_trail: Vec<(i32, i32)>,
    pub last_panel_move_at: Option<Instant>,
    pub saved_panel_bounds: Option<(i32, i32, u32, u32)>,
    pub active_orb_label: Option<String>,
}

pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub history: Mutex<Vec<OrganizeBatch>>,
    pub shelf: Mutex<Vec<ShelfItem>>,
    pub window_sync: Mutex<WindowSyncState>,
    pub anim_generation: AtomicU64,
    pub auto_organize_gen: AtomicU64,
    pub data_dir: PathBuf,
}

impl AppState {
    pub fn load(data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        let config = Self::read_json::<AppConfig>(&data_dir.join("config.json"))
            .unwrap_or_default();
        let history = Self::read_json::<Vec<OrganizeBatch>>(&data_dir.join("history.json"))
            .unwrap_or_default();
        let shelf = Self::read_json::<Vec<ShelfItem>>(&data_dir.join("shelf.json"))
            .unwrap_or_default()
            .into_iter()
            .filter(|item| PathBuf::from(&item.path).exists())
            .collect();

        Self {
            config: Mutex::new(config),
            history: Mutex::new(history),
            shelf: Mutex::new(shelf),
            window_sync: Mutex::new(WindowSyncState::default()),
            anim_generation: AtomicU64::new(0),
            auto_organize_gen: AtomicU64::new(0),
            data_dir,
        }
    }

    fn read_json<T: for<'de> Deserialize<'de>>(path: &PathBuf) -> Option<T> {
        let raw = fs::read_to_string(path).ok()?;
        serde_json::from_str(&raw).ok()
    }

    pub fn save_config(&self, config: &AppConfig) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("config.json");
        let content = serde_json::to_string_pretty(config)
            .map_err(|e| format!("序列化配置失败: {}", e))?;
        fs::write(path, content).map_err(|e| format!("写入配置失败: {}", e))
    }

    pub fn save_history(&self, history: &[OrganizeBatch]) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("history.json");
        let content = serde_json::to_string_pretty(history)
            .map_err(|e| format!("序列化历史记录失败: {}", e))?;
        fs::write(path, content).map_err(|e| format!("写入历史记录失败: {}", e))
    }

    pub fn save_shelf(&self, items: &[ShelfItem]) -> Result<(), String> {
        let _ = fs::create_dir_all(&self.data_dir);
        let path = self.data_dir.join("shelf.json");
        let content = serde_json::to_string_pretty(items)
            .map_err(|e| format!("序列化中转篮失败: {}", e))?;
        fs::write(path, content).map_err(|e| format!("写入中转篮失败: {}", e))
    }
}
