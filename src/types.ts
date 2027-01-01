export interface WindowPosition {
  x: number;
  y: number;
}

export interface KeywordRule {
  keyword: string;
  folderName: string;
}

export interface CustomFolder {
  id: string;
  name: string;
  path: string;
}

export interface OrganizeStats {
  totalOrganizedFiles: number;
  totalCleanedFiles: number;
  totalFreedBytes: number;
  totalOrganizeRuns: number;
}

export interface ShelfItem {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  category: string;
  categoryLabel: string;
}

export type OrbDropMode = 'organize' | 'shelf';
export type ThemePreset = 'galaxy' | 'glacier' | 'amber' | 'minimal';

export interface AppConfig {
  archiveDirName: string;
  includeFolders: boolean;
  enabledCategories: string[];
  protectedNames: string[];
  protectedPatterns: string[];
  setupCompleted: boolean;
  autoOrganizeEnabled: boolean;
  autoOrganizeDelaySecs: number;
  organizeByMonth: boolean;
  customKeywordRules: KeywordRule[];
  hideDockIcon: boolean;
  launchAtLogin: boolean;
  orbPosition: WindowPosition | null;
  customFolders: CustomFolder[];
  orbDropMode: OrbDropMode;
  themePreset: ThemePreset;
  stats: OrganizeStats;
}

export interface DesktopItem {
  name: string;
  path: string;
  extension: string;
  isDir: boolean;
  size: number;
  modifiedAt: number;
  category: string;
  categoryLabel: string;
  isProtected: boolean;
}

export type FileZone = 'desktop' | 'downloads' | `custom:${string}`;

export interface DesktopOverview {
  scope: FileZone;
  desktopPath: string;
  items: DesktopItem[];
  totalSize: number;
  desktopCount: number;
  downloadsCount: number;
  customCounts: Record<string, number>;
  undoCount: number;
  config: AppConfig;
}

export interface DuplicateGroup {
  fingerprint: string;
  size: number;
  reclaimableBytes: number;
  items: DesktopItem[];
}

export interface DiskInsights {
  scope: string;
  duplicateGroups: DuplicateGroup[];
  totalDuplicateFiles: number;
  totalReclaimableBytes: number;
  largestFiles: DesktopItem[];
}

export interface PlannedMove {
  from: string;
  to: string;
  fileName: string;
  category: string;
  categoryLabel: string;
}

export interface OrganizePreview {
  targetRoot: string;
  moves: PlannedMove[];
  skippedCount: number;
}

export interface FileMoveRecord {
  from: string;
  to: string;
  fileName: string;
  category: string;
  categoryLabel: string;
}

export interface OrganizeResult {
  batchId: string;
  movedCount: number;
  skippedCount: number;
  failed: string[];
  moves: FileMoveRecord[];
}

export interface UndoResult {
  restoredCount: number;
  failed: string[];
}

export interface OrganizeBatch {
  id: string;
  timestamp: string;
  source: string;
  moves: FileMoveRecord[];
}

export const CATEGORY_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'screenshots', label: '截图' },
  { key: 'images', label: '图片' },
  { key: 'documents', label: '文档' },
  { key: 'archives', label: '压缩包' },
  { key: 'installers', label: '安装包' },
  { key: 'media', label: '音视频' },
  { key: 'code', label: '代码与配置' },
  { key: 'others', label: '其他' },
];
