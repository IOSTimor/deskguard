import React from 'react';
import { ArrowRight, Check, FolderOutput, X } from 'lucide-react';
import type { OrganizePreview } from '../types';

interface OrganizePreviewModalProps {
  preview: OrganizePreview;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const OrganizePreviewModal: React.FC<OrganizePreviewModalProps> = ({
  preview,
  loading,
  onConfirm,
  onCancel,
}) => {
  const grouped = preview.moves.reduce<Record<string, typeof preview.moves>>((acc, item) => {
    if (!acc[item.categoryLabel]) {
      acc[item.categoryLabel] = [];
    }
    acc[item.categoryLabel].push(item);
    return acc;
  }, {});

  const groupEntries = Object.entries(grouped);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4 rounded-[var(--radius-lg)]">
      <div className="w-full max-h-[86%] flex flex-col apple-glass-modal rounded-[var(--radius-lg)] overflow-hidden text-[var(--text-primary)]">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <FolderOutput className="w-4 h-4 text-[var(--text-secondary)]" />
            <h3 className="text-[13px] font-semibold tracking-tight">整理预览</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="关闭预览"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-1 text-xs">
          <p className="truncate text-[var(--text-secondary)]">
            归档至 <span className="text-[var(--text-primary)] font-medium">{preview.targetRoot}</span>
          </p>
          <p className="text-[var(--text-muted)]">
            将移动 <span className="text-[var(--text-primary)] font-semibold">{preview.moves.length}</span> 项
            {preview.skippedCount > 0 ? ` · 跳过 ${preview.skippedCount} 项（受保护或未启用规则）` : ''}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 space-y-2.5">
          {groupEntries.length === 0 ? (
            <div className="py-12 text-center text-[var(--text-muted)] text-xs">
              当前没有符合整理规则的桌面文件
            </div>
          ) : (
            groupEntries.map(([label, moves]) => (
              <div
                key={label}
                className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">{label}</span>
                  <span className="text-[var(--text-muted)]">{moves.length}</span>
                </div>
                <div className="space-y-1.5">
                  {moves.map((mv) => (
                    <div
                      key={mv.from}
                      className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]"
                    >
                      <span className="truncate flex-1" title={mv.fileName}>
                        {mv.fileName}
                      </span>
                      <ArrowRight className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
                      <span className="text-[var(--text-muted)] shrink-0">{mv.categoryLabel}/</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-3.5 py-2 rounded-[var(--radius-md)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading || preview.moves.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold bg-white text-black hover:bg-white/90 disabled:bg-white/10 disabled:text-white/50 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
          >
            <Check className="w-3.5 h-3.5" />
            {loading ? '整理中...' : `确认整理 (${preview.moves.length})`}
          </button>
        </div>
      </div>
    </div>
  );
};
