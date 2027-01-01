import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  addShelfItems,
  isTauriRuntime,
  onDesktopUpdated,
  organizeDroppedFiles,
  scanDesktop,
  showOrbContextMenu,
  togglePanel,
} from '../api/desktop';
import { PuppyOrb3D, type PuppyGlidePose, type PuppyMood } from './PuppyOrb3D';
import { playCharmingPuppyBark } from '../utils/puppyBark';
import type { FileZone, OrbDropMode } from '../types';

interface OrbGlidePayload {
  state: 'idle' | 'flying' | 'docked';
  roll: number;
  rotateX: number;
  rotateY: number;
  lift: number;
}

interface OrbScopeSyncPayload {
  zone: FileZone;
  tab: 'normal' | 'protected';
  count: number;
}

interface FloatingOrbProps {
  /** 浏览器预览模式下用于切换面板显隐 */
  onPreviewClick?: () => void;
}

export const FloatingOrb: React.FC<FloatingOrbProps> = ({ onPreviewClick }) => {
  const [itemCount, setItemCount] = useState<number>(0);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [dropFeedback, setDropFeedback] = useState<string | null>(null);
  const [motionState, setMotionState] = useState<'idle' | 'flying' | 'docked'>('idle');
  const [glidePose, setGlidePose] = useState<PuppyGlidePose | null>(null);
  const [dropMode, setDropMode] = useState<OrbDropMode>('organize');

  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef<boolean>(false);
  const lastDragAtRef = useRef<number>(0);
  const clickTimestampsRef = useRef<number[]>([]);
  const feedbackTimerRef = useRef<number | null>(null);
  const dockTimerRef = useRef<number | null>(null);
  const dropModeRef = useRef<OrbDropMode>('organize');
  const activeScopeRef = useRef<{ zone: FileZone; tab: 'normal' | 'protected' }>({
    zone: 'desktop',
    tab: 'normal',
  });

  const refreshCount = async () => {
    try {
      const { zone, tab } = activeScopeRef.current;
      const overview = await scanDesktop(zone);
      const nextMode: OrbDropMode = overview.config.orbDropMode === 'shelf' ? 'shelf' : 'organize';
      dropModeRef.current = nextMode;
      setDropMode(nextMode);
      if (tab === 'protected') {
        setItemCount(overview.items.filter((i) => i.isProtected).length);
      } else if (zone === 'downloads') {
        setItemCount(overview.downloadsCount);
      } else if (zone.startsWith('custom:')) {
        setItemCount(overview.items.length);
      } else {
        setItemCount(overview.desktopCount);
      }
    } catch {
      // 忽略首次未授权或读取失败，点击面板时会提示
    }
  };

  const showFeedback = (text: string) => {
    setDropFeedback(text);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setDropFeedback(null);
    }, 1800);
  };

  useEffect(() => {
    void refreshCount();
    const interval = window.setInterval(() => {
      void refreshCount();
    }, 10000);

    let unlistenUpdate: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;
    let unlistenMotion: (() => void) | null = null;
    let unlistenCelebrate: (() => void) | null = null;
    let unlistenScopeSync: (() => void) | null = null;
    let unlistenDropMode: (() => void) | null = null;

    void onDesktopUpdated(() => {
      void refreshCount();
    }).then((fn) => {
      unlistenUpdate = fn;
    });

    if (isTauriRuntime()) {
      void listen<string>('orb-drop-mode-changed', (event) => {
        const nextMode: OrbDropMode = event.payload === 'shelf' ? 'shelf' : 'organize';
        dropModeRef.current = nextMode;
        setDropMode(nextMode);
        showFeedback(nextMode === 'shelf' ? '中转篮' : '归类');
      }).then((fn) => {
        unlistenDropMode = fn;
      });
      void listen<OrbScopeSyncPayload>('orb-scope-sync', (event) => {
        activeScopeRef.current = { zone: event.payload.zone, tab: event.payload.tab };
        setItemCount(event.payload.count);
      }).then((fn) => {
        unlistenScopeSync = fn;
      });

      void listen<number>('organize-celebrate', (event) => {
        const moved = event.payload;
        if (moved > 0) {
          showFeedback(`+${moved}`);
          void refreshCount();
        }
      }).then((fn) => {
        unlistenCelebrate = fn;
      });

      void listen<OrbGlidePayload>('orb-glide', (event) => {
        const { state: next, roll, rotateX, rotateY, lift } = event.payload;
        if (next === 'flying') {
          if (dockTimerRef.current) window.clearTimeout(dockTimerRef.current);
          setMotionState('flying');
          setGlidePose({ roll, rotateX, rotateY, lift });
        } else if (next === 'docked') {
          setMotionState('docked');
          setGlidePose(null);
          if (dockTimerRef.current) window.clearTimeout(dockTimerRef.current);
          dockTimerRef.current = window.setTimeout(() => {
            setMotionState('idle');
          }, 320);
        } else {
          setMotionState('idle');
          setGlidePose(null);
        }
      }).then((fn) => {
        unlistenMotion = fn;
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
                if (dropModeRef.current === 'shelf') {
                  await addShelfItems(payload.paths);
                  showFeedback(`+${payload.paths.length}衔`);
                } else {
                  const res = await organizeDroppedFiles(payload.paths);
                  if (res.movedCount > 0) {
                    showFeedback(`+${res.movedCount}`);
                  } else {
                    showFeedback('已跳过');
                  }
                  void refreshCount();
                }
              } catch {
                showFeedback('失败');
              }
            }
          }
        })
        .then((fn) => {
          unlistenDrop = fn;
        });
    }

    return () => {
      window.clearInterval(interval);
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (dockTimerRef.current) {
        window.clearTimeout(dockTimerRef.current);
      }
      unlistenUpdate?.();
      unlistenDrop?.();
      unlistenMotion?.();
      unlistenCelebrate?.();
      unlistenScopeSync?.();
      unlistenDropMode?.();
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    didDragRef.current = false;
  };

  const handlePointerMove = async (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pointerStartRef.current || didDragRef.current) return;
    if ((e.buttons & 1) === 0) {
      pointerStartRef.current = null;
      return;
    }

    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    if (Math.hypot(dx, dy) >= 8) {
      didDragRef.current = true;
      lastDragAtRef.current = Date.now();
      pointerStartRef.current = null;
      if (isTauriRuntime()) {
        try {
          await getCurrentWindow().startDragging();
        } catch {
          // 忽略拖动中断
        }
      }
    }
  };

  const handlePointerUp = () => {
    pointerStartRef.current = null;
  };

  const handleClick = async () => {
    if (didDragRef.current || Date.now() - lastDragAtRef.current < 220) {
      didDragRef.current = false;
      return;
    }

    // 750ms 内连续点击 3 次触发迷人柴犬「汪汪~」叫声与开心摇尾彩蛋
    const now = Date.now();
    const recent = [...clickTimestampsRef.current.filter((t) => now - t <= 750), now];
    if (recent.length >= 3) {
      clickTimestampsRef.current = [];
      playCharmingPuppyBark();
      showFeedback('汪汪~');
      return;
    }
    clickTimestampsRef.current = recent;

    if (isTauriRuntime()) {
      await togglePanel();
    } else {
      onPreviewClick?.();
    }
  };

  const puppyMood: PuppyMood = dropFeedback
    ? 'happy'
    : isDragOver
      ? 'dragOver'
      : motionState === 'flying'
        ? 'flying'
        : isHovered
          ? 'hover'
          : 'idle';

  return (
    <div className="w-full h-full flex items-center justify-center bg-transparent">
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={handleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          void showOrbContextMenu();
        }}
        onPointerEnter={() => setIsHovered(true)}
        onPointerLeave={() => setIsHovered(false)}
        title={`共 ${itemCount} 项｜左键开关｜右键菜单｜拖入${dropMode === 'shelf' ? '暂存中转篮' : '自动归类'}`}
        className={[
          'relative w-[76px] h-[80px] rounded-2xl flex items-center justify-center',
          'transition-transform duration-200 ease-out cursor-grab active:cursor-grabbing',
          'focus:outline-none bg-transparent',
          motionState === 'flying'
            ? 'orb-flying'
            : motionState === 'docked'
              ? 'orb-docked'
              : '',
          isDragOver
            ? 'scale-105'
            : '',
        ].join(' ')}
      >
        <PuppyOrb3D
          mood={puppyMood}
          count={itemCount}
          feedback={dropFeedback}
          glidePose={glidePose}
        />
      </button>
    </div>
  );
};
