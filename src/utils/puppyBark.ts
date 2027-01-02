import puppyBarkUrl from '../assets/puppy-bark.mp3';

let sharedAudioCtx: AudioContext | null = null;
let decodedBarkBuffer: AudioBuffer | null = null;
let decodingPromise: Promise<AudioBuffer | null> | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let clipIndex = 0;

// 6.34s 真实奶狗原声中的 3 个不同软萌片段起点（轮换播放，每次点耳朵都有灵动新鲜感）
const CLIP_OFFSETS_SEC = [0.0, 1.85, 3.65];
const CLIP_DURATION_SEC = 1.45;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

async function loadBarkBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedBarkBuffer) return decodedBarkBuffer;
  if (decodingPromise) return decodingPromise;

  decodingPromise = (async () => {
    try {
      const resp = await fetch(puppyBarkUrl);
      const arrayBuf = await resp.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
      decodedBarkBuffer = audioBuf;
      return audioBuf;
    } catch {
      return null;
    } finally {
      decodingPromise = null;
    }
  })();

  return decodingPromise;
}

/** 播放真实录制的软萌小奶狗叫声（原声微甜调校 + 自然淡入淡出 + 多片段轮换，绝不僵硬） */
export function playCharmingPuppyBark(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  void loadBarkBuffer(ctx).then((buffer) => {
    if (!buffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    // 避免连点耳朵时多段声音叠在一起吵闹
    if (activeSource) {
      try {
        activeSource.stop();
      } catch {
        // 忽略已结束的音频节点
      }
      activeSource = null;
    }

    const now = ctx.currentTime + 0.01;
    const rawOffset = CLIP_OFFSETS_SEC[clipIndex % CLIP_OFFSETS_SEC.length];
    clipIndex = (clipIndex + 1) % CLIP_OFFSETS_SEC.length;
    const offset = rawOffset < buffer.duration - 0.8 ? rawOffset : 0;
    const playDur = Math.min(CLIP_DURATION_SEC, Math.max(0.4, buffer.duration - offset));

    // 原声已是真实幼犬，仅做 1.06~1.14x 极轻微奶萌提亮，完全保留自然呼吸与尾音
    const rate = 1.06 + Math.random() * 0.08;
    const effectiveDur = playDur / rate;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(rate, now);

    // 柔和暖音色微调，让奶狗声更圆润甜软
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 160;

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.value = 2100;
    warmth.Q.value = 1.0;
    warmth.gain.value = 2.0;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.88, now + 0.025);
    gain.gain.setValueAtTime(0.88, now + Math.max(0.05, effectiveDur - 0.16));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + effectiveDur);

    src.connect(lowCut);
    lowCut.connect(warmth);
    warmth.connect(gain);
    gain.connect(ctx.destination);

    activeSource = src;
    src.onended = () => {
      if (activeSource === src) {
        activeSource = null;
      }
    };

    src.start(now, offset, playDur);
  });
}
