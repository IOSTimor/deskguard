import React, {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Inbox,
  LayoutGrid,
  List as ListIcon,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Monitor,
  Palette,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import {
  addShelfItems,
  clearShelf,
  copyShelfToClipboard,
  executeOrganize,
  formatBytes,
  formatRelativeTime,
  getDesktopIconsHidden,
  getShelfItems,
  hidePanel,
  isTauriRuntime,
  onDesktopUpdated,
  openItem,
  organizeDroppedFiles,
  organizeShelfItems,
  pickCustomFolder,
  previewOrganize,
  removeCustomFolder,
  removeShelfItem,
  revealInFinder,
  scanDesktop,
  scanDiskCleanup,
  toggleDesktopIcons,
  toggleOrbDropMode,
  togglePanelFullscreen,
  toggleProtectItem,
  trashItem,
  trashItems,
  undoLastOrganize,
  updateConfig,
} from '../api/desktop';
import {
  CATEGORY_OPTIONS,
  type AppConfig,
  type DesktopItem,
  type DesktopOverview,
  type DiskInsights,
  type FileZone,
  type OrganizePreview,
  type ShelfItem,
  type ThemePreset,
} from '../types';
import { DiskCleanupModal } from './DiskCleanupModal';
import { FileTypeBadge, getCategoryBarColor } from './FileTypeBadge';
import { OrganizePreviewModal } from './OrganizePreviewModal';
import { ProtectionSetupView } from './ProtectionSetupView';
import { QuickLookModal } from './QuickLookModal';

interface DeskPanelProps {
  onClosePreview?: () => void;
}

type SortKey = 'modifiedAt' | 'size' | 'name';
type ViewTab = 'normal' | 'protected' | 'shelf';
type DisplayMode = 'list' | 'grid';

const THEME_OPTIONS: Array<{ key: ThemePreset; label: string; dot: string }> = [
  { key: 'galaxy', label: '星河极光', dot: 'linear-gradient(135deg,#A78BFA,#7DD3FC,#FEF08A)' },
  { key: 'glacier', label: '冰川银白', dot: 'linear-gradient(135deg,#E2E8F0,#7DD3FC,#FFFFFF)' },
  { key: 'amber', label: '日落琥珀', dot: 'linear-gradient(135deg,#FB923C,#FDE047,#FB7185)' },
  { key: 'minimal', label: '专注极简', dot: 'linear-gradient(135deg,#52525B,#A1A1AA)' },
];

// 专业文件管理排序：文件夹优先，其次常用工作文件，最后压缩/安装包，「其他」严格置底
const ALL_CATEGORIES: Array<{ key: string; label: string }> = [
  { key: 'folders', label: '文件夹' },
  { key: 'documents', label: '文档' },
  { key: 'screenshots', label: '截图' },
  { key: 'images', label: '图片' },
  { key: 'media', label: '音视频' },
  { key: 'code', label: '代码与配置' },
  { key: 'archives', label: '压缩包' },
  { key: 'installers', label: '安装包' },
  { key: 'others', label: '其他' },
];

function isModifiedToday(unixSec: number): boolean {
  if (!unixSec) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return unixSec * 1000 >= startOfToday;
}

/** 大面板外框常驻星星闪烁层（沿四角与四边分布，与星河循环流光边框呼应） */
const PanelFrameStars: React.FC = () => (
  <div className="panel-frame-stars" aria-hidden="true">
    {/* 左上角四芒星 */}
    <svg
      viewBox="0 0 14 14"
      className="panel-frame-star w-3 h-3 top-1.5 left-1.5 text-sky-200 drop-shadow-[0_0_6px_rgba(125,211,252,0.85)]"
      style={{ '--dur': '2.8s', '--delay': '0s' } as React.CSSProperties}
    >
      <path d="M7 0L8.4 5.6L14 7L8.4 8.4L7 14L5.6 8.4L0 7L5.6 5.6Z" fill="currentColor" />
    </svg>
    {/* 顶部偏左星尘 */}
    <span
      className="panel-frame-star w-1.5 h-1.5 rounded-full top-1 left-[30%] bg-white/95 shadow-[0_0_8px_rgba(240,249,255,0.95)]"
      style={{ '--dur': '3.4s', '--delay': '0.9s' } as React.CSSProperties}
    />
    {/* 顶部偏右暖金星芒 */}
    <svg
      viewBox="0 0 12 12"
      className="panel-frame-star w-2.5 h-2.5 top-1 right-[24%] text-amber-100 drop-shadow-[0_0_6px_rgba(254,240,138,0.85)]"
      style={{ '--dur': '3.1s', '--delay': '1.6s' } as React.CSSProperties}
    >
      <path d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8Z" fill="currentColor" />
    </svg>
    {/* 右上角星芒 */}
    <svg
      viewBox="0 0 14 14"
      className="panel-frame-star w-3 h-3 top-1.5 right-1.5 text-violet-200 drop-shadow-[0_0_6px_rgba(196,181,253,0.9)]"
      style={{ '--dur': '2.9s', '--delay': '0.4s' } as React.CSSProperties}
    >
      <path d="M7 0L8.4 5.6L14 7L8.4 8.4L7 14L5.6 8.4L0 7L5.6 5.6Z" fill="currentColor" />
    </svg>
    {/* 右侧中段星尘 */}
    <svg
      viewBox="0 0 12 12"
      className="panel-frame-star w-2.5 h-2.5 top-[42%] right-1 text-sky-100 drop-shadow-[0_0_6px_rgba(186,230,253,0.85)]"
      style={{ '--dur': '3.6s', '--delay': '2.1s' } as React.CSSProperties}
    >
      <path d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8Z" fill="currentColor" />
    </svg>
    {/* 右下角星芒 */}
    <svg
      viewBox="0 0 14 14"
      className="panel-frame-star w-3 h-3 bottom-1.5 right-1.5 text-sky-200 drop-shadow-[0_0_6px_rgba(125,211,252,0.85)]"
      style={{ '--dur': '3.0s', '--delay': '1.2s' } as React.CSSProperties}
    >
      <path d="M7 0L8.4 5.6L14 7L8.4 8.4L7 14L5.6 8.4L0 7L5.6 5.6Z" fill="currentColor" />
    </svg>
    {/* 底部偏左暖金星尘 */}
    <span
      className="panel-frame-star w-1.5 h-1.5 rounded-full bottom-1 left-[38%] bg-amber-100/95 shadow-[0_0_8px_rgba(254,240,138,0.9)]"
      style={{ '--dur': '3.5s', '--delay': '0.5s' } as React.CSSProperties}
    />
    {/* 左下角星芒 */}
    <svg
      viewBox="0 0 14 14"
      className="panel-frame-star w-3 h-3 bottom-1.5 left-1.5 text-violet-200 drop-shadow-[0_0_6px_rgba(196,181,253,0.85)]"
      style={{ '--dur': '3.2s', '--delay': '1.8s' } as React.CSSProperties}
    >
      <path d="M7 0L8.4 5.6L14 7L8.4 8.4L7 14L5.6 8.4L0 7L5.6 5.6Z" fill="currentColor" />
    </svg>
    {/* 左侧中段微光星尘 */}
    <svg
      viewBox="0 0 12 12"
      className="panel-frame-star w-2.5 h-2.5 top-[58%] left-1 text-white/95 drop-shadow-[0_0_6px_rgba(224,242,254,0.85)]"
      style={{ '--dur': '3.7s', '--delay': '2.4s' } as React.CSSProperties}
    >
      <path d="M6 0L7.2 4.8L12 6L7.2 7.2L6 12L4.8 7.2L0 6L4.8 4.8Z" fill="currentColor" />
    </svg>
  </div>
);

/** 卡片边角星尘粒子（hover 时呼吸式柔和微闪，与柔雾流光边框自然融合） */
const CornerStardust: React.FC = () => (
  <div className="corner-stardust" aria-hidden="true">
    <svg
      viewBox="0 0 12 12"
      className="corner-star-dot w-2 h-2 -top-0.5 -left-0.5 text-sky-200/90 drop-shadow-[0_0_5px_rgba(125,211,252,0.65)]"
      style={{ '--dx': '-1.5px', '--dy': '-1.5px', '--dur': '2.2s', '--delay': '0s' } as React.CSSProperties}
    >
      <path d="M6 0L7.3 4.7L12 6L7.3 7.3L6 12L4.7 7.3L0 6L4.7 4.7Z" fill="currentColor" />
    </svg>
    <svg
      viewBox="0 0 12 12"
      className="corner-star-dot w-2 h-2 -top-0.5 right-2 text-amber-100/85 drop-shadow-[0_0_5px_rgba(254,240,138,0.55)]"
      style={{ '--dx': '1.5px', '--dy': '-1.5px', '--dur': '2.6s', '--delay': '0.6s' } as React.CSSProperties}
    >
      <path d="M6 0L7.3 4.7L12 6L7.3 7.3L6 12L4.7 7.3L0 6L4.7 4.7Z" fill="currentColor" />
    </svg>
    <svg
      viewBox="0 0 12 12"
      className="corner-star-dot w-2 h-2 -bottom-0.5 -right-0.5 text-violet-200/90 drop-shadow-[0_0_5px_rgba(196,181,253,0.65)]"
      style={{ '--dx': '1.5px', '--dy': '1.5px', '--dur': '2.4s', '--delay': '1.1s' } as React.CSSProperties}
    >
      <path d="M6 0L7.3 4.7L12 6L7.3 7.3L6 12L4.7 7.3L0 6L4.7 4.7Z" fill="currentColor" />
    </svg>
    <span
      className="corner-star-dot w-1 h-1 rounded-full bottom-1 left-1.5 bg-white/85 shadow-[0_0_6px_rgba(186,230,253,0.75)]"
      style={{ '--dx': '-1.5px', '--dy': '1px', '--dur': '2.7s', '--delay': '1.5s' } as React.CSSProperties}
    />
  </div>
);

/** 列表单行组件（React.memo 隔离，避免悬停/无关状态触发整表重渲染） */
interface FileListRowProps {
  item: DesktopItem;
  idx: number;
  isSelected: boolean;
  isFocused: boolean;
  onSelectClick: (e: React.MouseEvent, idx: number, item: DesktopItem) => void;
  onOpen: (path: string) => void;
  onReveal: (path: string) => void;
  onQuickLook: (item: DesktopItem) => void;
  onToggleProtect: (item: DesktopItem) => void;
  onRequestTrash: (item: DesktopItem) => void;
  onHoverChange: (item: DesktopItem | null) => void;
}

const FileListRow = memo<FileListRowProps>(
  ({
    item,
    idx,
    isSelected,
    isFocused,
    onSelectClick,
    onOpen,
    onReveal,
    onQuickLook,
    onToggleProtect,
    onRequestTrash,
    onHoverChange,
  }) => (
    <div
      onClick={(e) => onSelectClick(e, idx, item)}
      onDoubleClick={() => onOpen(item.path)}
      onMouseEnter={() => onHoverChange(item)}
      onMouseLeave={() => onHoverChange(null)}
      style={{ height: 56 }}
      className={`group relative starlight-hover-card flex items-center gap-3 px-3 rounded-[13px] border transition-colors duration-150 cursor-pointer ${
        isSelected
          ? 'bg-sky-500/15 border-sky-400/55'
          : isFocused
            ? 'bg-white/[0.11] border-white/[0.20]'
            : 'border-transparent hover:bg-white/[0.09] hover:border-white/[0.10]'
      }`}
    >
      <CornerStardust />
      <div className="relative">
        <FileTypeBadge
          category={item.category}
          isProtected={item.isProtected}
          path={item.path}
          extension={item.extension}
        />
        {isSelected && (
          <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center shadow">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p
          className="text-[13px] font-medium text-[var(--text-primary)] truncate leading-snug"
          title={item.name}
        >
          {item.name}
        </p>
        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 tabular-nums">
          <span>{item.isDir ? '文件夹' : item.categoryLabel}</span>
          {!item.isDir && (
            <>
              <span>·</span>
              <span>{formatBytes(item.size)}</span>
            </>
          )}
          <span>·</span>
          <span>{formatRelativeTime(item.modifiedAt)}</span>
        </p>
      </div>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickLook(item);
          }}
          title="快速预览 (Space)"
          aria-label={`预览 ${item.name}`}
          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-white hover:bg-white/[0.14] opacity-0 group-hover:opacity-100 transition-opacity duration-150 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(item.path);
          }}
          title="打开"
          aria-label={`打开 ${item.name}`}
          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-white hover:bg-white/[0.14] opacity-0 group-hover:opacity-100 transition-opacity duration-150 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReveal(item.path);
          }}
          title="在 Finder 中显示"
          aria-label={`在 Finder 中显示 ${item.name}`}
          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-white hover:bg-white/[0.14] opacity-0 group-hover:opacity-100 transition-opacity duration-150 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleProtect(item);
          }}
          title={item.isProtected ? '解除保护' : '设为受保护'}
          aria-label={item.isProtected ? `解除保护 ${item.name}` : `保护 ${item.name}`}
          className={`p-1.5 rounded-[var(--radius-sm)] transition-colors duration-150 cursor-pointer ${
            item.isProtected
              ? 'text-[var(--accent-protect)] hover:bg-[var(--accent-protect-bg)]'
              : 'text-[var(--text-muted)] hover:text-[var(--accent-protect)] hover:bg-white/[0.14] opacity-0 group-hover:opacity-100'
          }`}
        >
          {item.isProtected ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
        </button>
        {!item.isProtected && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestTrash(item);
            }}
            title="移到废纸篓"
            aria-label={`删除 ${item.name}`}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-[var(--accent-danger-bg)] transition-colors duration-150 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
);

/** 3 列网格单卡组件（React.memo 隔离） */
const FileGridTile = memo<FileListRowProps>(
  ({
    item,
    idx,
    isSelected,
    isFocused,
    onSelectClick,
    onOpen,
    onQuickLook,
    onToggleProtect,
    onRequestTrash,
    onHoverChange,
  }) => (
    <div
      onClick={(e) => onSelectClick(e, idx, item)}
      onDoubleClick={() => onOpen(item.path)}
      onMouseEnter={() => onHoverChange(item)}
      onMouseLeave={() => onHoverChange(null)}
      style={{ height: 112 }}
      className={`group relative starlight-hover-card apple-grid-tile rounded-[14px] p-2.5 flex flex-col items-center justify-center text-center gap-1.5 transition-colors duration-150 cursor-pointer ${
        isSelected
          ? '!border-sky-400/70 !bg-sky-500/15'
          : isFocused
            ? '!border-white/30 !bg-white/[0.12]'
            : ''
      }`}
    >
      <CornerStardust />
      {isSelected && (
        <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center">
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      )}

      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickLook(item);
          }}
          title="快速预览 (Space)"
          className="p-1 rounded-md text-[var(--text-muted)] hover:text-white hover:bg-white/[0.15] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
        >
          <Eye className="w-3 h-3" />
        </button>
        {item.isProtected ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleProtect(item);
            }}
            title="解除保护"
            className="p-1 rounded-md text-[var(--accent-protect)] hover:bg-[var(--accent-protect-bg)] cursor-pointer"
          >
            <LockOpen className="w-3 h-3" />
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestTrash(item);
            }}
            title="移到废纸篓"
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-[var(--accent-danger-bg)] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        )}
      </div>

      <FileTypeBadge
        category={item.category}
        isProtected={item.isProtected}
        path={item.path}
        extension={item.extension}
        size="lg"
      />

      <div className="w-full min-w-0">
        <p
          className="text-[11px] font-medium text-[var(--text-primary)] truncate leading-snug"
          title={item.name}
        >
          {item.name}
        </p>
        <p className="text-[10px] text-[var(--text-muted)] mt-0.5 truncate tabular-nums">
          {item.isDir ? '文件夹' : formatBytes(item.size)}
        </p>
      </div>
    </div>
  )
);

export const DeskPanel: React.FC<DeskPanelProps> = ({ onClosePreview }) => {
  const [overview, setOverview] = useState<DesktopOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeZone, setActiveZone] = useState<FileZone>('desktop');
  const [activeTab, setActiveTab] = useState<ViewTab>('normal');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('list');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('modifiedAt');

  const [preview, setPreview] = useState<OrganizePreview | null>(null);
  const [organizing, setOrganizing] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showProtectionModal, setShowProtectionModal] = useState<boolean>(false);
  const [savingProtection, setSavingProtection] = useState<boolean>(false);
  const [pendingTrashItem, setPendingTrashItem] = useState<DesktopItem | null>(null);
  const [pendingBatchTrash, setPendingBatchTrash] = useState<DesktopItem[]>([]);
  const [quickLookItem, setQuickLookItem] = useState<DesktopItem | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [trashing, setTrashing] = useState<boolean>(false);
  const [draftConfig, setDraftConfig] = useState<AppConfig | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [isPanelDragging, setIsPanelDragging] = useState<boolean>(false);
  const [desktopIconsHidden, setDesktopIconsHidden] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [newRuleKeyword, setNewRuleKeyword] = useState<string>('');
  const [newRuleFolder, setNewRuleFolder] = useState<string>('');

  // 功能 1：磁盘瘦身查重 & 大文件排行
  const [showDiskCleanup, setShowDiskCleanup] = useState<boolean>(false);
  const [diskInsights, setDiskInsights] = useState<DiskInsights | null>(null);
  const [loadingDiskCleanup, setLoadingDiskCleanup] = useState<boolean>(false);
  const [cleaningDisk, setCleaningDisk] = useState<boolean>(false);

  // 功能 2：跨屏文件中转篮（小狗衔物暂存站）
  const [shelfItems, setShelfItems] = useState<ShelfItem[]>([]);
  const activeTabRef = useRef<ViewTab>('normal');
  activeTabRef.current = activeTab;

  // 虚拟滚动状态（160+ / 1000+ 文件仅渲染可见区 ~12 行，锁定 120fps）
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [viewportHeight, setViewportHeight] = useState<number>(340);
  const [viewportWidth, setViewportWidth] = useState<number>(400);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dockStatusDotRef = useRef<HTMLSpanElement | null>(null);
  const dockStatusTextRef = useRef<HTMLSpanElement | null>(null);
  const loadSeqRef = useRef<number>(0);

  const deferredSearchText = useDeferredValue(searchText);

  // 直接操作底部状态条 DOM，悬停任意文件行时实现 0 次 React 重渲染
  const handleHoverChange = useCallback((item: DesktopItem | null) => {
    if (dockStatusDotRef.current) {
      dockStatusDotRef.current.style.backgroundColor = item
        ? item.isProtected
          ? '#F5B841'
          : '#5AC8FA'
        : '#30D158';
    }
    if (dockStatusTextRef.current) {
      dockStatusTextRef.current.textContent = item
        ? `${item.name} · Space 预览 · ⌘点选多选`
        : 'Space 预览 · ⌘点击多选 · 拖入文件归类';
    }
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const activeZoneRef = useRef<FileZone>('desktop');
  activeZoneRef.current = activeZone;

  const isZoneSwitching = loading && (!overview || overview.scope !== activeZone);

  const loadOverview = async (zoneOverride?: FileZone) => {
    const targetZone = zoneOverride ?? activeZoneRef.current;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await scanDesktop(targetZone);
      if (seq !== loadSeqRef.current) return;
      setOverview(data);
      setDraftConfig(data.config);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setSelectedCategory('all');
    setSearchText('');
    setSelectedPaths([]);
    setFocusedIndex(-1);
    void loadOverview(activeZone);
  }, [activeZone]);

  // 同步当前选中分区与数量给 3D 旺财悬浮图标的骨头铭牌
  useEffect(() => {
    if (!overview || !isTauriRuntime()) return;
    const displayCount =
      activeTab === 'shelf'
        ? shelfItems.length
        : activeTab === 'protected'
          ? overview.items.filter((i) => i.isProtected).length
          : activeZone === 'downloads'
            ? overview.downloadsCount
            : activeZone.startsWith('custom:')
              ? overview.items.length
              : overview.desktopCount;
    void emit('orb-scope-sync', {
      zone: activeZone,
      tab: activeTab === 'protected' ? 'protected' : 'normal',
      count: displayCount,
    });
  }, [activeZone, activeTab, overview, shelfItems.length]);

  const refreshShelf = useCallback(async () => {
    try {
      const items = await getShelfItems();
      setShelfItems(items);
    } catch {
      // 忽略读取异常
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    void refreshShelf();
    void getDesktopIconsHidden().then(setDesktopIconsHidden);

    let unlistenUpdate: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;
    let unlistenPanelDrag: (() => void) | null = null;
    let unlistenIconsVis: (() => void) | null = null;
    let unlistenShelf: (() => void) | null = null;

    void onDesktopUpdated(() => {
      void loadOverview();
    }).then((fn) => {
      unlistenUpdate = fn;
    });

    if (isTauriRuntime()) {
      void listen<number>('shelf-updated', () => {
        void refreshShelf();
      }).then((fn) => {
        unlistenShelf = fn;
      });

      void listen<boolean>('desktop-icons-visibility', (event) => {
        setDesktopIconsHidden(event.payload);
      }).then((fn) => {
        unlistenIconsVis = fn;
      });

      void listen<string>('panel-drag', (event) => {
        setIsPanelDragging(event.payload === 'dragging');
      }).then((fn) => {
        unlistenPanelDrag = fn;
      });

      void getCurrentWebview()
        .onDragDropEvent(async (event) => {
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setIsDragOver(true);
          } else if (payload.type === 'leave') {
            setIsDragOver(false);
          } else if (payload.type === 'drop') {
            setIsDragOver(false);
            if (payload.paths.length > 0) {
              try {
                if (activeTabRef.current === 'shelf') {
                  const next = await addShelfItems(payload.paths);
                  setShelfItems(next);
                  showToast(`已暂存 ${payload.paths.length} 项到中转篮`);
                } else {
                  const res = await organizeDroppedFiles(payload.paths);
                  if (res.skippedCount > 0) {
                    showToast(`已归类 ${res.movedCount} 项，跳过 ${res.skippedCount} 项受保护文件`);
                  } else {
                    showToast(`已自动归类 ${res.movedCount} 项文件`);
                  }
                  void loadOverview();
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : '拖入处理失败');
              }
            }
          }
        })
        .then((fn) => {
          unlistenDrop = fn;
        });
    }

    return () => {
      unlistenUpdate?.();
      unlistenDrop?.();
      unlistenPanelDrag?.();
      unlistenIconsVis?.();
      unlistenShelf?.();
    };
  }, []);

  useEffect(() => {
    setSelectedPaths([]);
    setFocusedIndex(-1);
  }, [activeTab, selectedCategory]);

  const handleRequestTrash = useCallback((item: DesktopItem) => {
    if (item.isProtected) {
      showToast(`「${item.name}」已受保护，禁止删除`);
      return;
    }
    setPendingTrashItem(item);
  }, []);

  const handleConfirmTrash = async () => {
    if (!pendingTrashItem) return;
    setTrashing(true);
    try {
      await trashItem(pendingTrashItem.path);
      showToast(`已移至废纸篓：${pendingTrashItem.name}`);
      setPendingTrashItem(null);
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移至废纸篓失败');
    } finally {
      setTrashing(false);
    }
  };

  const handleConfirmBatchTrash = async () => {
    if (pendingBatchTrash.length === 0) return;
    setTrashing(true);
    try {
      const deleted = await trashItems(pendingBatchTrash.map((i) => i.path));
      showToast(`已批量移至废纸篓 ${deleted} 项`);
      setPendingBatchTrash([]);
      setSelectedPaths([]);
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批量删除失败');
    } finally {
      setTrashing(false);
    }
  };

  const handleBatchProtect = async () => {
    if (!overview || selectedPaths.length === 0) return;
    const selectedSet = new Set(selectedPaths);
    const namesToAdd = normalItems
      .filter((i) => selectedSet.has(i.path))
      .map((i) => i.name);
    if (namesToAdd.length === 0) return;
    try {
      const merged = Array.from(new Set([...overview.config.protectedNames, ...namesToAdd]));
      await updateConfig({ ...overview.config, protectedNames: merged });
      setSelectedPaths([]);
      showToast(`已将 ${namesToAdd.length} 项加入受保护白名单`);
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批量保护失败');
    }
  };

  const toggleSelectPath = (path: string) => {
    setSelectedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  const { normalItems, protectedItems } = useMemo(() => {
    const normal: DesktopItem[] = [];
    const prot: DesktopItem[] = [];
    for (const item of overview?.items ?? []) {
      if (item.isProtected) {
        prot.push(item);
      } else {
        normal.push(item);
      }
    }
    return { normalItems: normal, protectedItems: prot };
  }, [overview]);

  const activeTabItems = activeTab === 'normal' ? normalItems : protectedItems;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of activeTabItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [activeTabItems]);

  const todayDownloadsCount = useMemo(() => {
    if (activeZone !== 'downloads') return 0;
    return activeTabItems.filter((item) => isModifiedToday(item.modifiedAt)).length;
  }, [activeZone, activeTabItems]);

  // 当前选中的分类下所有内容被清空（删除/保护/整理）时，自动切回「全部」（保留「今日」常驻）
  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      selectedCategory !== 'today' &&
      !categoryCounts[selectedCategory]
    ) {
      setSelectedCategory('all');
    }
  }, [selectedCategory, categoryCounts]);

  // 智能清理洞察：识别遗留安装包（.dmg/.pkg/.iso）与 30 天未动的大文件（>=10MB）
  const cleanupCandidates = useMemo(() => {
    const thirtyDaysAgo = Math.floor(Date.now() / 1000) - 30 * 86400;
    const minLargeBytes = 10 * 1024 * 1024;
    return normalItems.filter((item) => {
      if (item.isDir) return false;
      const isLeftoverInstaller = ['dmg', 'pkg', 'iso'].includes(item.extension.toLowerCase());
      const isStaleLarge = item.size >= minLargeBytes && item.modifiedAt > 0 && item.modifiedAt < thirtyDaysAgo;
      return isLeftoverInstaller || isStaleLarge;
    });
  }, [normalItems]);

  const cleanupTotalBytes = useMemo(
    () => cleanupCandidates.reduce((sum, item) => sum + item.size, 0),
    [cleanupCandidates]
  );

  const handleToggleDesktopIcons = async () => {
    try {
      const hidden = await toggleDesktopIcons();
      setDesktopIconsHidden(hidden);
      showToast(hidden ? '已隐藏桌面全部图标（会议投屏模式）' : '已恢复显示桌面图标');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换桌面图标显隐失败');
    }
  };

  const handleAddKeywordRule = () => {
    if (!draftConfig) return;
    const kw = newRuleKeyword.trim();
    const folder = newRuleFolder.trim();
    if (!kw || !folder) return;
    setDraftConfig({
      ...draftConfig,
      customKeywordRules: [
        ...draftConfig.customKeywordRules,
        { keyword: kw, folderName: folder },
      ],
    });
    setNewRuleKeyword('');
    setNewRuleFolder('');
  };

  const handleRemoveKeywordRule = (idx: number) => {
    if (!draftConfig) return;
    setDraftConfig({
      ...draftConfig,
      customKeywordRules: draftConfig.customKeywordRules.filter((_, i) => i !== idx),
    });
  };

  // 桌面构成比例条数据（macOS 系统存储条风格）
  const compositionSegments = useMemo(() => {
    const total = normalItems.length;
    if (total === 0) return [];
    const counts: Record<string, number> = {};
    for (const item of normalItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return ALL_CATEGORIES.filter((c) => (counts[c.key] || 0) > 0)
      .map((c) => ({
        key: c.key,
        label: c.label,
        count: counts[c.key],
        percent: Math.max((counts[c.key] / total) * 100, 4),
        color: getCategoryBarColor(c.key),
      }))
      .sort((a, b) => b.count - a.count);
  }, [normalItems]);

  // 监听滚动容器尺寸变化（同时驱动虚拟滚动与全屏多列网格自适应）
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 切换分区/分类/视图时重置滚动条到顶部
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [activeZone, activeTab, selectedCategory, displayMode]);

  const filteredItems = useMemo(() => {
    const q = deferredSearchText.trim().toLowerCase();

    return activeTabItems
      .filter((item) => {
        if (selectedCategory === 'today') {
          if (!isModifiedToday(item.modifiedAt)) return false;
        } else if (selectedCategory !== 'all' && item.category !== selectedCategory) {
          return false;
        }
        if (q && !item.name.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortKey === 'size') return b.size - a.size;
        if (sortKey === 'name') return a.name.localeCompare(b.name, 'zh-CN');
        return b.modifiedAt - a.modifiedAt;
      });
  }, [activeTabItems, selectedCategory, deferredSearchText, sortKey]);

  const selectedPathSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);

  const LIST_ROW_STRIDE = 60; // 56px 行高 + 4px 间距
  const GRID_ROW_STRIDE = 120; // 112px 卡片高 + 8px 间距
  const gridCols = useMemo(() => {
    if (viewportWidth >= 960) return 6;
    if (viewportWidth >= 740) return 5;
    if (viewportWidth >= 540) return 4;
    return 3;
  }, [viewportWidth]);

  const virtualMetrics = useMemo(() => {
    const total = filteredItems.length;
    const overscan = 4;
    if (displayMode === 'grid') {
      const totalRows = Math.ceil(total / gridCols);
      const startRow = Math.max(0, Math.floor(scrollTop / GRID_ROW_STRIDE) - overscan);
      const endRow = Math.min(
        totalRows,
        Math.ceil((scrollTop + viewportHeight) / GRID_ROW_STRIDE) + overscan
      );
      return {
        totalHeight: Math.max(0, totalRows * GRID_ROW_STRIDE),
        offsetY: startRow * GRID_ROW_STRIDE,
        startIndex: startRow * gridCols,
        endIndex: Math.min(total, endRow * gridCols),
      };
    }

    const startIndex = Math.max(0, Math.floor(scrollTop / LIST_ROW_STRIDE) - overscan);
    const endIndex = Math.min(
      total,
      Math.ceil((scrollTop + viewportHeight) / LIST_ROW_STRIDE) + overscan
    );
    return {
      totalHeight: Math.max(0, total * LIST_ROW_STRIDE),
      offsetY: startIndex * LIST_ROW_STRIDE,
      startIndex,
      endIndex,
    };
  }, [filteredItems.length, displayMode, gridCols, scrollTop, viewportHeight]);

  const visibleItems = useMemo(
    () => filteredItems.slice(virtualMetrics.startIndex, virtualMetrics.endIndex),
    [filteredItems, virtualMetrics.startIndex, virtualMetrics.endIndex]
  );

  const scrollToIndex = useCallback(
    (index: number) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const stride = displayMode === 'grid' ? GRID_ROW_STRIDE : LIST_ROW_STRIDE;
      const row = displayMode === 'grid' ? Math.floor(index / gridCols) : index;
      const itemTop = row * stride;
      const itemBottom = itemTop + stride;
      if (itemTop < el.scrollTop) {
        el.scrollTop = itemTop;
      } else if (itemBottom > el.scrollTop + el.clientHeight) {
        el.scrollTop = itemBottom - el.clientHeight;
      }
    },
    [displayMode, gridCols]
  );

  const handleToggleFullscreen = async () => {
    try {
      const next = await togglePanelFullscreen();
      setIsFullscreen(next);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换全屏失败');
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (pendingBatchTrash.length > 0) {
          setPendingBatchTrash([]);
        } else if (pendingTrashItem) {
          setPendingTrashItem(null);
        } else if (quickLookItem) {
          setQuickLookItem(null);
        } else if (preview) {
          setPreview(null);
        } else if (showProtectionModal) {
          setShowProtectionModal(false);
        } else if (showSettings) {
          setShowSettings(false);
        } else if (selectedPaths.length > 0) {
          setSelectedPaths([]);
        } else if (isTauriRuntime()) {
          void hidePanel();
        } else {
          onClosePreview?.();
        }
        return;
      }

      if (
        isTyping ||
        preview ||
        showProtectionModal ||
        showSettings ||
        pendingTrashItem ||
        pendingBatchTrash.length > 0
      ) {
        return;
      }

      if (e.key === ' ' && focusedIndex >= 0 && focusedIndex < filteredItems.length) {
        e.preventDefault();
        setQuickLookItem((prev) => (prev ? null : filteredItems[focusedIndex]));
        return;
      }

      if (quickLookItem) return;

      if (e.key === 'ArrowDown' && filteredItems.length > 0) {
        e.preventDefault();
        const next = focusedIndex < filteredItems.length - 1 ? focusedIndex + 1 : 0;
        setFocusedIndex(next);
        scrollToIndex(next);
      } else if (e.key === 'ArrowUp' && filteredItems.length > 0) {
        e.preventDefault();
        const next = focusedIndex > 0 ? focusedIndex - 1 : filteredItems.length - 1;
        setFocusedIndex(next);
        scrollToIndex(next);
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < filteredItems.length) {
        e.preventDefault();
        void openItem(filteredItems[focusedIndex].path);
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.key === 'Backspace' &&
        focusedIndex >= 0 &&
        focusedIndex < filteredItems.length
      ) {
        e.preventDefault();
        handleRequestTrash(filteredItems[focusedIndex]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    pendingBatchTrash,
    pendingTrashItem,
    quickLookItem,
    preview,
    showProtectionModal,
    showSettings,
    selectedPaths,
    focusedIndex,
    filteredItems,
    onClosePreview,
  ]);

  const handleOpenPreview = async () => {
    try {
      const data = await previewOrganize(activeZone);
      setPreview(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '生成整理预览失败');
    }
  };

  const handleConfirmOrganize = async () => {
    setOrganizing(true);
    try {
      const res = await executeOrganize(activeZone);
      setPreview(null);
      if (res.failed.length > 0) {
        showToast(`已整理 ${res.movedCount} 项，${res.failed.length} 项失败`);
      } else {
        showToast(
          `已整理 ${res.movedCount} 项至${activeZone === 'downloads' ? '下载' : '桌面'}「${overview?.config.archiveDirName ?? '整理归档'}」`
        );
      }
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '整理失败');
    } finally {
      setOrganizing(false);
    }
  };

  const handleUndo = async () => {
    try {
      const res = await undoLastOrganize();
      showToast(`已还原 ${res.restoredCount} 项文件`);
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '撤销失败');
    }
  };

  const handleHeaderDrag = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, select, textarea')) return;
    if (isTauriRuntime()) {
      try {
        await getCurrentWindow().startDragging();
      } catch {
        // 忽略拖动中断
      }
    }
  };

  const handleOpenPath = useCallback((path: string) => {
    void openItem(path);
  }, []);

  const handleRevealPath = useCallback((path: string) => {
    void revealInFinder(path);
  }, []);

  const handleRowSelectClick = useCallback(
    (e: React.MouseEvent, idx: number, item: DesktopItem) => {
      setFocusedIndex(idx);
      if ((e.metaKey || e.ctrlKey) && !item.isProtected) {
        toggleSelectPath(item.path);
      }
    },
    []
  );

  const handleToggleProtect = useCallback(
    async (item: DesktopItem) => {
      try {
        const wasInNames = overview?.config.protectedNames.some(
          (n) => n.toLowerCase() === item.name.toLowerCase()
        );
        if (item.isProtected && !wasInNames) {
          showToast('该项由关键词/后缀规则保护，请在白名单中修改规则');
          setShowProtectionModal(true);
          return;
        }
        await toggleProtectItem(item.name);
        showToast(item.isProtected ? `已解除保护：${item.name}` : `已设为受保护：${item.name}`);
        await loadOverview();
      } catch (err) {
        showToast(err instanceof Error ? err.message : '更新保护状态失败');
      }
    },
    [overview]
  );

  const handleSaveProtection = async (nextConfig: AppConfig) => {
    setSavingProtection(true);
    try {
      await updateConfig(nextConfig);
      setShowProtectionModal(false);
      showToast('保护白名单已更新');
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存保护白名单失败');
    } finally {
      setSavingProtection(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!draftConfig) return;
    try {
      await updateConfig(draftConfig);
      setShowSettings(false);
      showToast('整理规则已保存');
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存设置失败');
    }
  };

  const toggleCategoryRule = (key: string) => {
    if (!draftConfig) return;
    const exists = draftConfig.enabledCategories.includes(key);
    const next = exists
      ? draftConfig.enabledCategories.filter((c) => c !== key)
      : [...draftConfig.enabledCategories, key];
    setDraftConfig({ ...draftConfig, enabledCategories: next });
  };

  const handleClose = () => {
    if (isTauriRuntime()) {
      void hidePanel();
    } else {
      onClosePreview?.();
    }
  };

  const tidinessScore = useMemo(() => {
    const count = normalItems.length;
    if (count === 0) return 100;
    return Math.max(12, Math.round(100 - Math.min(count, 60) * 1.35));
  }, [normalItems.length]);

  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - tidinessScore / 100);

  const tidinessStatus =
    normalItems.length === 0
      ? { label: '桌面非常整洁', dot: '#30D158', start: '#34D399', end: '#5AC8FA' }
      : normalItems.length <= 12
        ? { label: '秩序良好', dot: '#5AC8FA', start: '#5AC8FA', end: '#A78BFA' }
        : { label: '建议一键整理', dot: '#FFB340', start: '#FFB340', end: '#FF6482' };

  const handleHeroMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  const activeCustomFolder = useMemo(() => {
    if (!activeZone.startsWith('custom:') || !overview) return null;
    const id = activeZone.slice(7);
    return overview.config.customFolders.find((f) => f.id === id) ?? null;
  }, [activeZone, overview]);

  const currentZoneLabel = activeCustomFolder
    ? activeCustomFolder.name
    : activeZone === 'downloads'
      ? '下载'
      : '桌面';

  const activeTheme: ThemePreset = (draftConfig?.themePreset ??
    overview?.config.themePreset ??
    'galaxy') as ThemePreset;

  const handleOpenDiskCleanup = async () => {
    setShowDiskCleanup(true);
    setLoadingDiskCleanup(true);
    try {
      const data = await scanDiskCleanup(activeZone);
      setDiskInsights(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '磁盘瘦身扫描失败');
    } finally {
      setLoadingDiskCleanup(false);
    }
  };

  const handleTrashFromCleanup = async (paths: string[]) => {
    if (paths.length === 0) return;
    setCleaningDisk(true);
    try {
      const count = await trashItems(paths);
      showToast(`已移至废纸篓 ${count} 项`);
      await loadOverview();
      const refreshed = await scanDiskCleanup(activeZone);
      setDiskInsights(refreshed);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '清理失败');
    } finally {
      setCleaningDisk(false);
    }
  };

  const handleAddCustomFolder = async () => {
    try {
      const updated = await pickCustomFolder();
      if (!updated) return;
      const newest = updated.customFolders[updated.customFolders.length - 1];
      if (newest) {
        setActiveZone(`custom:${newest.id}`);
        setActiveTab('normal');
        showToast(`已添加监控目录：${newest.name}`);
      }
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加目录失败');
    }
  };

  const handleRemoveCustomFolder = async (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    try {
      await removeCustomFolder(id);
      if (activeZone === `custom:${id}`) {
        setActiveZone('desktop');
      }
      showToast(`已移除目录：${name}`);
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除目录失败');
    }
  };

  const handleCopyShelf = async (paths?: string[]) => {
    try {
      const n = await copyShelfToClipboard(paths);
      showToast(`已复制 ${n} 项文件，可直接在微信/邮件/访达中 ⌘V 粘贴`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '复制文件失败');
    }
  };

  const handleOrganizeShelf = async () => {
    try {
      const res = await organizeShelfItems();
      showToast(`已自动归类 ${res.movedCount} 项暂存文件`);
      await refreshShelf();
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '归类暂存文件失败');
    }
  };

  const handleToggleOrbDropMode = async () => {
    try {
      const next = await toggleOrbDropMode();
      showToast(
        next === 'shelf'
          ? '拖入小狗已切换为「暂存中转篮」模式'
          : '拖入小狗已切换为「自动归类」模式'
      );
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换模式失败');
    }
  };

  const handleSelectTheme = async (preset: ThemePreset) => {
    if (!draftConfig) return;
    const next = { ...draftConfig, themePreset: preset };
    setDraftConfig(next);
    try {
      await updateConfig(next);
      await loadOverview();
    } catch {
      // 忽略瞬时保存失败
    }
  };

  return (
    <div
      className={`relative w-full h-full flex rounded-[var(--radius-lg)] apple-glass-panel theme-${activeTheme} text-[var(--text-primary)] overflow-hidden ${
        isPanelDragging ? 'panel-dragging' : ''
      }`}
    >
      {/* 拖动时的顶部液态星光流束 / 加载中的细流光进度条 */}
      {(isPanelDragging || loading) && <div className="panel-drag-beam" />}
      {/* 大面板外框常驻星星闪烁点缀 */}
      <PanelFrameStars />
      {/* 拖放提示遮罩 */}
      {isDragOver && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/65 backdrop-blur-md border border-dashed border-white/45 rounded-[var(--radius-lg)] pointer-events-none">
          <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mb-3">
            {activeTab === 'shelf' ? (
              <Inbox className="w-6 h-6 text-sky-300" />
            ) : (
              <Sparkles className="w-6 h-6 text-white" />
            )}
          </div>
          <p className="text-sm font-semibold text-white">
            {activeTab === 'shelf' ? '松手即可暂存到中转篮' : '松手即可自动分类归档'}
          </p>
          <p className="text-xs text-white/65 mt-1">
            {activeTab === 'shelf'
              ? '支持跨屏幕一键 ⌘V 粘贴到微信/邮件/访达'
              : '受保护文件将被自动跳过'}
          </p>
        </div>
      )}

      {/* 左侧苹果访达风磨砂侧边栏（位置分区 + 全量分类导航，支持流畅折叠） */}
      <aside
        className={`apple-sidebar shrink-0 flex flex-col overflow-hidden ${
          sidebarOpen ? 'w-[148px] opacity-100' : 'w-0 opacity-0 border-r-0'
        }`}
      >
        <div
          data-tauri-drag-region
          onPointerDown={(e) => void handleHeaderDrag(e)}
          className="px-3.5 pt-4 pb-2.5 flex items-center gap-2 cursor-grab active:cursor-grabbing shrink-0"
        >
          <span className="text-[13px] font-semibold tracking-tight text-white/95 pointer-events-none whitespace-nowrap">
            旺财守护
          </span>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar px-2 pb-3 space-y-4">
          {/* 位置分区（内置桌面/下载 + 自定义监控目录 + 中转篮 + 受保护） */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2 pb-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                位置
              </p>
              <button
                type="button"
                onClick={() => void handleAddCustomFolder()}
                title="添加自定义监控目录"
                aria-label="添加自定义监控目录"
                className="p-0.5 rounded-md text-[var(--text-muted)] hover:text-white hover:bg-white/12 transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3 h-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveZone('desktop');
                setActiveTab('normal');
              }}
              className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                activeZone === 'desktop' && activeTab === 'normal'
                  ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Monitor className="w-3.5 h-3.5 shrink-0 text-sky-300" />
                <span>桌面</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-75">
                {overview ? overview.desktopCount : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveZone('downloads');
                setActiveTab('normal');
              }}
              className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                activeZone === 'downloads' && activeTab === 'normal'
                  ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Download className="w-3.5 h-3.5 shrink-0 text-violet-300" />
                <span>下载</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-75">
                {overview ? overview.downloadsCount : '—'}
              </span>
            </button>

            {/* 自定义监控目录列表 */}
            {overview?.config.customFolders.map((folder) => {
              const zoneKey = `custom:${folder.id}` as FileZone;
              const active = activeZone === zoneKey && activeTab === 'normal';
              const cnt = overview.customCounts?.[folder.id] ?? 0;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => {
                    setActiveZone(zoneKey);
                    setActiveTab('normal');
                  }}
                  title={folder.path}
                  className={`group sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                    active
                      ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate min-w-0">
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <span className="text-[11px] tabular-nums opacity-75 group-hover:hidden">
                      {cnt}
                    </span>
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => void handleRemoveCustomFolder(e, folder.id, folder.name)}
                      title="移除此目录"
                      className="hidden group-hover:inline-flex p-0.5 rounded hover:bg-white/15 text-white/60 hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </span>
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setActiveTab('shelf');
                setSelectedCategory('all');
              }}
              className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                activeTab === 'shelf'
                  ? 'bg-sky-400/18 border-sky-300/35 text-sky-200 font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Inbox className="w-3.5 h-3.5 shrink-0 text-sky-300" />
                <span>中转篮</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-80">{shelfItems.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('protected');
                setSelectedCategory('all');
              }}
              className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                activeTab === 'protected'
                  ? 'bg-[var(--accent-protect-bg)] border-[var(--accent-protect-border)] text-[#fde68a] font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Lock className="w-3.5 h-3.5 shrink-0 text-[var(--accent-protect)]" />
                <span>受保护</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-80">{protectedItems.length}</span>
            </button>
          </div>

          {/* 分类导航（全量展开，统一柔雾流光 hover） */}
          <div className="space-y-1">
            <p className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              分类
            </p>
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <span className="w-2 h-2 rounded-full bg-white/80 shrink-0" />
                <span>全部</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-75">{activeTabItems.length}</span>
            </button>

            {activeZone === 'downloads' && activeTab === 'normal' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('today')}
                className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                  selectedCategory === 'today'
                    ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      background: 'linear-gradient(135deg, #A78BFA 0%, #7DD3FC 55%, #FEF08A 100%)',
                    }}
                  />
                  <span>今日</span>
                </span>
                <span className="text-[11px] tabular-nums opacity-75">{todayDownloadsCount}</span>
              </button>
            )}

            {ALL_CATEGORIES.filter((cat) => (categoryCounts[cat.key] || 0) > 0).map((cat) => {
              const active = selectedCategory === cat.key;
              const barColor = getCategoryBarColor(cat.key);
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  className={`sidebar-nav-item starlight-hover-card w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-xs cursor-pointer ${
                    active
                      ? 'bg-white/[0.14] border-white/[0.18] text-white font-semibold'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: barColor }}
                    />
                    <span className="truncate">{cat.label}</span>
                  </span>
                  <span className="text-[11px] tabular-nums opacity-75">
                    {categoryCounts[cat.key]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {/* 极简一体化顶栏：侧边栏折叠钮 + 精简当前视图标题 + 工具按钮 */}
      <div
        data-tauri-drag-region
        onPointerDown={(e) => void handleHeaderDrag(e)}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest('button')) {
            void handleToggleFullscreen();
          }
        }}
        className="flex items-center justify-between px-4 pt-3.5 pb-2.5 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            aria-label={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer shrink-0"
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>
          <h1 className="text-[14px] font-semibold tracking-tight truncate pointer-events-none">
            {activeTab === 'shelf'
              ? '中转篮'
              : activeTab === 'protected'
                ? '受保护'
                : currentZoneLabel}
          </h1>
          {selectedCategory !== 'all' && (
            <span className="px-2 py-0.5 rounded-full bg-white/[0.09] text-[10px] text-[var(--text-secondary)] pointer-events-none shrink-0">
              {selectedCategory === 'today'
                ? '今日'
                : ALL_CATEGORIES.find((c) => c.key === selectedCategory)?.label}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void handleOpenDiskCleanup()}
            title="重复文件查重与大文件排行（磁盘瘦身）"
            aria-label="磁盘瘦身与查重"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleDesktopIcons()}
            title={desktopIconsHidden ? '恢复显示桌面图标' : '一键隐藏桌面图标（投屏神器）'}
            aria-label={desktopIconsHidden ? '恢复显示桌面图标' : '隐藏桌面图标'}
            className={`p-1.5 rounded-[var(--radius-sm)] transition-colors duration-150 cursor-pointer ${
              desktopIconsHidden
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)]'
            }`}
          >
            {desktopIconsHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            title="刷新桌面"
            aria-label="刷新桌面"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            title="整理规则设置"
            aria-label="整理规则设置"
            className={`p-1.5 rounded-[var(--radius-sm)] transition-colors duration-150 cursor-pointer ${
              showSettings
                ? 'bg-[var(--bg-active)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={isFullscreen ? '还原窗口大小' : '全屏展开'}
            aria-label={isFullscreen ? '还原窗口大小' : '全屏展开'}
            className={`p-1.5 rounded-[var(--radius-sm)] transition-colors duration-150 cursor-pointer ${
              isFullscreen
                ? 'bg-[var(--bg-active)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)]'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            title="收起 (Esc)"
            aria-label="收起面板"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 去框化 Editorial Hero 区：直接呼吸在液态玻璃表面，消除“盒子里套盒子” */}
      <div
        onMouseMove={handleHeroMouseMove}
        className="mx-5 mb-3 px-4 py-3.5 rounded-[16px] apple-glass-card space-y-2.5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {/* 发光环形整洁度仪表盘（与星河循环流光边框同源三段星河色，不与文件分类色重叠） */}
            <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
              <div
                className="pointer-events-none absolute -inset-1 rounded-full blur-md opacity-30"
                style={{
                  background:
                    'radial-gradient(circle, rgba(125, 211, 252, 0.75) 0%, rgba(167, 139, 250, 0.35) 55%, transparent 75%)',
                }}
              />
              <svg className="relative w-12 h-12 -rotate-90" viewBox="0 0 60 60" aria-hidden="true">
                <defs>
                  <linearGradient id="tidinessRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#A78BFA" />
                    <stop offset="52%" stopColor="#7DD3FC" />
                    <stop offset="100%" stopColor="#FEF08A" />
                  </linearGradient>
                </defs>
                <circle
                  cx="30"
                  cy="30"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.10)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="30"
                  cy="30"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#tidinessRingGrad)"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  style={{
                    transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              </svg>
              <span className="absolute text-[14px] font-semibold tabular-nums text-white">
                {tidinessScore}
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-[24px] font-semibold tracking-tight tabular-nums leading-none">
                  {overview ? overview.items.length : '—'}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">项</span>
                <span
                  className="w-1.5 h-1.5 rounded-full self-center"
                  style={{ backgroundColor: tidinessStatus.dot }}
                  title={tidinessStatus.label}
                />
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums truncate">
                {overview
                  ? `${formatBytes(overview.totalSize)} · ${tidinessStatus.label}`
                  : '正在扫描 ~/Desktop...'}
              </p>
            </div>
          </div>

          {activeTab === 'normal' ? (
            <button
              type="button"
              onClick={() => void handleOpenPreview()}
              disabled={normalItems.length === 0}
              className="cta-shimmer inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-white text-black hover:bg-white/95 disabled:bg-white/15 disabled:text-white/45 shadow-[0_4px_20px_rgba(255,255,255,0.24)] transition-colors duration-150 shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Sparkles className="w-3.5 h-3.5" />
              一键整理
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowProtectionModal(true)}
              className="cta-shimmer inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-white text-black hover:bg-white/95 shadow-[0_4px_20px_rgba(255,255,255,0.24)] transition-colors duration-150 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              添加受保护
            </button>
          )}
        </div>

        {/* 纤细发光分段构成条 */}
        {compositionSegments.length > 0 && (
          <div className="h-[5px] w-full rounded-full bg-white/[0.08] overflow-hidden flex gap-[2px]">
            {compositionSegments.map((seg) => (
              <button
                key={seg.key}
                type="button"
                onClick={() => {
                  setActiveTab('normal');
                  setSelectedCategory((prev) => (prev === seg.key ? 'all' : seg.key));
                }}
                title={`${seg.label}：${seg.count} 项（点击筛选）`}
                style={{
                  width: `${seg.percent}%`,
                  backgroundColor: seg.color,
                  opacity:
                    selectedCategory === 'all' || selectedCategory === seg.key ? 1 : 0.25,
                }}
                className="h-full rounded-full transition-opacity duration-150 cursor-pointer"
              />
            ))}
          </div>
        )}

        {/* 智能清理洞察条（自动揪出遗留安装包与 30 天未动大文件） */}
        {activeTab === 'normal' && cleanupCandidates.length > 0 && (
          <div className="pt-1 flex items-center justify-between gap-2 border-t border-white/[0.07]">
            <span className="text-[11px] text-[var(--text-secondary)] truncate">
              发现 <strong className="text-amber-300">{cleanupCandidates.length}</strong> 个可清理安装包/陈旧大文件（约{' '}
              {formatBytes(cleanupTotalBytes)}）
            </span>
            <button
              type="button"
              onClick={() => setPendingBatchTrash(cleanupCandidates)}
              className="px-2 py-0.5 rounded-full bg-amber-400/18 hover:bg-amber-400/28 border border-amber-300/30 text-[10px] font-semibold text-amber-200 shrink-0 transition-colors cursor-pointer"
            >
              一键清理
            </button>
          </div>
        )}
      </div>

      {/* 可折叠设置抽屉（支持自动整理、按月归档、关键词映射、开机自启、隐藏 Dock） */}
      {showSettings && draftConfig && (
        <div className="mx-5 mb-3 p-3.5 rounded-[14px] apple-glass-card space-y-3 text-xs animate-item-in max-h-[320px] overflow-y-auto custom-scrollbar">
          <div className="space-y-1.5">
            <label className="text-[var(--text-secondary)] font-medium block">桌面归档目录名</label>
            <input
              type="text"
              value={draftConfig.archiveDirName}
              onChange={(e) =>
                setDraftConfig({ ...draftConfig, archiveDirName: e.target.value })
              }
              placeholder="整理归档"
              className="w-full px-3 py-1.5 rounded-[10px] bg-black/25 border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <div className="space-y-2 pt-1 border-t border-white/[0.08]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">自动静默整理（新文件落桌 30 秒后归档）</span>
              <input
                type="checkbox"
                checked={draftConfig.autoOrganizeEnabled}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, autoOrganizeEnabled: e.target.checked })
                }
                className="accent-white w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">按年月分子目录（如 截图/2026-12/）</span>
              <input
                type="checkbox"
                checked={draftConfig.organizeByMonth}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, organizeByMonth: e.target.checked })
                }
                className="accent-white w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">一键整理时包含桌面文件夹</span>
              <input
                type="checkbox"
                checked={draftConfig.includeFolders}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, includeFolders: e.target.checked })
                }
                className="accent-white w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">开机自动启动</span>
              <input
                type="checkbox"
                checked={draftConfig.launchAtLogin}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, launchAtLogin: e.target.checked })
                }
                className="accent-white w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">隐藏 Dock 栏图标（保留小狗与顶部菜单栏）</span>
              <input
                type="checkbox"
                checked={draftConfig.hideDockIcon}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, hideDockIcon: e.target.checked })
                }
                className="accent-white w-4 h-4 cursor-pointer"
              />
            </label>
          </div>

          {/* 整理成就统计（累计整理 / 清理 / 释放空间） */}
          <div className="grid grid-cols-3 gap-2 pb-1 border-b border-white/[0.08]">
            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <Trophy className="w-3 h-3 text-amber-300" />
                累计整理
              </div>
              <p className="text-[14px] font-semibold text-white tabular-nums mt-0.5">
                {overview?.config.stats.totalOrganizedFiles ?? 0}{' '}
                <span className="text-[10px] font-normal text-[var(--text-muted)]">项</span>
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <Trash2 className="w-3 h-3 text-rose-300" />
                累计清理
              </div>
              <p className="text-[14px] font-semibold text-white tabular-nums mt-0.5">
                {overview?.config.stats.totalCleanedFiles ?? 0}{' '}
                <span className="text-[10px] font-normal text-[var(--text-muted)]">项</span>
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <HardDrive className="w-3 h-3 text-sky-300" />
                已释放空间
              </div>
              <p className="text-[14px] font-semibold text-sky-200 tabular-nums mt-0.5 truncate">
                {formatBytes(overview?.config.stats.totalFreedBytes ?? 0)}
              </p>
            </div>
          </div>

          {/* 流光主题皮肤切换（4 套预设，实时预览生效） */}
          <div className="space-y-1.5 pb-1 border-b border-white/[0.08]">
            <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-sky-300" />
              流光主题皮肤
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {THEME_OPTIONS.map((opt) => {
                const selected = draftConfig.themePreset === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => void handleSelectTheme(opt.key)}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-[10px] border text-[11px] transition-colors cursor-pointer ${
                      selected
                        ? 'bg-white/18 border-white/35 text-white font-semibold'
                        : 'bg-white/[0.04] border-white/10 text-[var(--text-secondary)] hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: opt.dot }}
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 自定义关键词 → 专属文件夹映射 */}
          <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
            <span className="text-[var(--text-secondary)] font-medium block">
              关键词专属目录（如 合同 → 重要文档）
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newRuleKeyword}
                onChange={(e) => setNewRuleKeyword(e.target.value)}
                placeholder="关键词"
                className="w-24 px-2 py-1 rounded-[8px] bg-black/25 border border-[var(--border-hairline)] text-[11px] text-white focus:outline-none"
              />
              <span className="text-[var(--text-muted)]">→</span>
              <input
                type="text"
                value={newRuleFolder}
                onChange={(e) => setNewRuleFolder(e.target.value)}
                placeholder="目标文件夹名"
                className="flex-1 px-2 py-1 rounded-[8px] bg-black/25 border border-[var(--border-hairline)] text-[11px] text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddKeywordRule}
                className="px-2 py-1 rounded-[8px] bg-white/15 hover:bg-white/25 text-[11px] text-white cursor-pointer"
              >
                添加
              </button>
            </div>
            {draftConfig.customKeywordRules.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {draftConfig.customKeywordRules.map((rule, i) => (
                  <span
                    key={`${rule.keyword}-${i}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.12] text-[10px] text-white/90"
                  >
                    {rule.keyword} → {rule.folderName}
                    <button
                      type="button"
                      onClick={() => handleRemoveKeywordRule(i)}
                      className="text-white/50 hover:text-white cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
            <span className="text-[var(--text-secondary)] font-medium block">参与自动归类的类型</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map((cat) => {
                const active = draftConfig.enabledCategories.includes(cat.key);
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => toggleCategoryRule(cat.key)}
                    className={`px-2.5 py-1 rounded-[var(--radius-sm)] border text-[11px] transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-white/20 border-white/30 text-white font-medium'
                        : 'bg-transparent border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                setShowSettings(false);
                setShowProtectionModal(true);
              }}
              className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-white transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-protect)]" />
              白名单 ({draftConfig.protectedNames.length + draftConfig.protectedPatterns.length}) · 全局 ⌘⇧D
            </button>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="px-2.5 py-1 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSettings()}
                className="px-3 py-1 rounded-[var(--radius-sm)] bg-white text-black font-semibold hover:bg-white/90 cursor-pointer"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotlight 风格搜索栏 + 无框清爽分类导航 */}
      <div className="px-5 pb-2 space-y-2">
        {/* 搜索 + 排序 + 视图切换 */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={
                activeTab === 'protected'
                  ? '搜索受保护项...'
                  : activeZone === 'downloads'
                    ? '搜索下载文件...'
                    : '搜索桌面文件...'
              }
              className="w-full pl-8.5 pr-11 py-1.5 rounded-[10px] bg-black/22 border border-white/[0.10] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/30 transition-colors duration-150"
            />
            {!searchText && (
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/[0.10] text-[10px] text-[var(--text-muted)] font-sans pointer-events-none">
                ⌘K
              </kbd>
            )}
          </div>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            aria-label="排序方式"
            className="px-2.5 py-1.5 rounded-[10px] bg-black/22 border border-white/[0.10] text-xs text-[var(--text-secondary)] focus:outline-none focus:border-white/30 cursor-pointer"
          >
            <option value="modifiedAt" className="bg-[#16181f]">按时间</option>
            <option value="size" className="bg-[#16181f]">按大小</option>
            <option value="name" className="bg-[#16181f]">按名称</option>
          </select>

          {/* 列表 / 3列网格视图切换 */}
          <div className="inline-flex p-0.5 rounded-[10px] bg-black/22 border border-white/[0.10] shrink-0">
            <button
              type="button"
              onClick={() => setDisplayMode('list')}
              title="列表视图"
              aria-label="列表视图"
              className={`p-1.5 rounded-[7px] transition-colors cursor-pointer ${
                displayMode === 'list'
                  ? 'bg-white/[0.18] text-white'
                  : 'text-[var(--text-muted)] hover:text-white'
              }`}
            >
              <ListIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              title="磨砂网格视图"
              aria-label="磨砂网格视图"
              className={`p-1.5 rounded-[7px] transition-colors cursor-pointer ${
                displayMode === 'grid'
                  ? 'bg-white/[0.18] text-white'
                  : 'text-[var(--text-muted)] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 受保护视图专属说明卡片（消除留白荒漠，明确传递安全感） */}
      {activeTab === 'protected' && (
        <div className="px-5 pb-2.5">
          <div className="rounded-[12px] px-3.5 py-2.5 bg-[var(--accent-protect-bg)] border border-[var(--accent-protect-border)] flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-protect)] shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-[#fde68a] font-medium leading-snug">
                底层强保护已生效：自动跳过整理与拖放，禁止移至废纸篓
              </p>
              {overview && overview.config.protectedPatterns.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {overview.config.protectedPatterns.map((p) => (
                    <span
                      key={p}
                      className="px-1.5 py-0.5 rounded bg-black/25 text-[10px] text-[#fde68a]"
                    >
                      规则: {p}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 主文件列表（虚拟滚动 + 无 mask-image 硬件加速滚屏，160+/1000+ 项满帧流畅） */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          style={{ contain: 'strict' }}
          className="w-full h-full overflow-y-auto custom-scrollbar px-3.5 pb-6"
        >
        {activeTab === 'shelf' ? (
          <div className="space-y-3 py-1">
            <div className="rounded-xl bg-sky-400/10 border border-sky-300/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-sky-100">
                  小狗衔物 · 跨屏文件中转站
                </p>
                <p className="text-[10.5px] text-sky-200/75 mt-0.5">
                  当前拖入小狗：
                  <strong>
                    {overview?.config.orbDropMode === 'shelf' ? '暂存中转篮' : '自动归类'}
                  </strong>
                  （也可右键小狗随时切换）
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleOrbDropMode()}
                className="shrink-0 px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/22 border border-white/20 text-[11px] text-white font-medium cursor-pointer"
              >
                切换模式
              </button>
            </div>

            {shelfItems.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleCopyShelf()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-black text-[11.5px] font-semibold hover:bg-white/90 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  复制全部文件（⌘V 粘贴到微信/访达）
                </button>
                <button
                  type="button"
                  onClick={() => void handleOrganizeShelf()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-[11.5px] font-medium cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  一键归类
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void clearShelf().then(() => {
                      setShelfItems([]);
                      showToast('已清空中转篮');
                    })
                  }
                  className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  清空
                </button>
              </div>
            )}

            {shelfItems.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center gap-2.5">
                <div className="w-11 h-11 rounded-2xl bg-sky-400/12 border border-sky-300/25 flex items-center justify-center">
                  <Inbox className="w-5 h-5 text-sky-300" />
                </div>
                <p className="text-[12.5px] text-white/90 font-medium">中转篮暂时为空</p>
                <p className="text-[11px] text-[var(--text-muted)] max-w-[260px] leading-relaxed">
                  把任意文件直接拖到此界面，或切换小狗为「暂存中转篮」模式后拖给小狗，切屏后一键复制粘贴发给微信/邮件
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {shelfItems.map((sItem) => (
                  <div
                    key={sItem.path}
                    className="group starlight-hover-card flex items-center gap-3 px-3 py-2 rounded-[13px] border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"
                  >
                    <FileTypeBadge
                      category={sItem.category}
                      isProtected={false}
                      path={sItem.path}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium text-white truncate">{sItem.name}</p>
                      <p className="text-[10.5px] text-[var(--text-muted)] truncate">
                        {sItem.categoryLabel}
                        {!sItem.isDir && ` · ${formatBytes(sItem.size)}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyShelf([sItem.path])}
                        title="复制此文件 (⌘V)"
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void openItem(sItem.path)}
                        title="打开"
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void revealInFinder(sItem.path)}
                        title="在访达中显示"
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void removeShelfItem(sItem.path).then((next) => setShelfItems(next))
                        }
                        title="移出中转篮"
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-[var(--accent-danger-bg)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : isZoneSwitching ? (
          <div className="space-y-2 px-1 pt-2 animate-item-in">
            <div className="flex items-center gap-2 px-2 pb-1 text-xs text-[var(--text-secondary)]">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-300" />
              <span>正在读取{currentZoneLabel}目录...</span>
            </div>
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 px-3 py-2.5 rounded-[13px] bg-white/[0.04] border border-white/[0.06] animate-pulse"
              >
                <div className="w-9 h-9 rounded-[9px] bg-white/[0.09] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-3/5 rounded bg-white/[0.10]" />
                  <div className="h-2.5 w-2/5 rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mx-1.5 p-4 rounded-[var(--radius-md)] bg-[var(--accent-danger-bg)] border border-[var(--accent-danger)]/35 text-xs text-red-100 space-y-2.5">
            <p className="leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void loadOverview(activeZone)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] bg-white/15 hover:bg-white/25 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重试读取
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="h-full min-h-44 flex flex-col items-center justify-center text-[var(--text-muted)] text-xs gap-3 px-6 text-center">
            {activeTab === 'protected' ? (
              <>
                <div className="w-11 h-11 rounded-2xl bg-[var(--accent-protect-bg)] border border-[var(--accent-protect-border)] flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-[var(--accent-protect)]" />
                </div>
                <p className="text-[var(--text-secondary)]">
                  {searchText ? '没有匹配的受保护项' : '还没有设置受保护的桌面项目'}
                </p>
                <button
                  type="button"
                  onClick={() => setShowProtectionModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white text-black text-xs font-semibold hover:bg-white/90 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  选择受保护文件
                </button>
              </>
            ) : (
              <>
                <div className="w-11 h-11 rounded-2xl bg-white/[0.08] border border-white/[0.14] flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-white/80" />
                </div>
                <p className="text-[var(--text-secondary)]">
                  {searchText
                    ? '没有匹配的文件'
                    : selectedCategory === 'today'
                      ? '今日暂无新下载文件'
                      : '当前目录很整洁，暂无待整理文件'}
                </p>
              </>
            )}
          </div>
        ) : (
          <div style={{ height: virtualMetrics.totalHeight, position: 'relative' }}>
            <div
              style={{
                transform: `translate3d(0, ${virtualMetrics.offsetY}px, 0)`,
                willChange: 'transform',
                gridTemplateColumns:
                  displayMode === 'grid' ? `repeat(${gridCols}, minmax(0, 1fr))` : undefined,
              }}
              className={
                displayMode === 'grid'
                  ? 'grid gap-2 pt-0.5 px-1'
                  : 'space-y-1'
              }
            >
              {visibleItems.map((item, localIdx) => {
                const realIdx = virtualMetrics.startIndex + localIdx;
                const isSelected = selectedPathSet.has(item.path);
                const isFocused = focusedIndex === realIdx;
                return displayMode === 'grid' ? (
                  <FileGridTile
                    key={item.path}
                    item={item}
                    idx={realIdx}
                    isSelected={isSelected}
                    isFocused={isFocused}
                    onSelectClick={handleRowSelectClick}
                    onOpen={handleOpenPath}
                    onReveal={handleRevealPath}
                    onQuickLook={setQuickLookItem}
                    onToggleProtect={handleToggleProtect}
                    onRequestTrash={handleRequestTrash}
                    onHoverChange={handleHoverChange}
                  />
                ) : (
                  <FileListRow
                    key={item.path}
                    item={item}
                    idx={realIdx}
                    isSelected={isSelected}
                    isFocused={isFocused}
                    onSelectClick={handleRowSelectClick}
                    onOpen={handleOpenPath}
                    onReveal={handleRevealPath}
                    onQuickLook={setQuickLookItem}
                    onToggleProtect={handleToggleProtect}
                    onRequestTrash={handleRequestTrash}
                    onHoverChange={handleHoverChange}
                  />
                );
              })}
            </div>
          </div>
        )}
        </div>
        {/* 静态底部渐隐叠层（不触发 WebKit 滚动层重绘） */}
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 h-7"
          style={{
            background:
              'linear-gradient(to bottom, transparent 0%, rgba(10, 12, 18, 0.72) 100%)',
          }}
        />
      </div>

      {/* 悬浮苹果液态玻璃底部操作坞（多选时动态变形为批量操作坞） */}
      <div className="px-3.5 pb-3.5 pt-1 shrink-0">
        {selectedPaths.length > 0 ? (
          <div className="apple-bottom-dock rounded-[14px] px-3 py-2 flex items-center justify-between gap-2 !border-sky-400/45 animate-item-in">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-sky-400 text-slate-950 text-[11px] font-bold flex items-center justify-center tabular-nums">
                {selectedPaths.length}
              </span>
              <span className="text-xs font-medium text-white">已选项目</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleBatchProtect()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] text-[11px] font-medium bg-[var(--accent-protect-bg)] text-[#fde68a] hover:bg-amber-400/25 transition-colors cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                批量保护
              </button>
              <button
                type="button"
                onClick={() => {
                  const set = new Set(selectedPaths);
                  setPendingBatchTrash(normalItems.filter((i) => set.has(i.path)));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] text-[11px] font-semibold bg-[#ff453a] hover:bg-[#ff3b30] text-white transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                批量删除
              </button>
              <button
                type="button"
                onClick={() => setSelectedPaths([])}
                className="p-1 rounded-[8px] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.12] cursor-pointer"
                title="取消多选 (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="apple-bottom-dock rounded-[14px] px-3 py-2 flex items-center justify-between gap-2">
            {/* 左侧：实时状态 / 悬停文件洞察（直写 DOM，0 React 重渲染） */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                ref={dockStatusDotRef}
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: '#30D158' }}
              />
              <span
                ref={dockStatusTextRef}
                className="text-[11px] text-[var(--text-secondary)] truncate"
              >
                Space 预览 · ⌘点击多选 · 拖入文件归类
              </span>
            </div>

            {/* 右侧：精致快捷操作胶囊组 */}
            <div className="flex items-center gap-1 shrink-0">
              {overview?.desktopPath && (
                <button
                  type="button"
                  onClick={() => void openItem(overview.desktopPath)}
                  title={activeZone === 'downloads' ? '在 Finder 中打开下载目录' : '在 Finder 中打开桌面'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[9px] text-[11px] font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.12] transition-colors duration-150 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{activeZone === 'downloads' ? '下载' : '桌面'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowProtectionModal(true)}
                title="管理受保护白名单"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[9px] text-[11px] font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.12] transition-colors duration-150 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-protect)]" />
                <span className="tabular-nums">{protectedItems.length}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleUndo()}
                disabled={!overview || overview.undoCount === 0}
                title={
                  overview && overview.undoCount > 0
                    ? `撤销上次整理（共 ${overview.undoCount} 条记录）`
                    : '暂无可撤销的整理记录'
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-[9px] text-[11px] font-medium transition-colors duration-150 ${
                  overview && overview.undoCount > 0
                    ? 'bg-white/[0.14] text-white hover:bg-white/[0.22] cursor-pointer'
                    : 'text-white/35 cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>撤销</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 极简 Toast 反馈（悬浮在底部操作坞上方） */}
      {toast && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-2 rounded-[var(--radius-full)] bg-white text-black text-xs font-semibold shadow-[0_8px_28px_rgba(0,0,0,0.45)] whitespace-nowrap">
          {toast}
        </div>
      )}
      </div>

      {/* 磁盘瘦身：重复文件查重与大文件排行弹窗 */}
      {showDiskCleanup && (
        <DiskCleanupModal
          zoneLabel={currentZoneLabel}
          loading={loadingDiskCleanup}
          insights={diskInsights}
          cleaning={cleaningDisk}
          onClose={() => setShowDiskCleanup(false)}
          onTrashPaths={handleTrashFromCleanup}
          onQuickLook={(item) => setQuickLookItem(item)}
        />
      )}

      {/* 整理预览弹窗 */}
      {preview && (
        <OrganizePreviewModal
          preview={preview}
          loading={organizing}
          onConfirm={() => void handleConfirmOrganize()}
          onCancel={() => setPreview(null)}
        />
      )}

      {/* 移至废纸篓二次确认弹窗 */}
      {pendingTrashItem && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 rounded-[var(--radius-lg)]">
          <div className="w-full max-w-[310px] apple-glass-modal rounded-[var(--radius-lg)] overflow-hidden text-[var(--text-primary)]">
            <div className="px-5 py-4 flex items-start gap-3">
              <div className="w-8 h-8 rounded-[10px] bg-[var(--accent-danger-bg)] flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4 text-[var(--accent-danger)]" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h3 className="text-[13px] font-semibold">移至废纸篓？</h3>
                <p className="text-xs text-[var(--text-secondary)] break-all leading-relaxed">
                  确定将{pendingTrashItem.isDir ? '文件夹' : '文件'}{' '}
                  <span className="text-white font-medium">「{pendingTrashItem.name}」</span>{' '}
                  移至系统废纸篓吗？
                </p>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingTrashItem(null)}
                disabled={trashing}
                className="px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmTrash()}
                disabled={trashing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold bg-[#ff453a] hover:bg-[#ff3b30] disabled:opacity-40 text-white transition-colors duration-150 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {trashing ? '处理中...' : '移至废纸篓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 批量移至废纸篓二次确认弹窗 */}
      {pendingBatchTrash.length > 0 && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 rounded-[var(--radius-lg)]">
          <div className="w-full max-w-[320px] apple-glass-modal rounded-[var(--radius-lg)] overflow-hidden text-[var(--text-primary)] animate-item-in">
            <div className="px-5 py-4 flex items-start gap-3">
              <div className="w-8 h-8 rounded-[10px] bg-[var(--accent-danger-bg)] flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4 text-[var(--accent-danger)]" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h3 className="text-[13px] font-semibold">
                  批量移至废纸篓 ({pendingBatchTrash.length} 项)？
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  确定将已选的 {pendingBatchTrash.length} 个桌面项目移至系统废纸篓吗？受保护项将自动跳过。
                </p>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-[var(--border-hairline)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingBatchTrash([])}
                disabled={trashing}
                className="px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBatchTrash()}
                disabled={trashing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold bg-[#ff453a] hover:bg-[#ff3b30] disabled:opacity-40 text-white transition-colors duration-150 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {trashing ? '处理中...' : `确认删除 (${pendingBatchTrash.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Apple QuickLook 风格快速大图预览弹窗 */}
      {quickLookItem && (
        <QuickLookModal
          item={quickLookItem}
          onClose={() => setQuickLookItem(null)}
          onOpen={(it) => void openItem(it.path)}
          onReveal={(it) => void revealInFinder(it.path)}
          onToggleProtect={(it) => void handleToggleProtect(it)}
          onRequestTrash={handleRequestTrash}
        />
      )}

      {/* 仅在点击「添加受保护 / 管理白名单」时才进入选择受保护文件视图 */}
      {overview && showProtectionModal && (
        <ProtectionSetupView
          items={overview.items}
          config={overview.config}
          saving={savingProtection}
          onSave={(cfg) => void handleSaveProtection(cfg)}
          onCancel={() => setShowProtectionModal(false)}
        />
      )}
    </div>
  );
};
