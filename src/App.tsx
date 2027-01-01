import React, { useState } from 'react';
import { isTauriRuntime } from './api/desktop';
import { FloatingOrb } from './components/FloatingOrb';
import { DeskPanel } from './components/DeskPanel';
import { GalaxyTrailOverlay } from './components/GalaxyTrailOverlay';

function getWindowMode(): 'orb' | 'panel' | 'trail' | 'preview' {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('window');
  if (mode === 'orb') return 'orb';
  if (mode === 'panel') return 'panel';
  if (mode === 'trail') return 'trail';
  return isTauriRuntime() ? 'panel' : 'preview';
}

export const App: React.FC = () => {
  const mode = getWindowMode();
  const [previewOpen, setPreviewOpen] = useState<boolean>(true);

  if (mode === 'orb') {
    return <FloatingOrb />;
  }

  if (mode === 'trail') {
    return <GalaxyTrailOverlay />;
  }

  if (mode === 'panel') {
    return (
      <div className="w-full h-full">
        <DeskPanel />
      </div>
    );
  }

  // 非 Tauri 浏览器预览模式：同时演示悬浮图标与展开后的管理视图
  return (
    <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex items-center justify-center p-6 gap-6">
      {previewOpen && (
        <div className="w-[420px] h-[580px]">
          <DeskPanel onClosePreview={() => setPreviewOpen(false)} />
        </div>
      )}
      <div className="flex flex-col items-center gap-2">
        <div className="w-[76px] h-[76px]">
          <FloatingOrb onPreviewClick={() => setPreviewOpen((v) => !v)} />
        </div>
        <span className="text-xs text-slate-400">浏览器预览模式（点击图标开关视图）</span>
      </div>
    </div>
  );
};

export default App;
