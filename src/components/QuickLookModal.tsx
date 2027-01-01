import React, { useEffect, useState } from 'react';
import { ExternalLink, FolderOpen, Lock, LockOpen, Trash2, X } from 'lucide-react';
import { formatBytes, formatRelativeTime, getImageThumbnail } from '../api/desktop';
import type { DesktopItem } from '../types';
import { FileTypeBadge, isPreviewableImage } from './FileTypeBadge';

interface QuickLookModalProps {
  item: DesktopItem;
  onClose: () => void;
  onOpen: (item: DesktopItem) => void;
  onReveal: (item: DesktopItem) => void;
  onToggleProtect: (item: DesktopItem) => void;
  onRequestTrash: (item: DesktopItem) => void;
}

export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  item,
  onClose,
  onOpen,
  onReveal,
  onToggleProtect,
  onRequestTrash,
}) => {
  const [largePreview, setLargePreview] = useState<string | null>(null);
  const isImg = !item.isDir && isPreviewableImage(item.extension);

  useEffect(() => {
    let active = true;
    if (!isImg) {
      setLargePreview(null);
      return;
    }
    void getImageThumbnail(item.path, 760).then((url) => {
      if (active) setLargePreview(url);
    });
    return () => {
      active = false;
    };
  }, [item.path, isImg]);

  return (
    <div
      onClick={onClose}
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 rounded-[var(--radius-lg)]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] apple-glass-modal rounded-[18px] overflow-hidden text-[var(--text-primary)] animate-item-in"
      >
        {/* 顶部标题 */}
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold truncate" title={item.name}>
              {item.name}
            </p>
            <p className="text-[10px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              {item.isDir ? '文件夹' : `${item.categoryLabel} · ${formatBytes(item.size)}`} ·{' '}
              {formatRelativeTime(item.modifiedAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭快速预览"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-white hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主预览舞台 */}
        <div className="p-4 flex items-center justify-center bg-black/25 min-h-[190px] max-h-[260px]">
          {largePreview ? (
            <img
              src={largePreview}
              alt={item.name}
              className="max-h-[228px] max-w-full rounded-[12px] object-contain border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 py-4">
              <FileTypeBadge
                category={item.category}
                isProtected={item.isProtected}
                path={item.path}
                extension={item.extension}
                size="lg"
              />
              <span className="text-[11px] text-[var(--text-muted)] max-w-[280px] truncate">
                {item.path}
              </span>
            </div>
          )}
        </div>

        {/* 快捷操作栏 */}
        <div className="px-4 py-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-white text-black text-xs font-semibold hover:bg-white/90 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              打开
            </button>
            <button
              type="button"
              onClick={() => onReveal(item)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white/90 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Finder
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onToggleProtect(item);
                onClose();
              }}
              title={item.isProtected ? '解除保护' : '设为受保护'}
              className="p-1.5 rounded-[9px] text-[var(--accent-protect)] hover:bg-[var(--accent-protect-bg)] transition-colors cursor-pointer"
            >
              {item.isProtected ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </button>
            {!item.isProtected && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestTrash(item);
                }}
                title="移至废纸篓"
                className="p-1.5 rounded-[9px] text-[var(--accent-danger)] hover:bg-[var(--accent-danger-bg)] transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
