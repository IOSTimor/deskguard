import React, { useMemo, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Check,
  File,
  Folder,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../api/desktop';
import type { AppConfig, DesktopItem } from '../types';

interface ProtectionSetupViewProps {
  items: DesktopItem[];
  config: AppConfig;
  saving: boolean;
  onSave: (nextConfig: AppConfig) => void;
  onCancel: () => void;
}

export const ProtectionSetupView: React.FC<ProtectionSetupViewProps> = ({
  items,
  config,
  saving,
  onSave,
  onCancel,
}) => {
  const [selectedNames, setSelectedNames] = useState<string[]>(config.protectedNames);
  const [patterns, setPatterns] = useState<string[]>(config.protectedPatterns);
  const [patternInput, setPatternInput] = useState<string>('');
  const [search, setSearch] = useState<string>('');

  // 文件夹置顶，方便快速勾选重要目录
  const sortedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...items]
      .filter((item) => !q || item.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
  }, [items, search]);

  const folderNames = useMemo(
    () => items.filter((i) => i.isDir).map((i) => i.name),
    [items]
  );

  const isSelected = (name: string) =>
    selectedNames.some((n) => n.toLowerCase() === name.toLowerCase());

  const toggleName = (name: string) => {
    if (isSelected(name)) {
      setSelectedNames((prev) => prev.filter((n) => n.toLowerCase() !== name.toLowerCase()));
    } else {
      setSelectedNames((prev) => [...prev, name]);
    }
  };

  const handleProtectAllFolders = () => {
    setSelectedNames((prev) => {
      const merged = new Set(prev);
      folderNames.forEach((name) => merged.add(name));
      return Array.from(merged);
    });
  };

  const handleAddPattern = () => {
    const val = patternInput.trim();
    if (!val) return;
    if (!patterns.some((p) => p.toLowerCase() === val.toLowerCase())) {
      setPatterns((prev) => [...prev, val]);
    }
    setPatternInput('');
  };

  const handleRemovePattern = (target: string) => {
    setPatterns((prev) => prev.filter((p) => p !== target));
  };

  const handleConfirm = () => {
    onSave({
      ...config,
      protectedNames: selectedNames,
      protectedPatterns: patterns,
      setupCompleted: true,
    });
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

  return (
    <div className="absolute inset-0 z-30 flex flex-col rounded-[var(--radius-lg)] apple-glass-modal text-[var(--text-primary)] overflow-hidden">
      {/* 顶部标题（支持拖动窗口） */}
      <div
        data-tauri-drag-region
        onPointerDown={(e) => void handleHeaderDrag(e)}
        className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between cursor-grab active:cursor-grabbing"
      >
        <div className="pointer-events-none">
          <h2 className="text-[14px] font-semibold tracking-tight leading-tight">
            选择受保护项
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">
            受保护的文件与文件夹将禁止整理、拖放移动和删除
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="关闭"
          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 关键词/后缀保护规则 */}
      <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--text-secondary)]">关键词或后缀规则</span>
          <span className="text-[11px] text-[var(--text-muted)]">例：重要、.app</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={patternInput}
            onChange={(e) => setPatternInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddPattern();
              }
            }}
            placeholder="输入关键词或后缀后回车添加"
            className="flex-1 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)] transition-colors duration-150"
          />
          <button
            type="button"
            onClick={handleAddPattern}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            添加
          </button>
        </div>

        {patterns.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {patterns.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-full)] bg-[var(--accent-protect-bg)] border border-[var(--accent-protect-border)] text-[11px] text-[#fde68a]"
              >
                <Lock className="w-2.5 h-2.5" />
                {p}
                <button
                  type="button"
                  onClick={() => handleRemovePattern(p)}
                  aria-label={`移除规则 ${p}`}
                  className="hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 桌面文件勾选区 */}
      <div className="px-5 pt-3.5 pb-2.5 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="筛选当前桌面文件或文件夹..."
            className="w-full pl-8.5 pr-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)] transition-colors duration-150"
          />
        </div>
        {folderNames.length > 0 && (
          <button
            type="button"
            onClick={handleProtectAllFolders}
            className="px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors duration-150 cursor-pointer"
          >
            全选文件夹 ({folderNames.length})
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar px-3.5 pb-3 space-y-1">
        {sortedItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            {search ? '没有匹配的桌面项目' : '当前桌面暂无文件或文件夹'}
          </div>
        ) : (
          sortedItems.map((item) => {
            const checked = isSelected(item.name);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => toggleName(item.name)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-[var(--radius-md)] border text-left transition-colors duration-150 cursor-pointer ${
                  checked
                    ? 'bg-[var(--accent-protect-bg)] border-[var(--accent-protect-border)] text-[var(--text-primary)]'
                    : 'bg-transparent hover:bg-[var(--bg-hover)] border-transparent text-[var(--text-primary)]'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 border transition-colors ${
                    checked
                      ? 'bg-[var(--accent-protect)] border-[var(--accent-protect)] text-black'
                      : 'border-white/30 bg-transparent'
                  }`}
                >
                  {checked && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
                {item.isDir ? (
                  <Folder className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                ) : (
                  <File className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium truncate leading-snug">{item.name}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {item.isDir ? '文件夹' : item.categoryLabel}
                  </p>
                </div>
                {checked && (
                  <Lock className="w-3.5 h-3.5 text-[var(--accent-protect)] shrink-0" />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* 底部操作栏 */}
      <div className="px-5 py-3.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--text-muted)]">
          已选 {selectedNames.length} 项 · {patterns.length} 条规则
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-3.5 py-2 rounded-[var(--radius-md)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold bg-white text-black hover:bg-white/90 disabled:bg-white/10 disabled:text-white/50 transition-colors duration-150 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存白名单'}
          </button>
        </div>
      </div>
    </div>
  );
};
