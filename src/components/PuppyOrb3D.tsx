import React from 'react';

export type PuppyMood = 'idle' | 'hover' | 'flying' | 'dragOver' | 'happy';

export interface PuppyGlidePose {
  roll: number;
  rotateX: number;
  rotateY: number;
  lift: number;
}

interface PuppyOrb3DProps {
  mood: PuppyMood;
  count: number;
  feedback?: string | null;
  glidePose?: PuppyGlidePose | null;
}

/**
 * 3D 质感动态小狗悬浮图标：
 * - 多层径向/高光渐变塑造立体毛发与圆润体积感
 * - 双爪轻轻搭在 3D 珍珠象牙小骨头铭牌上，直接雕刻展示桌面文件数量（告别生硬的数字角标）
 * - 飞行时支持实时方向感知 3D 侧倾压弯、失重上浮投影收缩与微光雾晕
 */
export const PuppyOrb3D: React.FC<PuppyOrb3DProps> = ({ mood, count, feedback, glidePose }) => {
  const isExcited = mood === 'dragOver' || mood === 'happy';
  const isFlying = mood === 'flying';
  const isHover = mood === 'hover';
  const isMessy = count >= 12;

  const lift = isFlying && glidePose ? glidePose.lift : 0;
  const shadowScale = Math.max(0.68, 1 - lift * 0.055);
  const shadowOpacity = Math.max(0.28, 1 - lift * 0.11);
  const dynamicStyle: React.CSSProperties | undefined =
    isFlying && glidePose
      ? {
          transform: `perspective(280px) translateY(${-lift.toFixed(2)}px) rotateX(${glidePose.rotateX.toFixed(2)}deg) rotateY(${glidePose.rotateY.toFixed(2)}deg) rotateZ(${glidePose.roll.toFixed(2)}deg)`,
          transition: 'transform 130ms cubic-bezier(0.25, 1, 0.5, 1)',
        }
      : undefined;

  const displayLabel = feedback
    ? feedback
    : mood === 'dragOver'
      ? '归类'
      : count === 0
        ? '✓'
        : count > 999
          ? '999+'
          : String(count);

  // 根据状态微调骨头铭牌描边与数字色，保持超高对比度（>= 10:1）
  const boneStroke = feedback
    ? '#10B981'
    : mood === 'dragOver'
      ? '#38BDF8'
      : count === 0
        ? '#34D399'
        : isMessy
          ? '#F59E0B'
          : '#38BDF8';

  const boneTextColor = feedback
    ? '#065F46'
    : mood === 'dragOver'
      ? '#0369A1'
      : '#18181B';

  return (
    <div
      style={dynamicStyle}
      className={[
        'puppy-3d-stage relative w-[72px] h-[76px] flex items-center justify-center',
        isFlying ? 'puppy-state-flying' : '',
        isHover && !isFlying ? 'puppy-state-hover' : '',
        isExcited ? 'puppy-state-excited' : '',
      ].join(' ')}
    >
      {/* 飞行时的微弱珍珠雾晕（失重滑行氛围，停靠时自然消散） */}
      <div
        className="pointer-events-none absolute inset-1 rounded-full transition-opacity duration-300"
        style={{
          opacity: isFlying ? Math.min(0.75, 0.25 + lift * 0.1) : 0,
          background:
            'radial-gradient(circle, rgba(186, 230, 253, 0.34) 0%, rgba(167, 139, 250, 0.14) 48%, transparent 72%)',
        }}
      />

      <svg
        viewBox="0 0 120 128"
        className="w-[72px] h-[76px] overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.48)]"
        aria-hidden="true"
      >
        <defs>
          {/* 3D 底部柔光阴影 */}
          <radialGradient id="puppyGroundShadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#020617" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#020617" stopOpacity="0" />
          </radialGradient>

          {/* 3D 头部主毛色渐变（暖柴犬金橙 + 顶光） */}
          <radialGradient id="puppyFurMain" cx="38%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#FFE1A8" />
            <stop offset="42%" stopColor="#F4AE5C" />
            <stop offset="82%" stopColor="#D67C2B" />
            <stop offset="100%" stopColor="#A65315" />
          </radialGradient>

          {/* 3D 脸颊与吻部奶油色体积渐变 */}
          <radialGradient id="puppyCream" cx="45%" cy="32%" r="65%">
            <stop offset="0%" stopColor="#FFFDF8" />
            <stop offset="65%" stopColor="#FBEBD2" />
            <stop offset="100%" stopColor="#E6C9A2" />
          </radialGradient>

          {/* 3D 耳朵渐变 */}
          <linearGradient id="puppyEarOuter" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F6B463" />
            <stop offset="100%" stopColor="#B45918" />
          </linearGradient>

          <linearGradient id="puppyEarInner" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFD3D8" />
            <stop offset="100%" stopColor="#E58B9B" />
          </linearGradient>

          {/* 3D 玻璃质感黑眼睛 */}
          <radialGradient id="puppyEye" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#3B4254" />
            <stop offset="45%" stopColor="#121622" />
            <stop offset="100%" stopColor="#05070D" />
          </radialGradient>

          {/* 3D 鼻头高光 */}
          <radialGradient id="puppyNose" cx="38%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#4B5563" />
            <stop offset="50%" stopColor="#18181B" />
            <stop offset="100%" stopColor="#09090B" />
          </radialGradient>

          {/* 3D 天蓝项圈 */}
          <linearGradient id="puppyCollar" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0284C7" />
            <stop offset="50%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0369A1" />
          </linearGradient>

          {/* 3D 金色铃铛 */}
          <radialGradient id="puppyBell" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="55%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#B45309" />
          </radialGradient>

          {/* 3D 珍珠象牙小骨头铭牌渐变 */}
          <linearGradient id="boneFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#FAF5EB" />
            <stop offset="100%" stopColor="#E7DAC5" />
          </linearGradient>
        </defs>

        {/* 底部投影（飞行上浮时柔和收缩变淡，落位时沉稳贴地） */}
        <ellipse
          cx="60"
          cy="121"
          rx="38"
          ry="7"
          fill="url(#puppyGroundShadow)"
          style={{
            transformOrigin: '60px 121px',
            transform: `scale(${shadowScale.toFixed(3)})`,
            opacity: shadowOpacity,
            transition: 'transform 160ms cubic-bezier(0.25, 1, 0.5, 1), opacity 160ms cubic-bezier(0.25, 1, 0.5, 1)',
          }}
        />

        {/* 摇摆的 3D 小尾巴（位于身体后方） */}
        <g className="puppy-tail" style={{ transformOrigin: '86px 82px' }}>
          <path
            d="M 84 82 C 102 78, 111 62, 102 50 C 95 42, 86 50, 88 60 C 89 67, 84 73, 79 76 Z"
            fill="url(#puppyFurMain)"
            stroke="#9A4A12"
            strokeWidth="1.2"
          />
          <path
            d="M 98 51 C 102 54, 101 60, 96 63"
            fill="none"
            stroke="#FFF4DC"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>

        {/* 整体呼吸与轻盈浮动容器 */}
        <g className="puppy-body-bob">
          {/* 3D 圆润身体 */}
          <ellipse cx="60" cy="84" rx="28" ry="19" fill="url(#puppyFurMain)" />
          <ellipse cx="60" cy="87" rx="18" ry="12" fill="url(#puppyCream)" />

          {/* 天蓝项圈与金色小铃铛 */}
          <path
            d="M 38 73 Q 60 84 82 73 Q 84 78 81 81 Q 60 91 39 81 Q 36 78 38 73 Z"
            fill="url(#puppyCollar)"
          />
          <circle cx="60" cy="85" r="5.2" fill="url(#puppyBell)" stroke="#92400E" strokeWidth="0.9" />
          <circle cx="58.2" cy="83.3" r="1.4" fill="#FFFFFF" opacity="0.85" />

          {/* 头部组 */}
          <g className="puppy-head" style={{ transformOrigin: '60px 60px' }}>
            {/* 左耳 */}
            <g className="puppy-ear-left" style={{ transformOrigin: '34px 34px' }}>
              <path
                d="M 24 40 C 19 20, 29 8, 42 18 L 46 34 Z"
                fill="url(#puppyEarOuter)"
                stroke="#9A4A12"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <path d="M 27 35 C 25 23, 31 16, 39 22 L 41 32 Z" fill="url(#puppyEarInner)" />
            </g>

            {/* 右耳 */}
            <g className="puppy-ear-right" style={{ transformOrigin: '86px 34px' }}>
              <path
                d="M 96 40 C 101 20, 91 8, 78 18 L 74 34 Z"
                fill="url(#puppyEarOuter)"
                stroke="#9A4A12"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <path d="M 93 35 C 95 23, 89 16, 81 22 L 79 32 Z" fill="url(#puppyEarInner)" />
            </g>

            {/* 3D 圆润脑袋主体 */}
            <ellipse cx="60" cy="50" rx="34" ry="29" fill="url(#puppyFurMain)" />

            {/* 顶部 3D 柔光高光 */}
            <ellipse
              cx="53"
              cy="28"
              rx="15"
              ry="6.5"
              fill="#FFFFFF"
              opacity="0.26"
              transform="rotate(-10 53 28)"
            />

            {/* 柴犬奶油色脸颊与下巴 */}
            <path
              d="M 28 54 C 28 41, 42 44, 52 50 C 57 53, 63 53, 68 50 C 78 44, 92 41, 92 54 C 92 70, 77 79, 60 79 C 43 79, 28 70, 28 54 Z"
              fill="url(#puppyCream)"
            />

            {/* 标志性豆豆眉 */}
            <ellipse cx="45" cy="38" rx="4.2" ry="2.4" fill="#FFF3DC" transform="rotate(-12 45 38)" />
            <ellipse cx="75" cy="38" rx="4.2" ry="2.4" fill="#FFF3DC" transform="rotate(12 75 38)" />

            {/* 腮红 */}
            <ellipse cx="36" cy="59" rx="5.5" ry="3.2" fill="#FDA4AF" opacity="0.55" />
            <ellipse cx="84" cy="59" rx="5.5" ry="3.2" fill="#FDA4AF" opacity="0.55" />

            {/* 眼睛 */}
            {mood === 'happy' ? (
              <g stroke="#18181B" strokeWidth="3.2" strokeLinecap="round" fill="none">
                <path d="M 40 52 Q 46 45 52 52" />
                <path d="M 68 52 Q 74 45 80 52" />
              </g>
            ) : (
              <g className="puppy-eyes" style={{ transformOrigin: '60px 50px' }}>
                <circle cx="46" cy="50" r={isExcited ? 6.6 : 5.8} fill="url(#puppyEye)" />
                <circle cx="44" cy="47.8" r="2.1" fill="#FFFFFF" />
                <circle cx="48.2" cy="52" r="1" fill="#FFFFFF" opacity="0.7" />

                <circle cx="74" cy="50" r={isExcited ? 6.6 : 5.8} fill="url(#puppyEye)" />
                <circle cx="72" cy="47.8" r="2.1" fill="#FFFFFF" />
                <circle cx="76.2" cy="52" r="1" fill="#FFFFFF" opacity="0.7" />
              </g>
            )}

            {/* 3D 鼻头 */}
            <ellipse cx="60" cy="58.5" rx="5.6" ry="4.1" fill="url(#puppyNose)" />
            <ellipse cx="58.4" cy="57.2" rx="1.9" ry="1.1" fill="#FFFFFF" opacity="0.65" />

            {/* 嘴巴与小舌头 */}
            {isExcited ? (
              <g>
                <path
                  d="M 52 63.5 Q 60 70.5 68 63.5"
                  fill="#451A03"
                  stroke="#451A03"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <path
                  d="M 56.5 66 Q 60 75 63.5 66 Z"
                  fill="#FB7185"
                  stroke="#E11D48"
                  strokeWidth="0.8"
                />
              </g>
            ) : (
              <path
                d="M 53 64 Q 56.5 68 60 64.5 Q 63.5 68 67 64"
                fill="none"
                stroke="#451A03"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </g>

          {/* 3D 珍珠象牙小骨头铭牌（直接承载桌面文件数量，融入小狗本体） */}
          <g>
            <path
              d="M 34 97 C 28 91, 18 95, 20 103 C 20.6 105.5, 22.5 106.8, 24 107.2 C 21.5 108.4, 19.6 111.2, 20.8 115 C 22.6 120.5, 30.8 121.5, 35 116 L 85 116 C 89.2 121.5, 97.4 120.5, 99.2 115 C 100.4 111.2, 98.5 108.4, 96 107.2 C 97.5 106.8, 99.4 105.5, 100 103 C 102 95, 92 91, 86 97 Z"
              fill="url(#boneFill)"
              stroke={boneStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* 骨头顶部镜面高光 */}
            <path
              d="M 37 100.2 L 83 100.2"
              stroke="#FFFFFF"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.9"
            />
            {/* 骨头中央雕刻数字 */}
            <text
              x="60"
              y="112.2"
              textAnchor="middle"
              fill={boneTextColor}
              fontSize={displayLabel.length > 2 ? '14.5' : '16.5'}
              fontWeight="800"
              fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Rounded', 'SF Pro Display', sans-serif"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {displayLabel}
            </text>
          </g>

          {/* 两只毛茸茸 3D 小前爪，轻轻搭在小骨头铭牌上沿 */}
          <ellipse cx="38" cy="96" rx="8.5" ry="5.5" fill="url(#puppyCream)" stroke="#D9B78D" strokeWidth="1.1" />
          <ellipse cx="82" cy="96" rx="8.5" ry="5.5" fill="url(#puppyCream)" stroke="#D9B78D" strokeWidth="1.1" />
        </g>
      </svg>
    </div>
  );
};
