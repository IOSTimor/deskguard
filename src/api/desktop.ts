import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppConfig,
  DesktopItem,
  DesktopOverview,
  FileZone,
  OrganizePreview,
  OrganizeResult,
  UndoResult,
} from '../types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// 浏览器预览模式下的本地 Mock 状态（便于未安装 Rust 时提前体验交互）
const nowSec = Math.floor(Date.now() / 1000);
let mockConfig: AppConfig = {
  archiveDirName: '整理归档',
  includeFolders: false,
  enabledCategories: [
    'screenshots',
    'images',
    'documents',
    'archives',
    'installers',
    'media',
    'code',
    'others',
  ],
  protectedNames: [],
  protectedPatterns: [],
  setupCompleted: false,
  autoOrganizeEnabled: false,
  autoOrganizeDelaySecs: 30,
  organizeByMonth: false,
  customKeywordRules: [],
  hideDockIcon: false,
  launchAtLogin: false,
  orbPosition: null,
};

function isMockProtected(name: string, config: AppConfig): boolean {
  if (config.protectedNames.some((p) => p.toLowerCase() === name.toLowerCase())) {
    return true;
  }
  const lower = name.toLowerCase();
  for (const raw of config.protectedPatterns) {
    const pattern = raw.trim().toLowerCase();
    if (!pattern) continue;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(1);
      if (suffix.length > 1 && lower.endsWith(suffix)) return true;
    } else if (pattern.startsWith('.')) {
      if (lower.endsWith(pattern)) return true;
    } else if (lower.includes(pattern)) {
      return true;
    }
  }
  return false;
}

let mockItems: DesktopItem[] = [
  {
    name: '截屏2026-12-30 14.22.10.png',
    path: '/Users/cx/Desktop/截屏2026-12-30 14.22.10.png',
    extension: 'png',
    isDir: false,
    size: 1420300,
    modifiedAt: nowSec - 600,
    category: 'screenshots',
    categoryLabel: '截图',
    isProtected: false,
  },
  {
    name: '2026年度产品规划.pdf',
    path: '/Users/cx/Desktop/2026年度产品规划.pdf',
    extension: 'pdf',
    isDir: false,
    size: 4821000,
    modifiedAt: nowSec - 3600,
    category: 'documents',
    categoryLabel: '文档',
    isProtected: false,
  },
  {
    name: '素材打包.zip',
    path: '/Users/cx/Desktop/素材打包.zip',
    extension: 'zip',
    isDir: false,
    size: 38291000,
    modifiedAt: nowSec - 14400,
    category: 'archives',
    categoryLabel: '压缩包',
    isProtected: false,
  },
  {
    name: 'VisualStudioCode.dmg',
    path: '/Users/cx/Desktop/VisualStudioCode.dmg',
    extension: 'dmg',
    isDir: false,
    size: 124000000,
    modifiedAt: nowSec - 86400,
    category: 'installers',
    categoryLabel: '安装包',
    isProtected: false,
  },
  {
    name: '临时项目文件夹',
    path: '/Users/cx/Desktop/临时项目文件夹',
    extension: '',
    isDir: true,
    size: 0,
    modifiedAt: nowSec - 172800,
    category: 'folders',
    categoryLabel: '文件夹',
    isProtected: false,
  },
];

let mockUndoStack: DesktopItem[][] = [];
const mockListeners = new Set<() => void>();

function notifyMockListeners() {
  mockListeners.forEach((fn) => fn());
}

export async function scanDesktop(scope: FileZone = 'desktop'): Promise<DesktopOverview> {
  if (isTauriRuntime()) {
    return invoke<DesktopOverview>('scan_desktop', { scope });
  }
  const itemsWithFlag = mockItems.map((item) => ({
    ...item,
    isProtected: isMockProtected(item.name, mockConfig),
  }));
  return {
    scope,
    desktopPath: scope === 'downloads' ? '/Users/cx/Downloads' : '/Users/cx/Desktop',
    items: itemsWithFlag,
    totalSize: itemsWithFlag.reduce((sum, item) => sum + item.size, 0),
    desktopCount: itemsWithFlag.length,
    downloadsCount: itemsWithFlag.length,
    undoCount: mockUndoStack.length,
    config: { ...mockConfig },
  };
}

export async function previewOrganize(scope: FileZone = 'desktop'): Promise<OrganizePreview> {
  if (isTauriRuntime()) {
    return invoke<OrganizePreview>('preview_organize', { scope });
  }
  const baseDir = scope === 'downloads' ? '/Users/cx/Downloads' : '/Users/cx/Desktop';
  const targetRoot = `${baseDir}/${mockConfig.archiveDirName}`;
  const moves = [];
  let skippedCount = 0;

  for (const item of mockItems) {
    if (isMockProtected(item.name, mockConfig)) {
      skippedCount++;
      continue;
    }
    if (item.category === 'folders' && !mockConfig.includeFolders) {
      skippedCount++;
      continue;
    }
    if (!mockConfig.enabledCategories.includes(item.category) && item.category !== 'folders') {
      skippedCount++;
      continue;
    }
    moves.push({
      from: item.path,
      to: `${targetRoot}/${item.categoryLabel}/${item.name}`,
      fileName: item.name,
      category: item.category,
      categoryLabel: item.categoryLabel,
    });
  }

  return { targetRoot, moves, skippedCount };
}

export async function executeOrganize(scope: FileZone = 'desktop'): Promise<OrganizeResult> {
  if (isTauriRuntime()) {
    return invoke<OrganizeResult>('execute_organize', { scope });
  }
  const preview = await previewOrganize(scope);
  const movedPaths = new Set(preview.moves.map((m) => m.from));
  if (preview.moves.length > 0) {
    mockUndoStack.push([...mockItems]);
    mockItems = mockItems.filter((item) => !movedPaths.has(item.path));
    notifyMockListeners();
  }
  return {
    batchId: `mock_${Date.now()}`,
    movedCount: preview.moves.length,
    skippedCount: preview.skippedCount,
    failed: [],
    moves: preview.moves,
  };
}

export async function organizeDroppedFiles(paths: string[]): Promise<OrganizeResult> {
  if (isTauriRuntime()) {
    return invoke<OrganizeResult>('organize_dropped_files', { paths });
  }
  return {
    batchId: `mock_drop_${Date.now()}`,
    movedCount: paths.length,
    skippedCount: 0,
    failed: [],
    moves: [],
  };
}

export async function undoLastOrganize(): Promise<UndoResult> {
  if (isTauriRuntime()) {
    return invoke<UndoResult>('undo_last_organize');
  }
  const prev = mockUndoStack.pop();
  if (!prev) {
    throw new Error('没有可撤销的整理记录');
  }
  const restoredCount = prev.length - mockItems.length;
  mockItems = prev;
  notifyMockListeners();
  return { restoredCount: Math.max(restoredCount, 0), failed: [] };
}

export async function updateConfig(config: AppConfig): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('update_config', { config });
  }
  mockConfig = { ...config };
  notifyMockListeners();
  return { ...mockConfig };
}

export async function toggleProtectItem(name: string): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('toggle_protect_item', { name });
  }
  const idx = mockConfig.protectedNames.findIndex(
    (p) => p.toLowerCase() === name.toLowerCase()
  );
  if (idx >= 0) {
    mockConfig.protectedNames = mockConfig.protectedNames.filter((_, i) => i !== idx);
  } else {
    mockConfig.protectedNames = [...mockConfig.protectedNames, name];
  }
  notifyMockListeners();
  return { ...mockConfig };
}

export async function openItem(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_item', { path });
  }
}

export async function revealInFinder(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('reveal_in_finder', { path });
  }
}

export async function trashItem(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('trash_item', { path });
    return;
  }
  const target = mockItems.find((item) => item.path === path);
  if (target && isMockProtected(target.name, mockConfig)) {
    throw new Error('该文件或文件夹已设为受保护，禁止删除或移动');
  }
  mockItems = mockItems.filter((item) => item.path !== path);
  notifyMockListeners();
}

export async function trashItems(paths: string[]): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>('trash_items', { paths });
  }
  const set = new Set(paths);
  const before = mockItems.length;
  mockItems = mockItems.filter(
    (item) => !set.has(item.path) || isMockProtected(item.name, mockConfig)
  );
  notifyMockListeners();
  return before - mockItems.length;
}

const thumbMemoryCache = new Map<string, string>();
const thumbInFlight = new Map<string, Promise<string | null>>();

// 限制同时调用 macOS sips / qlmanage 的并发数，避免大目录切换瞬间打满 CPU
const MAX_THUMB_CONCURRENCY = 3;
let activeThumbJobs = 0;
const thumbWaitQueue: Array<() => void> = [];

function acquireThumbSlot(): Promise<void> {
  if (activeThumbJobs < MAX_THUMB_CONCURRENCY) {
    activeThumbJobs++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    thumbWaitQueue.push(() => {
      activeThumbJobs++;
      resolve();
    });
  });
}

function releaseThumbSlot() {
  activeThumbJobs = Math.max(0, activeThumbJobs - 1);
  const next = thumbWaitQueue.shift();
  if (next) next();
}

export async function getImageThumbnail(path: string, maxSize = 180): Promise<string | null> {
  const cacheKey = `${path}::${maxSize}`;
  const cached = thumbMemoryCache.get(cacheKey);
  if (cached) return cached;
  if (!isTauriRuntime()) return null;

  const existing = thumbInFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    await acquireThumbSlot();
    try {
      const dataUrl = await invoke<string>('get_image_thumbnail', {
        path,
        maxSize,
      });
      thumbMemoryCache.set(cacheKey, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      releaseThumbSlot();
      thumbInFlight.delete(cacheKey);
    }
  })();

  thumbInFlight.set(cacheKey, job);
  return job;
}

export async function getDesktopIconsHidden(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('get_desktop_icons_hidden');
  }
  return false;
}

export async function toggleDesktopIcons(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('toggle_desktop_icons');
  }
  return false;
}

export async function showOrbContextMenu(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('show_orb_context_menu');
  }
}

export async function togglePanel(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('toggle_panel');
  }
  return true;
}

export async function togglePanelFullscreen(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('toggle_panel_fullscreen');
  }
  return false;
}

export async function hidePanel(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('hide_panel');
  }
}

export async function onDesktopUpdated(callback: () => void): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return listen('desktop-updated', () => {
      callback();
    });
  }
  mockListeners.add(callback);
  return () => {
    mockListeners.delete(callback);
  };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 10 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatRelativeTime(unixSec: number): string {
  if (!unixSec) return '';
  const diff = Math.floor(Date.now() / 1000) - unixSec;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  const date = new Date(unixSec * 1000);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
