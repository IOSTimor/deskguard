import React, { useEffect, useState } from 'react';
import { getImageThumbnail } from '../api/desktop';

interface FileTypeBadgeProps {
  category: string;
  isProtected?: boolean;
  path?: string;
  extension?: string;
  size?: 'sm' | 'lg';
}

const PREVIEWABLE_IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'heic',
  'bmp',
  'tiff',
  'tif',
  'pdf',
  'mp4',
  'mov',
  'm4v',
  'mkv',
  'avi',
  'docx',
  'pptx',
  'xlsx',
  'pages',
  'key',
  'numbers',
]);

export function isPreviewableImage(extension?: string): boolean {
  if (!extension) return false;
  return PREVIEWABLE_IMAGE_EXTS.has(extension.toLowerCase());
}

const BAR_COLORS: Record<string, string> = {
  folders: '#5AC8FA',
  screenshots: '#32ADE6',
  images: '#FF6482',
  documents: '#7B8AF8',
  archives: '#FFB340',
  installers: '#BF5AF2',
  media: '#FF453A',
  code: '#30D158',
  others: '#98989D',
};

export function getCategoryBarColor(category: string): string {
  return BAR_COLORS[category] ?? BAR_COLORS.others;
}

/**
 * 苹果级 3D 立体实心文件图标（取代空心线框），带顶部漫反射高光与精致层次
 */
export const FileTypeBadge: React.FC<FileTypeBadgeProps> = ({
  category,
  isProtected,
  path,
  extension,
  size = 'sm',
}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const canThumb = Boolean(path && isPreviewableImage(extension));

  useEffect(() => {
    let active = true;
    if (!canThumb || !path) {
      setThumbUrl(null);
      return;
    }
    void getImageThumbnail(path, size === 'lg' ? 240 : 96).then((url) => {
      if (active && url) {
        setThumbUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [canThumb, path, size]);

  const dimClass = size === 'lg' ? 'w-14 h-14' : 'w-9 h-9';
  const radiusClass = size === 'lg' ? 'rounded-[13px]' : 'rounded-[9px]';
  const renderSculptedIcon = () => {
    switch (category) {
      case 'folders':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="macFolderBack" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#66C7FF" />
                <stop offset="100%" stopColor="#2684E8" />
              </linearGradient>
              <linearGradient id="macFolderFront" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8FD8FF" />
                <stop offset="30%" stopColor="#52B6FF" />
                <stop offset="100%" stopColor="#217CE0" />
              </linearGradient>
            </defs>
            <path
              d="M4 10.5C4 8.57 5.57 7 7.5 7H13.4C14.35 7 15.25 7.42 15.86 8.15L17.4 10H28.5C30.43 10 32 11.57 32 13.5V26.5C32 28.43 30.43 30 28.5 30H7.5C5.57 30 4 28.43 4 26.5V10.5Z"
              fill="url(#macFolderBack)"
            />
            <rect x="4" y="12" width="28" height="18" rx="3.5" fill="url(#macFolderFront)" />
            <path d="M5.5 13H30.5" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" strokeLinecap="round" />
          </svg>
        );

      case 'documents':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="docSheet" x1="0" y1="0" x2="0.4" y2="1">
                <stop offset="0%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            <path
              d="M8 6.5C8 5.12 9.12 4 10.5 4H21.2L28 10.8V29.5C28 30.88 26.88 32 25.5 32H10.5C9.12 32 8 30.88 8 29.5V6.5Z"
              fill="url(#docSheet)"
            />
            <path d="M21 4V10C21 10.55 21.45 11 22 11H28L21 4Z" fill="#94A3B8" opacity="0.65" />
            <rect x="12" y="15" width="12" height="2" rx="1" fill="#6366F1" opacity="0.85" />
            <rect x="12" y="19.5" width="10" height="1.8" rx="0.9" fill="#64748B" opacity="0.55" />
            <rect x="12" y="23.8" width="7.5" height="1.8" rx="0.9" fill="#64748B" opacity="0.45" />
          </svg>
        );

      case 'images':
      case 'screenshots':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="imgFrame" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={category === 'screenshots' ? '#38BDF8' : '#FB7185'} />
                <stop offset="100%" stopColor={category === 'screenshots' ? '#0284C7' : '#E11D48'} />
              </linearGradient>
            </defs>
            <rect x="4" y="6" width="28" height="24" rx="5.5" fill="url(#imgFrame)" />
            <rect x="4.5" y="6.5" width="27" height="23" rx="5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" />
            <circle cx="12.5" cy="13.5" r="2.6" fill="#FFFFFF" opacity="0.9" />
            <path d="M7.5 26L15 18.2L20.2 23.2L23.8 19.6L28.5 26H7.5Z" fill="#FFFFFF" opacity="0.85" />
          </svg>
        );

      case 'archives':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="zipBox" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FCD34D" />
                <stop offset="100%" stopColor="#D97706" />
              </linearGradient>
            </defs>
            <rect x="5" y="5" width="26" height="26" rx="6" fill="url(#zipBox)" />
            <rect x="5.5" y="5.5" width="25" height="25" rx="5.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.38" />
            <rect x="16" y="5" width="4" height="26" fill="#78350F" opacity="0.22" />
            <rect x="15.5" y="10" width="5" height="2.2" rx="1" fill="#FFFBEB" />
            <rect x="15.5" y="14.5" width="5" height="2.2" rx="1" fill="#FFFBEB" />
            <rect x="14.5" y="19.5" width="7" height="5.5" rx="1.8" fill="#FFFBEB" />
          </svg>
        );

      case 'media':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="mediaTile" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FF6B6B" />
                <stop offset="100%" stopColor="#C81E45" />
              </linearGradient>
            </defs>
            <rect x="4" y="6" width="28" height="24" rx="6" fill="url(#mediaTile)" />
            <rect x="4.5" y="6.5" width="27" height="23" rx="5.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" />
            <path d="M15 12.8L24.2 18L15 23.2V12.8Z" fill="#FFFFFF" />
          </svg>
        );

      case 'code':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="codeTile" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#34D399" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
            </defs>
            <rect x="5" y="5" width="26" height="26" rx="6" fill="url(#codeTile)" />
            <rect x="5.5" y="5.5" width="25" height="25" rx="5.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" />
            <path d="M14.5 13.5L10.5 18L14.5 22.5M21.5 13.5L25.5 18L21.5 22.5M19.2 12.5L16.8 23.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>
        );

      case 'installers':
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="pkgTile" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#C084FC" />
                <stop offset="100%" stopColor="#7C3AED" />
              </linearGradient>
            </defs>
            <rect x="5" y="5" width="26" height="26" rx="6" fill="url(#pkgTile)" />
            <rect x="5.5" y="5.5" width="25" height="25" rx="5.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.34" />
            <path d="M18 10L25 14V22L18 26L11 22V14L18 10Z" fill="#FFFFFF" opacity="0.92" />
            <path d="M18 18V26M18 18L25 14M18 18L11 14" stroke="#7C3AED" strokeWidth="1.4" opacity="0.55" />
          </svg>
        );

      default:
        return (
          <svg viewBox="0 0 36 36" className="w-9 h-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <defs>
              <linearGradient id="otherTile" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#475569" />
              </linearGradient>
            </defs>
            <path
              d="M8 6.5C8 5.12 9.12 4 10.5 4H21.2L28 10.8V29.5C28 30.88 26.88 32 25.5 32H10.5C9.12 32 8 30.88 8 29.5V6.5Z"
              fill="url(#otherTile)"
            />
            <path d="M21 4V10C21 10.55 21.45 11 22 11H28L21 4Z" fill="#E2E8F0" opacity="0.45" />
          </svg>
        );
    }
  };

  return (
    <div className={`relative ${dimClass} flex items-center justify-center shrink-0`}>
      {thumbUrl ? (
        <div
          className={`${dimClass} ${radiusClass} overflow-hidden border border-white/25 bg-black/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(0,0,0,0.4)]`}
        >
          <img
            src={thumbUrl}
            alt=""
            className="w-full h-full object-cover"
            loading="lazy"
          />
        </div>
      ) : (
        <div className={size === 'lg' ? 'scale-[1.35]' : ''}>{renderSculptedIcon()}</div>
      )}
      {isProtected && (
        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#F5B841] ring-2 ring-[#12141B] shadow-sm" />
      )}
    </div>
  );
};
