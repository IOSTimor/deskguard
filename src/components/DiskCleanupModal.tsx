import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FolderOpen,
  HardDrive,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatBytes, formatRelativeTime, openItem, revealInFinder } from '../api/desktop';
import type { DesktopItem, DiskInsights } from '../types';
import { FileTypeBadge } from './FileTypeBadge';

interface DiskCleanupModalProps {
  zoneLabel: string;
  loading: boolean;
  insights: DiskInsights | null;
  cleaning: boolean;
  onClose: () => void;
  onTrashPaths: (paths: string[]) => Promise<void>;
  onQuickLook: (item: DesktopItem) => void;
}

export const DiskCleanupModal: React.FC<DiskCleanupModalProps> = ({
  zoneLabel,
  loading,
  insights,
  cleaning,
  onClose,
  onTrashPaths,
  onQuickLook,
}) => {
  const [tab, setTab] = useState<'duplicates' | 'largest'>('duplicates');
  const [selectedDupPaths, setSelectedDupPaths] = useState<string[]>([]);

  // 默认勾选每组重复文件中除“最新一份”之外的未受保护副本
  useEffect(() => {
    if (!insights) {
      setSelectedDupPaths([]);
      return;
    }
    const defaults: string[] = [];
    for (const group of insights.duplicateGroups) {
      group.items.slice(1).forEach((item) => {
        if (!item.isProtected) {
          defaults.push(item.path);
        }
      });
    }
    setSelectedDupPaths(defaults);
    if (insights.duplicateGroups.length === 0 && insights.largestFiles.length > 0) {
      setTab('largest');
    }
  }, [insights]);

  const selectedSet = useMemo(() => new Set(selectedDupPaths), [selectedDupPaths]);

  const selectedBytes = useMemo(() => {
    if (!insights) return 0;
    let total = 0;
    for (const group of insights.duplicateGroups) {
      for (const item of group.items) {
        if (selectedSet.has(item.path)) {
          total += item.size;
        }
      }
    }
    return total;
  }, [insights, selectedSet]);

  const maxLargeSize = useMemo(() => {
    if (!insights || insights.largestFiles.length === 0) return 1;
    return Math.max(insights.largestFiles[0].size, 1);
  }, [insights]);

  const toggleDupPath = (item: DesktopItem) => {
    if (item.isProtected) return;
    setSelectedDupPaths((prev) =>
      prev.includes(item.path) ? prev.filter((p) => p !== item.path) : [...prev, item.path]
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4">
      <div className="w-full max-w-[540px] max-h-[84vh] flex flex-col rounded-[var(--radius-lg)] apple-glass-modal overflow-hidden">
        {/* 头部 */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-400/15 border border-sky-300/30 flex items-center justify-center">
              <HardDrive className="w-4 h-4 text-sky-300" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-white">
                {zoneLabel} · 磁盘瘦身与查重
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                按精确字节与双哈希内容比对，移至废纸篓可随时还原
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 切换标签 */}
        <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)]">
          <div className="inline-flex p-0.5 rounded-xl bg-white/[0.06] border border-white/10">
            <button
              type="button"
              onClick={() => setTab('duplicates')}
              className={`px-3 py-1.5 rounded-[10px] text-[12px] font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                tab === 'duplicates'
                  ? 'bg-white/16 text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
              重复文件
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/10 tabular-nums">
                {insights?.totalDuplicateFiles ?? 0}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('largest')}
              className={`px-3 py-1.5 rounded-[10px] text-[12px] font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                tab === 'largest'
                  ? 'bg-white/16 text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              大文件 Top 20
            </button>
          </div>

          {insights && insights.totalReclaimableBytes > 0 && (
            <span className="text-[11px] text-amber-300 font-medium tabular-nums">
              重复可释放 {formatBytes(insights.totalReclaimableBytes)}
            </span>
          )}
        </div>

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-sky-300" />
              <p className="text-[12px]">正在比对文件内容指纹与体积排行...</p>
            </div>
          ) : tab === 'duplicates' ? (
            !insights || insights.duplicateGroups.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <div className="w-11 h-11 mx-auto rounded-2xl bg-emerald-400/15 border border-emerald-300/30 flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-emerald-300" />
                </div>
                <p className="text-[13px] font-medium text-white">未发现重复文件</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  当前「{zoneLabel}」目录非常清爽，可切换到「大文件 Top 20」查看体积排行
                </p>
              </div>
            ) : (
              insights.duplicateGroups.map((group, gIdx) => (
                <div
                  key={group.fingerprint}
                  className="rounded-xl bg-white/[0.045] border border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-white/85">
                      重复组 #{gIdx + 1} · {group.items.length} 份完全相同
                    </span>
                    <span className="text-amber-300 tabular-nums">
                      单份 {formatBytes(group.size)} · 可省 {formatBytes(group.reclaimableBytes)}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((item, idx) => {
                      const isChecked = selectedSet.has(item.path);
                      const isRecommendedKeep = idx === 0;
                      return (
                        <div
                          key={item.path}
                          onClick={() => toggleDupPath(item)}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border transition-colors ${
                            item.isProtected
                              ? 'bg-amber-400/5 border-amber-400/20 opacity-80'
                              : isChecked
                                ? 'bg-red-500/12 border-red-400/35 cursor-pointer'
                                : 'bg-white/[0.03] border-white/8 hover:bg-white/[0.06] cursor-pointer'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                              item.isProtected
                                ? 'border-amber-400/50 bg-amber-400/15 text-amber-300'
                                : isChecked
                                  ? 'border-red-400 bg-red-500/80 text-white'
                                  : 'border-white/25'
                            }`}
                          >
                            {item.isProtected ? (
                              <Lock className="w-2.5 h-2.5" />
                            ) : isChecked ? (
                              <Check className="w-2.5 h-2.5" />
                            ) : null}
                          </div>
                          <FileTypeBadge
                            category={item.category}
                            isProtected={item.isProtected}
                            path={item.path}
                            extension={item.extension}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12px] text-white/95 truncate">{item.name}</span>
                              {isRecommendedKeep && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-400/18 text-emerald-300 border border-emerald-400/30">
                                  最新·建议保留
                                </span>
                              )}
                              {item.isProtected && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] bg-amber-400/18 text-amber-300">
                                  受保护
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-[var(--text-muted)]">
                              {formatRelativeTime(item.modifiedAt)} · {formatBytes(item.size)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onQuickLook(item);
                            }}
                            title="预览"
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )
          ) : !insights || insights.largestFiles.length === 0 ? (
            <div className="py-14 text-center text-[12px] text-[var(--text-muted)]">
              当前目录暂无可统计的文件
            </div>
          ) : (
            <div className="space-y-1.5">
              {insights.largestFiles.map((item, idx) => {
                const ratio = Math.max(4, Math.round((item.size / maxLargeSize) * 100));
                return (
                  <div
                    key={item.path}
                    className="group relative rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2.5 overflow-hidden"
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-gradient-to-r from-sky-400/14 via-violet-400/10 to-transparent pointer-events-none"
                      style={{ width: `${ratio}%` }}
                    />
                    <div className="relative flex items-center gap-2.5">
                      <span className="w-5 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums text-center">
                        {idx + 1}
                      </span>
                      <FileTypeBadge
                        category={item.category}
                        isProtected={item.isProtected}
                        path={item.path}
                        extension={item.extension}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-medium text-white/95 truncate">
                          {item.name}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-muted)]">
                          {item.categoryLabel} · {formatRelativeTime(item.modifiedAt)}
                        </p>
                      </div>
                      <span className="text-[12px] font-semibold text-sky-200 tabular-nums shrink-0">
                        {formatBytes(item.size)}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onQuickLook(item)}
                          title="预览"
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openItem(item.path)}
                          onDoubleClick={() => void revealInFinder(item.path)}
                          title="在访达中显示"
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                        {!item.isProtected && (
                          <button
                            type="button"
                            disabled={cleaning}
                            onClick={() => void onTrashPaths([item.path])}
                            title="移至废纸篓"
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-danger)] hover:bg-[var(--accent-danger-bg)] cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部操作栏（重复文件一键清理） */}
        {tab === 'duplicates' && insights && insights.duplicateGroups.length > 0 && (
          <div className="px-4 py-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <span className="text-[11.5px] text-[var(--text-secondary)]">
              已选 <strong className="text-white tabular-nums">{selectedDupPaths.length}</strong> 项重复副本
              {selectedBytes > 0 && (
                <>
                  ，预计释放 <strong className="text-amber-300 tabular-nums">{formatBytes(selectedBytes)}</strong>
                </>
              )}
            </span>
            <button
              type="button"
              disabled={cleaning || selectedDupPaths.length === 0}
              onClick={() => void onTrashPaths(selectedDupPaths)}
              className="px-3.5 py-1.5 rounded-full bg-[var(--accent-danger)] text-white text-[12px] font-semibold hover:brightness-110 transition cursor-pointer disabled:opacity-40 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {cleaning ? '清理中...' : '清理选中重复项'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
