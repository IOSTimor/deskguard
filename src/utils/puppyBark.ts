let sharedAudioCtx: AudioContext | null = null;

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

/** 合成单声清脆软萌的幼犬「汪！」（元音共振峰 + 气声起音 + 拟真音高弧线） */
function triggerSingleYip(
  ctx: AudioContext,
  startAt: number,
  pitchScale: number,
  durationSec: number,
  volume: number
) {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startAt);
  master.gain.linearRampToValueAtTime(volume, startAt + 0.014);
  master.gain.exponentialRampToValueAtTime(volume * 0.72, startAt + durationSec * 0.45);
  master.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
  master.connect(ctx.destination);

  // 声带基频（锯齿波 + 三角波融合，既有温暖毛绒感又有幼犬清亮泛音）
  const oscSaw = ctx.createOscillator();
  const oscTri = ctx.createOscillator();
  oscSaw.type = 'sawtooth';
  oscTri.type = 'triangle';

  const fStart = 420 * pitchScale;
  const fPeak = 760 * pitchScale;
  const fEnd = 490 * pitchScale;

  for (const osc of [oscSaw, oscTri]) {
    osc.frequency.setValueAtTime(fStart, startAt);
    osc.frequency.exponentialRampToValueAtTime(fPeak, startAt + durationSec * 0.28);
    osc.frequency.exponentialRampToValueAtTime(fEnd, startAt + durationSec);
  }

  const sawGain = ctx.createGain();
  sawGain.gain.value = 0.55;
  const triGain = ctx.createGain();
  triGain.gain.value = 0.65;

  oscSaw.connect(sawGain);
  oscTri.connect(triGain);

  // 双共振峰滤波器：F1 (~920Hz) 塑造圆润 "aw/汪" 口型，F2 (~2150Hz) 增加可爱明亮度
  const formant1 = ctx.createBiquadFilter();
  formant1.type = 'bandpass';
  formant1.frequency.setValueAtTime(760 * pitchScale, startAt);
  formant1.frequency.exponentialRampToValueAtTime(1060 * pitchScale, startAt + durationSec * 0.35);
  formant1.frequency.exponentialRampToValueAtTime(840 * pitchScale, startAt + durationSec);
  formant1.Q.value = 3.1;

  const formant2 = ctx.createBiquadFilter();
  formant2.type = 'bandpass';
  formant2.frequency.setValueAtTime(1950 * pitchScale, startAt);
  formant2.frequency.exponentialRampToValueAtTime(2400 * pitchScale, startAt + durationSec * 0.32);
  formant2.Q.value = 4.2;

  const f2Gain = ctx.createGain();
  f2Gain.gain.value = 0.42;

  sawGain.connect(formant1);
  triGain.connect(formant1);
  sawGain.connect(formant2);
  formant2.connect(f2Gain);

  formant1.connect(master);
  f2Gain.connect(master);

  // 轻柔气声起音（模拟小狗张嘴发 "w/arf" 瞬间的气流弹性）
  const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 0.032));
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / noiseLen);
  }
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 1850 * pitchScale;
  noiseFilter.Q.value = 1.6;

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(volume * 0.28, startAt);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.032);

  noiseSrc.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(ctx.destination);

  oscSaw.start(startAt);
  oscTri.start(startAt);
  noiseSrc.start(startAt);

  const stopAt = startAt + durationSec + 0.02;
  oscSaw.stop(stopAt);
  oscTri.stop(stopAt);
  noiseSrc.stop(startAt + 0.04);
}

/** 播放迷人可爱的柴犬双连音「汪！汪~」，每次略带自然随机音高变化 */
export function playCharmingPuppyBark(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.01;
  const jitter = 0.95 + Math.random() * 0.11;

  // 第一声：清脆短促「汪！」
  triggerSingleYip(ctx, now, 1.0 * jitter, 0.125, 0.34);
  // 第二声：略微上扬俏皮「汪~」
  triggerSingleYip(ctx, now + 0.155, 1.12 * jitter, 0.155, 0.38);
}
