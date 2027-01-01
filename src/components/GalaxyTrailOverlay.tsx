import React, { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { isTauriRuntime } from '../api/desktop';

interface GalaxyTrailPayload {
  points: Array<[number, number]>;
  durationMs: number;
}

interface PanelDragPointPayload {
  x: number;
  y: number;
  reset: boolean;
}

interface DragBreadcrumb {
  x: number;
  y: number;
  bornAt: number;
}

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  twinklePhase: number;
  isDiamond: boolean;
}

interface ActiveFlight {
  points: Array<[number, number]>;
  cumLen: number[];
  totalLen: number;
  durationMs: number;
  fadeDurationMs: number;
  startTime: number;
  lastSpawnDist: number;
  didDockBurst: boolean;
}

function smootherstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

const STAR_COLORS = ['#FFFFFF', '#BAE6FD', '#DDD6FE', '#FEF08A', '#7DD3FC'];
const DRAG_COLORS = ['#E0F2FE', '#BAE6FD', '#C4B5FD', '#FFFFFF'];

/**
 * 全屏透明鼠标穿透「星河轨道」Canvas 层：
 * 1. 列表拖动时：实时在面板右上角后方绘出轻盈的银蓝「星尘引路丝线」与微光星屑
 * 2. 列表停止后：3D 小狗沿此轨迹起飞，点亮完整三层星河光带、四角星尘与落位星辉涟漪
 */
export const GalaxyTrailOverlay: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let unlistenTrail: (() => void) | null = null;
    let unlistenDrag: (() => void) | null = null;
    let unlistenCelebrate: (() => void) | null = null;

    const particles: StarParticle[] = [];
    let dragTrail: DragBreadcrumb[] = [];
    let activeFlight: ActiveFlight | null = null;
    let celebrateRing: { x: number; y: number; startTime: number } | null = null;
    let lastFrameTime = performance.now();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resizeCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const drawFourPointStar = (
      context: CanvasRenderingContext2D,
      x: number,
      y: number,
      radius: number,
      alpha: number,
      color: string
    ) => {
      context.save();
      context.translate(x, y);
      context.globalAlpha = alpha;
      context.fillStyle = color;
      context.beginPath();
      const inner = radius * 0.26;
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? radius : inner;
        const px = Math.cos(angle) * r;
        const py = Math.sin(angle) * r;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
      context.restore();
    };

    const spawnStardust = (
      x: number,
      y: number,
      count: number,
      spread = 0.55,
      palette: string[] = STAR_COLORS,
      sizeScale = 1
    ) => {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (0.14 + Math.random() * spread) * 26;
        particles.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + (Math.random() - 0.5) * 14,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 3.5,
          size: (1.4 + Math.random() * 3.4) * sizeScale,
          life: 0,
          maxLife: 400 + Math.random() * 400,
          color: palette[Math.floor(Math.random() * palette.length)],
          twinklePhase: Math.random() * Math.PI * 2,
          isDiamond: Math.random() > 0.42,
        });
      }
    };

    const sampleFlightAtDist = (flight: ActiveFlight, dist: number): [number, number] => {
      if (dist <= 0) return flight.points[0];
      if (dist >= flight.totalLen) return flight.points[flight.points.length - 1];
      for (let i = 1; i < flight.cumLen.length; i++) {
        if (flight.cumLen[i] >= dist) {
          const seg = Math.max(0.0001, flight.cumLen[i] - flight.cumLen[i - 1]);
          const t = (dist - flight.cumLen[i - 1]) / seg;
          return [
            flight.points[i - 1][0] + (flight.points[i][0] - flight.points[i - 1][0]) * t,
            flight.points[i - 1][1] + (flight.points[i][1] - flight.points[i - 1][1]) * t,
          ];
        }
      }
      return flight.points[flight.points.length - 1];
    };

    const ensureLoop = () => {
      if (rafId !== null) return;
      lastFrameTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      // 1. 绘制列表拖动时的实时银蓝「星尘引路丝线」
      const dragTtl = 680;
      dragTrail = dragTrail.filter((pt) => now - pt.bornAt < dragTtl);

      if (dragTrail.length >= 2) {
        for (let i = 1; i < dragTrail.length; i++) {
          const prev = dragTrail[i - 1];
          const curr = dragTrail[i];
          const ageAlpha = Math.max(0, 1 - (now - curr.bornAt) / dragTtl);
          const posAlpha = i / dragTrail.length;
          const alpha = ageAlpha * posAlpha * 0.45;

          if (alpha > 0.01) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(curr.x, curr.y);
            ctx.strokeStyle = `rgba(186, 230, 253, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1.2 + posAlpha * 2.4;
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.restore();
          }
        }

        // 拖动前沿柔光星点
        const tip = dragTrail[dragTrail.length - 1];
        const tipAlpha = Math.max(0, 1 - (now - tip.bornAt) / dragTtl) * 0.72;
        if (tipAlpha > 0.02) {
          drawFourPointStar(ctx, tip.x, tip.y, 6, tipAlpha, '#E0F2FE');
        }
      }

      // 2. 绘制小狗滑行时的完整「星河轨道」
      if (activeFlight) {
        const flight = activeFlight;
        const elapsed = now - flight.startTime;
        const totalDuration = flight.durationMs + flight.fadeDurationMs;

        if (elapsed >= totalDuration) {
          activeFlight = null;
        } else {
          const flightT = Math.min(1, elapsed / flight.durationMs);
          const eased = smootherstep(flightT);
          const headDist = eased * flight.totalLen;

          const postT = Math.max(0, (elapsed - flight.durationMs) / flight.fadeDurationMs);
          const globalFade = 1 - smootherstep(postT);
          const tailDist = Math.min(
            headDist,
            Math.max(0, headDist - flight.totalLen * 0.62) +
              smootherstep(postT) * flight.totalLen * 0.62
          );

          const headPt = sampleFlightAtDist(flight, headDist);

          if (flightT < 1 && headDist - flight.lastSpawnDist >= 10) {
            flight.lastSpawnDist = headDist;
            spawnStardust(headPt[0], headPt[1], 2, 0.42);
          }

          if (flightT >= 1 && !flight.didDockBurst) {
            flight.didDockBurst = true;
            spawnStardust(headPt[0], headPt[1], 14, 1.35);
          }

          if (headDist - tailDist > 1.5 && globalFade > 0.01) {
            const sampleCount = 48;
            const subPts: Array<[number, number]> = [];
            for (let i = 0; i <= sampleCount; i++) {
              const d = tailDist + ((headDist - tailDist) * i) / sampleCount;
              subPts.push(sampleFlightAtDist(flight, d));
            }

            const startPt = subPts[0];
            const endPt = subPts[subPts.length - 1];
            const ribbonGrad = ctx.createLinearGradient(
              startPt[0],
              startPt[1],
              endPt[0],
              endPt[1]
            );
            ribbonGrad.addColorStop(0, 'rgba(167, 139, 250, 0)');
            ribbonGrad.addColorStop(0.28, `rgba(139, 92, 246, ${(0.32 * globalFade).toFixed(3)})`);
            ribbonGrad.addColorStop(0.68, `rgba(56, 189, 248, ${(0.62 * globalFade).toFixed(3)})`);
            ribbonGrad.addColorStop(0.92, `rgba(254, 240, 138, ${(0.85 * globalFade).toFixed(3)})`);
            ribbonGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.95 * globalFade).toFixed(3)})`);

            const tracePath = () => {
              ctx.beginPath();
              ctx.moveTo(subPts[0][0], subPts[0][1]);
              for (let i = 1; i < subPts.length; i++) {
                ctx.lineTo(subPts[i][0], subPts[i][1]);
              }
            };

            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            // 外层星云柔光
            tracePath();
            ctx.strokeStyle = ribbonGrad;
            ctx.lineWidth = 18;
            ctx.globalAlpha = 0.24 * globalFade;
            ctx.filter = 'blur(8px)';
            ctx.stroke();

            // 中层天河光带
            tracePath();
            ctx.filter = 'blur(2px)';
            ctx.lineWidth = 5.5;
            ctx.globalAlpha = 0.72 * globalFade;
            ctx.stroke();

            // 内层极细白金星芒丝线
            tracePath();
            ctx.filter = 'none';
            ctx.lineWidth = 1.8;
            ctx.globalAlpha = 0.92 * globalFade;
            ctx.stroke();
            ctx.restore();
          }

          // 落位星辉涟漪
          if (flight.didDockBurst && !reducedMotion) {
            const rippleT = Math.min(1, (elapsed - flight.durationMs) / 560);
            if (rippleT < 1) {
              const r = 12 + smootherstep(rippleT) * 44;
              const alpha = (1 - rippleT) * 0.55;
              ctx.save();
              ctx.beginPath();
              ctx.arc(headPt[0], headPt[1], r, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(224, 242, 254, ${alpha.toFixed(3)})`;
              ctx.lineWidth = 1.5 * (1 - rippleT) + 0.4;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 2.5 整理完成庆祝星辉双涟漪
      if (celebrateRing) {
        const cElapsed = now - celebrateRing.startTime;
        if (cElapsed >= 950) {
          celebrateRing = null;
        } else if (!reducedMotion) {
          const t1 = Math.min(1, cElapsed / 700);
          const r1 = 16 + smootherstep(t1) * 68;
          const a1 = (1 - t1) * 0.72;
          ctx.save();
          ctx.beginPath();
          ctx.arc(celebrateRing.x, celebrateRing.y, r1, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(254, 240, 138, ${a1.toFixed(3)})`;
          ctx.lineWidth = 2 * (1 - t1) + 0.5;
          ctx.stroke();
          ctx.restore();

          if (cElapsed > 120) {
            const t2 = Math.min(1, (cElapsed - 120) / 760);
            const r2 = 12 + smootherstep(t2) * 54;
            const a2 = (1 - t2) * 0.55;
            ctx.save();
            ctx.beginPath();
            ctx.arc(celebrateRing.x, celebrateRing.y, r2, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(110, 231, 183, ${a2.toFixed(3)})`;
            ctx.lineWidth = 1.5 * (1 - t2) + 0.4;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 3. 更新并绘制全部闪烁星尘粒子
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt * 1000;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.97;
        p.vy *= 0.97;

        const progress = p.life / p.maxLife;
        const twinkle = 0.65 + 0.35 * Math.sin(p.twinklePhase + p.life * 0.018);
        const alpha = (1 - progress) * twinkle;

        if (p.isDiamond) {
          drawFourPointStar(ctx, p.x, p.y, p.size * (1 - progress * 0.35), alpha, p.color);
        } else {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      if (
        activeFlight !== null ||
        celebrateRing !== null ||
        dragTrail.length > 0 ||
        particles.length > 0
      ) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    if (isTauriRuntime()) {
      void listen<PanelDragPointPayload>('panel-drag-point', (event) => {
        const { x, y, reset } = event.payload;
        if (reset) {
          resizeCanvas();
          dragTrail = [];
        }
        dragTrail.push({ x, y, bornAt: performance.now() });
        if (dragTrail.length > 36) {
          dragTrail.shift();
        }
        spawnStardust(x, y, 1, 0.32, DRAG_COLORS, 0.78);
        ensureLoop();
      }).then((fn) => {
        unlistenDrag = fn;
      });

      void listen<GalaxyTrailPayload>('galaxy-trail-start', (event) => {
        resizeCanvas();
        const { points, durationMs } = event.payload;
        if (!points || points.length < 2) return;

        const cumLen: number[] = [0];
        for (let i = 1; i < points.length; i++) {
          const dx = points[i][0] - points[i - 1][0];
          const dy = points[i][1] - points[i - 1][1];
          cumLen.push(cumLen[i - 1] + Math.hypot(dx, dy));
        }
        const totalLen = cumLen[cumLen.length - 1];
        if (totalLen < 2) return;

        activeFlight = {
          points,
          cumLen,
          totalLen,
          durationMs,
          fadeDurationMs: 820,
          startTime: performance.now(),
          lastSpawnDist: 0,
          didDockBurst: false,
        };
        ensureLoop();
      }).then((fn) => {
        unlistenTrail = fn;
      });

      void listen<[number, number]>('galaxy-celebrate', (event) => {
        resizeCanvas();
        const [cx, cy] = event.payload;
        celebrateRing = { x: cx, y: cy, startTime: performance.now() };
        spawnStardust(cx, cy, 26, 2.1, ['#FEF08A', '#6EE7B7', '#BAE6FD', '#FFFFFF'], 1.25);
        ensureLoop();
      }).then((fn) => {
        unlistenCelebrate = fn;
      });
    }

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      unlistenTrail?.();
      unlistenDrag?.();
      unlistenCelebrate?.();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none select-none bg-transparent"
    />
  );
};
