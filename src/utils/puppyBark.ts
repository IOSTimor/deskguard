import puppyBarkUrl from '../assets/puppy-bark.mp3';

let sharedAudioCtx: AudioContext | null = null;
let decodedBarkBuffer: AudioBuffer | null = null;
let decodingPromise: Promise<AudioBuffer | null> | null = null;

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

/** 播放单声真实采样调校的小奶狗「汪！」（高通去大狗胸腔低频 + 1.72~1.92x 同步拉高音高与声道共振峰） */
function playBabyPuppySample(
  ctx: AudioContext,
  buffer: AudioBuffer,
  startAt: number,
  rate: number,
  volume: number
) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(rate, startAt);

  // 滤除成年犬的低频胸腔共鸣，只保留小奶狗清脆软萌的声线
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 240;
  highpass.Q.value = 0.7;

  // 轻提 1.8kHz 附近的幼犬软糯明亮度
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 1850;
  presence.Q.value = 1.2;
  presence.gain.value = 3.2;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.012);
  const effectiveDur = buffer.duration / rate;
  gain.gain.setValueAtTime(volume, startAt + Math.max(0.02, effectiveDur - 0.035));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + effectiveDur);

  src.connect(highpass);
  highpass.connect(presence);
  presence.connect(gain);
  gain.connect(ctx.destination);

  src.start(startAt);
}

/** 播放真实采样调校的可爱小奶狗双连音「汪！汪~」，每次略带自然音高微调 */
export function playCharmingPuppyBark(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  void loadBarkBuffer(ctx).then((buffer) => {
    if (!buffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime + 0.01;
    const jitter = 0.96 + Math.random() * 0.08;

    // 第一声：软萌清脆「汪！」
    playBabyPuppySample(ctx, buffer, now, 1.72 * jitter, 0.78);
    // 第二声：略微上扬撒娇「汪~」
    playBabyPuppySample(ctx, buffer, now + 0.21, 1.88 * jitter, 0.85);
  });
}
