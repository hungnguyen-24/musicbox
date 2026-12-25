import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioSettings, VocalLiveStats, VocalScoreReport } from '../../shared/types';
import { clampAudioSettings } from '../../shared/validators';
import {
  createEmptyVocalStats,
  VocalScoringSession,
  type ScoreReportMeta,
} from '../../shared/vocalScoring';

export type VocalPresetId = 'studio' | 'stage' | 'ktv' | 'raw';

// @trace: REQ-005, REQ-012
export type MicAudioMode = 'hifi' | 'echo-cancel';

// @trace: REQ-005, REQ-012
export interface AudioInputDevice {
  deviceId: string;
  label: string;
  isBluetoothHandsFree: boolean;
}

export interface VocalPresetConfig {
  id: VocalPresetId;
  label: string;
  shortLabel: string;
  description: string;
  micVolume: number; // 0..200 (%)
  echoLevel: number; // 0..100 (%)
  reverbLevel: number; // 0..100 (%)
  presenceGainDb: number; // Biquad peaking filter @ 3.2kHz
  highpassHz: number; // Rumble cutoff
}

const BLUETOOTH_MIC_RE = /hands-free|headset|bluetooth|airpods|buds|hfp|ag audio/i;
const SCORING_ENABLED_KEY = 'ktvgo_scoring_enabled';

function readStoredScoringEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SCORING_ENABLED_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // ignore storage failures in private/restricted browsers
  }
  return true;
}

// @trace: REQ-005, REQ-012
export const VOCAL_PRESETS: VocalPresetConfig[] = [
  {
    id: 'studio',
    label: 'Phòng Thu',
    shortLabel: 'Thu',
    description: 'Giọng sáng nét, sạch nền, không bị vỡ hay rè tiếng.',
    micVolume: 100,
    echoLevel: 14,
    reverbLevel: 18,
    presenceGainDb: 3.0,
    highpassHz: 95,
  },
  {
    id: 'stage',
    label: 'Sân Khấu',
    shortLabel: 'Sân khấu',
    description: 'Không gian hội trường rộng, reverb êm dịu.',
    micVolume: 100,
    echoLevel: 26,
    reverbLevel: 42,
    presenceGainDb: 2.0,
    highpassHz: 85,
  },
  {
    id: 'ktv',
    label: 'KTV Echo',
    shortLabel: 'KTV',
    description: 'Echo & vang karaoke cân bằng, chống chói và chống rè.',
    micVolume: 100,
    echoLevel: 32,
    reverbLevel: 26,
    presenceGainDb: 2.5,
    highpassHz: 85,
  },
  {
    id: 'raw',
    label: 'Mộc',
    shortLabel: 'Mộc',
    description: 'Âm thanh gốc trực tiếp (không tạo bộ xử lý DSP — chống rè nhạc tuyệt đối).',
    micVolume: 100,
    echoLevel: 0,
    reverbLevel: 0,
    presenceGainDb: 0,
    highpassHz: 85,
  },
];

export const VOCAL_PRESET_MAP: Record<VocalPresetId, VocalPresetConfig> = {
  studio: VOCAL_PRESETS[0],
  stage: VOCAL_PRESETS[1],
  ktv: VOCAL_PRESETS[2],
  raw: VOCAL_PRESETS[3],
};

export interface UseVocalAudioReturn {
  isMicActive: boolean;
  isSinging: boolean;
  micLevel: number; // 0..1
  error: string | null;
  settings: AudioSettings;
  toggleMic: () => Promise<void>;
  forceMute: () => void;
  updateSettings: (partial: Partial<AudioSettings>) => void;
  clearError: () => void;
  // Pro Vocal Studio extensions (REQ-012)
  activeStream: MediaStream | null;
  preset: VocalPresetId;
  setPreset: (preset: VocalPresetId) => void;
  monitorEnabled: boolean;
  setMonitorEnabled: (enabled: boolean) => void;
  toggleMonitor: () => void;
  vocalScore: number;
  vocalStats: VocalLiveStats;
  scoringEnabled: boolean;
  setScoringEnabled: (enabled: boolean) => void;
  toggleScoring: () => void;
  buildScoreReport: (meta: ScoreReportMeta) => VocalScoreReport | null;
  resetVocalScore: () => void;
  // Hi-Fi anti-distortion & Bluetooth mic management (REQ-012)
  micMode: MicAudioMode;
  setMicMode: (mode: MicAudioMode) => void;
  audioDevices: AudioInputDevice[];
  selectedDeviceId: string;
  setSelectedDeviceId: (deviceId: string) => void;
  isBluetoothHandsFreeActive: boolean;
}

/**
 * Tạo impulse response reverb gọn nhẹ (0.65s) để giảm ~3× tải FFT trên driver Realtek WASAPI.
 */
// @trace: REQ-005, REQ-012
function createReverbImpulseResponse(
  ctx: AudioContext,
  durationSec = 0.65,
  decay = 3.2
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const envelope = Math.pow(1 - t, decay);
      const white = Math.random() * 2 - 1;
      lpState = lpState * 0.48 + white * 0.52;
      const earlyBoost =
        i === Math.floor(sampleRate * 0.012) ||
        i === Math.floor(sampleRate * 0.024) ||
        i === Math.floor(sampleRate * 0.038)
          ? 0.2
          : 0;
      channelData[i] = lpState * envelope * 0.35 + earlyBoost * (ch === 0 ? 1 : -0.8);
    }
  }
  return impulse;
}

/**
 * Pro Web Audio API Vocal Studio hook:
 * - Mặc định dùng preset `'raw'` (Mộc): ZERO AudioContext / ZERO DSP overhead -> tránh xung đột Realtek/Chrome
 * - Tự động gắn chuỗi DSP gọn nhẹ (Highpass + EQ + Echo LP + 0.65s Reverb + Limiter) khi chọn hiệu ứng hoặc Monitor
 * - Quantize VU meter 8 mức & chỉ cập nhật UI tối đa ~8Hz để ngừng bão re-render trên RoomView
 * - Giữ nguyên stereo Hi-Fi (tắt voice-processing/AGC, bỏ `channelCount: 1`)
 */
// @trace: REQ-005, REQ-012
export function useVocalAudio(
  onVocalStateChange?: (state: { isSinging: boolean; isMuted: boolean; micLevel: number }) => void
): UseVocalAudioReturn {
  const defaultPreset = VOCAL_PRESET_MAP.raw;

  const [isMicActive, setIsMicActive] = useState(false);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [vocalStats, setVocalStats] = useState<VocalLiveStats>(() => createEmptyVocalStats());
  const [scoringEnabled, setScoringEnabledState] = useState<boolean>(() =>
    readStoredScoringEnabled()
  );
  const [error, setError] = useState<string | null>(null);
  const [preset, setPresetState] = useState<VocalPresetId>('raw');
  const [monitorEnabled, setMonitorEnabledState] = useState(false);
  const [micMode, setMicModeState] = useState<MicAudioMode>('hifi');
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceIdState] = useState<string>('auto');
  const [isBluetoothHandsFreeActive, setIsBluetoothHandsFreeActive] = useState(false);
  const [settings, setSettings] = useState<AudioSettings>({
    micVolume: defaultPreset.micVolume,
    echoLevel: defaultPreset.echoLevel,
    musicVolume: 70,
  });

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const highpassRef = useRef<BiquadFilterNode | null>(null);
  const presenceEqRef = useRef<BiquadFilterNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const echoWetGainRef = useRef<GainNode | null>(null);
  const echoFeedbackRef = useRef<GainNode | null>(null);
  const reverbWetGainRef = useRef<GainNode | null>(null);
  const mixBusRef = useRef<GainNode | null>(null);
  const limiterRef = useRef<DynamicsCompressorNode | null>(null);
  const webrtcDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const monitorConnectedRef = useRef(false);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const analysisTimerRef = useRef<number | null>(null);
  const audioModeRef = useRef<'none' | 'passive' | 'dsp'>('none');
  const scoringSessionRef = useRef<VocalScoringSession>(new VocalScoringSession());
  const lastEmitRef = useRef<number>(0);
  const lastEmittedSingingRef = useRef<boolean>(false);
  const lastUiTickRef = useRef<number>(0);
  const lastUiLevelRef = useRef<number>(0);
  const lastFrameRef = useRef<number>(0);
  const lastStatsSignatureRef = useRef<string>('');

  const presetRef = useRef<VocalPresetId>(preset);
  const monitorEnabledRef = useRef<boolean>(monitorEnabled);
  const scoringEnabledRef = useRef<boolean>(scoringEnabled);
  const micModeRef = useRef<MicAudioMode>(micMode);
  const selectedDeviceIdRef = useRef<string>(selectedDeviceId);
  const settingsRef = useRef<AudioSettings>(settings);
  const onChangeRef = useRef(onVocalStateChange);

  useEffect(() => {
    onChangeRef.current = onVocalStateChange;
  }, [onVocalStateChange]);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    monitorEnabledRef.current = monitorEnabled;
  }, [monitorEnabled]);

  useEffect(() => {
    scoringEnabledRef.current = scoringEnabled;
  }, [scoringEnabled]);

  useEffect(() => {
    micModeRef.current = micMode;
  }, [micMode]);

  useEffect(() => {
    selectedDeviceIdRef.current = selectedDeviceId;
  }, [selectedDeviceId]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Liệt kê danh sách micro đầu vào để người dùng né mic Bluetooth Hands-Free hoặc đổi jack
  // @trace: REQ-012
  const refreshDevices = useCallback(async (): Promise<AudioInputDevice[]> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs: AudioInputDevice[] = devices
        .filter((d) => d.kind === 'audioinput' && d.deviceId)
        .map((d, idx) => {
          const label = d.label || `Micro ${idx + 1}`;
          return {
            deviceId: d.deviceId,
            label,
            isBluetoothHandsFree: BLUETOOTH_MIC_RE.test(label),
          };
        });
      setAudioDevices(inputs);
      return inputs;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    const onChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', onChange);
    };
  }, [refreshDevices]);

  // Smoothly wire/unwire processed vocal bus (sau limiter) tới ctx.destination khi Monitor BẬT
  // @trace: REQ-012
  const applyMonitorRouting = useCallback((enabled: boolean) => {
    const ctx = audioCtxRef.current;
    const sourceNode = limiterRef.current ?? mixBusRef.current;
    const monitorGain = monitorGainRef.current;
    if (!ctx || !sourceNode || !monitorGain) return;

    const now = ctx.currentTime;
    if (enabled) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (!monitorConnectedRef.current) {
        try {
          sourceNode.connect(monitorGain);
          monitorGain.connect(ctx.destination);
          monitorConnectedRef.current = true;
        } catch {
          // ignore duplicate connection errors
        }
      }
      monitorGain.gain.cancelScheduledValues(now);
      monitorGain.gain.setTargetAtTime(0.65, now, 0.03);
    } else if (monitorConnectedRef.current) {
      monitorGain.gain.cancelScheduledValues(now);
      monitorGain.gain.setTargetAtTime(0, now, 0.02);
      try {
        sourceNode.disconnect(monitorGain);
        monitorGain.disconnect(ctx.destination);
      } catch {
        // ignore already disconnected errors
      }
      monitorConnectedRef.current = false;
    }
  }, []);

  // @trace: REQ-005, REQ-012
  const applyAudioParams = useCallback((nextSettings: AudioSettings, nextPresetId: VocalPresetId) => {
    const ctx = audioCtxRef.current;
    const presetCfg = VOCAL_PRESET_MAP[nextPresetId];
    const echoRatio = nextSettings.echoLevel / 100;
    const reverbRatio = presetCfg.reverbLevel / 100;
    const gainValue = nextSettings.micVolume / 100;
    const wetEcho = echoRatio * 0.28;
    const feedback = Math.min(0.38, echoRatio * 0.36);
    const wetReverb = reverbRatio * 0.28;

    if (ctx) {
      const now = ctx.currentTime;
      const tc = 0.04;
      gainNodeRef.current?.gain.setTargetAtTime(gainValue, now, tc);
      echoWetGainRef.current?.gain.setTargetAtTime(wetEcho, now, tc);
      echoFeedbackRef.current?.gain.setTargetAtTime(feedback, now, tc);
      reverbWetGainRef.current?.gain.setTargetAtTime(wetReverb, now, tc);
      highpassRef.current?.frequency.setTargetAtTime(presetCfg.highpassHz, now, tc);
      presenceEqRef.current?.gain.setTargetAtTime(presetCfg.presenceGainDb, now, tc);
    } else {
      if (gainNodeRef.current) gainNodeRef.current.gain.value = gainValue;
      if (echoWetGainRef.current) echoWetGainRef.current.gain.value = wetEcho;
      if (echoFeedbackRef.current) echoFeedbackRef.current.gain.value = feedback;
      if (reverbWetGainRef.current) reverbWetGainRef.current.gain.value = wetReverb;
    }
  }, []);

  // Giải phóng sạch AudioContext/DSP graph hoặc passive analyser (không tắt streamRef gốc)
  // @trace: REQ-005, REQ-012, REQ-014
  const teardownDspGraph = useCallback(() => {
    if (analysisTimerRef.current !== null) {
      window.clearInterval(analysisTimerRef.current);
      analysisTimerRef.current = null;
    }
    const sourceNode = limiterRef.current ?? mixBusRef.current;
    if (monitorConnectedRef.current && sourceNode && monitorGainRef.current) {
      try {
        sourceNode.disconnect(monitorGainRef.current);
        monitorGainRef.current.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    monitorConnectedRef.current = false;

    if (webrtcDestRef.current) {
      try {
        sourceNode?.disconnect(webrtcDestRef.current);
        webrtcDestRef.current.stream.getTracks().forEach((track) => track.stop());
      } catch {
        // ignore disconnect errors
      }
      webrtcDestRef.current = null;
    }

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    highpassRef.current = null;
    presenceEqRef.current = null;
    gainNodeRef.current = null;
    echoWetGainRef.current = null;
    echoFeedbackRef.current = null;
    reverbWetGainRef.current = null;
    mixBusRef.current = null;
    limiterRef.current = null;
    monitorGainRef.current = null;
    analyserRef.current = null;
    audioModeRef.current = 'none';
  }, []);

  // Vòng lặp phân tích cao độ (pitch) & VU meter chạy nhẹ ở ~12Hz (setInterval 85ms)
  // @trace: REQ-005, REQ-012, REQ-014
  const startAnalysisLoop = useCallback((ctx: AudioContext, analyser: AnalyserNode) => {
    if (analysisTimerRef.current !== null) {
      window.clearInterval(analysisTimerRef.current);
      analysisTimerRef.current = null;
    }

    const bufSize = analyser.fftSize;
    const floatBuffer = new Float32Array(bufSize);
    const byteBuffer = new Uint8Array(bufSize);
    const supportsFloat = typeof analyser.getFloatTimeDomainData === 'function';
    lastFrameRef.current = performance.now();

    analysisTimerRef.current = window.setInterval(() => {
      if (!analyserRef.current) return;
      const now = performance.now();
      const dt = Math.min(0.25, Math.max(0.02, (now - lastFrameRef.current) * 0.001));
      lastFrameRef.current = now;

      if (supportsFloat) {
        analyserRef.current.getFloatTimeDomainData(floatBuffer);
      } else {
        analyserRef.current.getByteTimeDomainData(byteBuffer);
        for (let i = 0; i < byteBuffer.length; i++) {
          floatBuffer[i] = (byteBuffer[i] - 128) / 128;
        }
      }

      let sumSq = 0;
      for (let i = 0; i < floatBuffer.length; i++) {
        const s = floatBuffer[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / floatBuffer.length);
      const level = Math.min(1, rms * 3.8);

      let nextStats: VocalLiveStats | null = null;
      if (scoringEnabledRef.current) {
        nextStats = scoringSessionRef.current.pushFrame(floatBuffer, ctx.sampleRate, dt);
      }

      // Quantized 8-step UI meter & throttled stats update (max ~8Hz) to prevent re-render storms
      if (now - lastUiTickRef.current >= 120) {
        lastUiTickRef.current = now;
        const quantized = Math.round(level * 8) / 8;
        if (quantized !== lastUiLevelRef.current) {
          lastUiLevelRef.current = quantized;
          setMicLevel(quantized);
        }
        if (nextStats) {
          const sig = `${nextStats.score}:${nextStats.grade}:${nextStats.noteName ?? ''}:${nextStats.isOnPitch ? 1 : 0}:${nextStats.hasEnoughData ? 1 : 0}:${Math.floor(nextStats.voicedSeconds)}`;
          if (sig !== lastStatsSignatureRef.current) {
            lastStatsSignatureRef.current = sig;
            setVocalStats(nextStats);
          }
        }
      }

      // Emit vocal:state ONLY when singing toggles OR every 1.5s while actively singing
      const isCurrentlySinging = level > 0.08;
      const stateToggled = isCurrentlySinging !== lastEmittedSingingRef.current;
      if (stateToggled || (isCurrentlySinging && now - lastEmitRef.current > 1500)) {
        lastEmitRef.current = now;
        lastEmittedSingingRef.current = isCurrentlySinging;
        onChangeRef.current?.({
          isSinging: isCurrentlySinging,
          isMuted: false,
          micLevel: Number(level.toFixed(2)),
        });
      }
    }, 85);
  }, []);

  // Gắn passive read-only analyser cho chế độ Mộc (stream gốc vẫn đi thẳng vào WebRTC, ZERO DSP!)
  // @trace: REQ-012, REQ-014
  const attachPassiveAnalyser = useCallback(
    async (stream: MediaStream) => {
      teardownDspGraph();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      audioModeRef.current = 'passive';

      // Keep untouched direct mic stream for crystal-clear WebRTC transmission
      setActiveStream(stream);
      startAnalysisLoop(ctx, analyser);
    },
    [startAnalysisLoop, teardownDspGraph]
  );

  // Gắn chuỗi DSP gọn nhẹ (chỉ chạy khi người dùng bật Preset có hiệu ứng hoặc Monitor BẬT)
  // @trace: REQ-005, REQ-012
  const attachDspGraph = useCallback(
    async (stream: MediaStream) => {
      teardownDspGraph();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const currentSettings = settingsRef.current;
      const presetCfg = VOCAL_PRESET_MAP[presetRef.current];

      // 1) Highpass filter (85Hz–95Hz) to remove low-end mic rumble/pops
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = presetCfg.highpassHz;
      highpass.Q.value = 0.707;

      // 2) Vocal Presence EQ peaking filter (~3.2kHz) for studio clarity
      const presenceEq = ctx.createBiquadFilter();
      presenceEq.type = 'peaking';
      presenceEq.frequency.value = 3200;
      presenceEq.Q.value = 1.4;
      presenceEq.gain.value = presetCfg.presenceGainDb;

      // 3) Master Mic Gain
      const gainNode = ctx.createGain();
      gainNode.gain.value = currentSettings.micVolume / 100;

      // 4) Mix bus combining dry + echo + room reverb
      const mixBus = ctx.createGain();
      mixBus.gain.value = 0.85;

      // 5) Warm Echo Feedback Delay bus with 2.6kHz Lowpass to eliminate metallic static
      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.21;
      const echoLowpass = ctx.createBiquadFilter();
      echoLowpass.type = 'lowpass';
      echoLowpass.frequency.value = 2600;
      const echoFeedback = ctx.createGain();
      const echoWet = ctx.createGain();
      const echoRatio = currentSettings.echoLevel / 100;
      echoFeedback.gain.value = Math.min(0.38, echoRatio * 0.36);
      echoWet.gain.value = echoRatio * 0.28;

      // 6) Lightweight Synthetic ConvolverNode Room Reverb (0.65s = ~3x lower CPU)
      const convolver = ctx.createConvolver();
      convolver.buffer = createReverbImpulseResponse(ctx, 0.65, 3.2);
      const reverbWet = ctx.createGain();
      reverbWet.gain.value = (presetCfg.reverbLevel / 100) * 0.28;

      // 7) Safety Limiter (DynamicsCompressorNode) prevents digital clipping (>0 dBFS)
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 12;
      limiter.ratio.value = 14;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;

      // 8) Isolated Monitor Gain (connected to ctx.destination ONLY when monitorEnabled is ON)
      const monitorGain = ctx.createGain();
      monitorGain.gain.value = 0;

      // 9) Analyser for real-time pitch scoring & VU meter
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;

      // Connect graph
      source.connect(highpass);
      highpass.connect(presenceEq);
      presenceEq.connect(gainNode);

      // Dry path
      gainNode.connect(mixBus);

      // Filtered Echo path
      gainNode.connect(delayNode);
      delayNode.connect(echoLowpass);
      echoLowpass.connect(echoFeedback);
      echoFeedback.connect(delayNode);
      echoLowpass.connect(echoWet);
      echoWet.connect(mixBus);

      // Room Reverb path
      gainNode.connect(convolver);
      convolver.connect(reverbWet);
      reverbWet.connect(mixBus);

      // Safety Limiter feeds analyser, WebRTC export, and gated headphone monitor
      mixBus.connect(limiter);
      limiter.connect(analyser);

      const webrtcDest =
        typeof ctx.createMediaStreamDestination === 'function'
          ? ctx.createMediaStreamDestination()
          : null;
      if (webrtcDest) {
        limiter.connect(webrtcDest);
      }

      audioCtxRef.current = ctx;
      highpassRef.current = highpass;
      presenceEqRef.current = presenceEq;
      gainNodeRef.current = gainNode;
      echoWetGainRef.current = echoWet;
      echoFeedbackRef.current = echoFeedback;
      reverbWetGainRef.current = reverbWet;
      mixBusRef.current = mixBus;
      limiterRef.current = limiter;
      webrtcDestRef.current = webrtcDest;
      monitorGainRef.current = monitorGain;
      analyserRef.current = analyser;
      monitorConnectedRef.current = false;
      audioModeRef.current = 'dsp';

      if (monitorEnabledRef.current) {
        applyMonitorRouting(true);
      }

      setActiveStream(webrtcDest ? webrtcDest.stream : stream);
      startAnalysisLoop(ctx, analyser);
    },
    [applyMonitorRouting, startAnalysisLoop, teardownDspGraph]
  );

  const stopMic = useCallback(() => {
    teardownDspGraph();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setActiveStream(null);
    setIsMicActive(false);
    setIsBluetoothHandsFreeActive(false);
    setMicLevel(0);
    lastUiLevelRef.current = 0;
    lastEmittedSingingRef.current = false;
    onChangeRef.current?.({ isSinging: false, isMuted: true, micLevel: 0 });
  }, [teardownDspGraph]);

  // Khởi động stream micro (chế độ 'raw' mặc định = ZERO AudioContext / ZERO DSP overhead)
  // @trace: REQ-005, REQ-012
  const startMic = useCallback(async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Trình duyệt hiện tại không hỗ trợ truy cập micro trực tiếp.');
      return;
    }

    try {
      const devices = await refreshDevices();
      const chosenId = selectedDeviceIdRef.current;
      const mode = micModeRef.current;

      // Native sample-rate/channel constraints (removed channelCount: 1 to avoid WASAPI resampling)
      const audioConstraints: MediaTrackConstraints =
        mode === 'hifi'
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            }
          : {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: false,
            };

      if (chosenId !== 'auto') {
        audioConstraints.deviceId = { ideal: chosenId };
      } else if (
        devices.some((d) => d.deviceId === 'default' && d.isBluetoothHandsFree)
      ) {
        const nonBluetooth = devices.find(
          (d) =>
            !d.isBluetoothHandsFree &&
            d.deviceId !== 'default' &&
            d.deviceId !== 'communications'
        );
        if (nonBluetooth) {
          audioConstraints.deviceId = { ideal: nonBluetooth.deviceId };
        }
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      const activeTrack = stream.getAudioTracks()[0];
      const trackLabel = activeTrack?.label || '';
      setIsBluetoothHandsFreeActive(BLUETOOTH_MIC_RE.test(trackLabel));
      void refreshDevices();

      streamRef.current = stream;
      setIsMicActive(true);

      const needsDsp = presetRef.current !== 'raw' || monitorEnabledRef.current;
      if (needsDsp) {
        await attachDspGraph(stream);
        lastEmittedSingingRef.current = false;
        lastEmitRef.current = performance.now();
        onChangeRef.current?.({ isSinging: false, isMuted: false, micLevel: 0 });
      } else if (scoringEnabledRef.current) {
        // Passive read-only pitch scoring on default Mộc mode (ZERO DSP processing!)
        await attachPassiveAnalyser(stream);
        lastEmittedSingingRef.current = false;
        lastEmitRef.current = performance.now();
        onChangeRef.current?.({ isSinging: false, isMuted: false, micLevel: 0 });
      } else {
        // Pure zero-AudioContext direct stream for maximum compatibility
        teardownDspGraph();
        setActiveStream(stream);
        setMicLevel(0.25);
        lastUiLevelRef.current = 0.25;
        lastEmittedSingingRef.current = true;
        lastEmitRef.current = performance.now();
        onChangeRef.current?.({ isSinging: true, isMuted: false, micLevel: 0.25 });
      }
    } catch (err) {
      const domErr = err as DOMException;
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setError('Bạn đã từ chối quyền Micro. Hãy cấp quyền trên thanh địa chỉ để cầm mic hát nhé!');
      } else if (domErr?.name === 'NotFoundError') {
        setError('Không tìm thấy thiết bị micro nào đang kết nối với máy của bạn.');
      } else {
        setError('Không thể kích hoạt micro lúc này. Bạn vẫn có thể nghe nhạc & tương tác bình thường.');
      }
      stopMic();
    }
  }, [attachDspGraph, attachPassiveAnalyser, refreshDevices, stopMic, teardownDspGraph]);

  const toggleMic = useCallback(async () => {
    if (streamRef.current) {
      stopMic();
      return;
    }
    await startMic();
  }, [startMic, stopMic]);

  const setMicMode = useCallback(
    (nextMode: MicAudioMode) => {
      if (micModeRef.current === nextMode) return;
      micModeRef.current = nextMode;
      setMicModeState(nextMode);
      if (streamRef.current) {
        stopMic();
        void startMic();
      }
    },
    [startMic, stopMic]
  );

  const setSelectedDeviceId = useCallback(
    (nextDeviceId: string) => {
      if (selectedDeviceIdRef.current === nextDeviceId) return;
      selectedDeviceIdRef.current = nextDeviceId;
      setSelectedDeviceIdState(nextDeviceId);
      if (streamRef.current) {
        stopMic();
        void startMic();
      }
    },
    [startMic, stopMic]
  );

  const updateSettings = useCallback(
    (partial: Partial<AudioSettings>) => {
      setSettings((prev) => {
        const next = clampAudioSettings({ ...prev, ...partial });
        settingsRef.current = next;
        applyAudioParams(next, presetRef.current);
        return next;
      });
    },
    [applyAudioParams]
  );

  // Đồng bộ chế độ AudioContext (none / passive / dsp) khi bật tắt Preset, Monitor hoặc Chấm điểm
  // @trace: REQ-005, REQ-012, REQ-014
  const syncAudioPipeline = useCallback(
    (nextPresetId: VocalPresetId, nextMonitor: boolean, nextScoring: boolean) => {
      const activeMic = streamRef.current;
      if (!activeMic) return;
      const needsDsp = nextPresetId !== 'raw' || nextMonitor;
      if (needsDsp) {
        if (audioModeRef.current !== 'dsp') {
          void attachDspGraph(activeMic);
        } else {
          applyAudioParams(settingsRef.current, nextPresetId);
          applyMonitorRouting(nextMonitor);
        }
      } else if (nextScoring) {
        if (audioModeRef.current !== 'passive') {
          void attachPassiveAnalyser(activeMic);
        }
      } else {
        teardownDspGraph();
        setActiveStream(activeMic);
        setMicLevel(0.25);
        lastUiLevelRef.current = 0.25;
      }
    },
    [applyAudioParams, applyMonitorRouting, attachDspGraph, attachPassiveAnalyser, teardownDspGraph]
  );

  const setPreset = useCallback(
    (nextPresetId: VocalPresetId) => {
      const cfg = VOCAL_PRESET_MAP[nextPresetId];
      if (!cfg) return;
      presetRef.current = nextPresetId;
      setPresetState(nextPresetId);

      const nextSettings = clampAudioSettings({
        ...settingsRef.current,
        micVolume: cfg.micVolume,
        echoLevel: cfg.echoLevel,
      });
      settingsRef.current = nextSettings;
      setSettings(nextSettings);

      syncAudioPipeline(nextPresetId, monitorEnabledRef.current, scoringEnabledRef.current);
    },
    [syncAudioPipeline]
  );

  const setMonitorEnabled = useCallback(
    (enabled: boolean) => {
      monitorEnabledRef.current = enabled;
      setMonitorEnabledState(enabled);

      if (streamRef.current) {
        syncAudioPipeline(presetRef.current, enabled, scoringEnabledRef.current);
      } else {
        applyMonitorRouting(enabled);
      }
    },
    [applyMonitorRouting, syncAudioPipeline]
  );

  const toggleMonitor = useCallback(() => {
    setMonitorEnabled(!monitorEnabledRef.current);
  }, [setMonitorEnabled]);

  const setScoringEnabled = useCallback(
    (enabled: boolean) => {
      scoringEnabledRef.current = enabled;
      setScoringEnabledState(enabled);
      try {
        window.localStorage.setItem(SCORING_ENABLED_KEY, String(enabled));
      } catch {
        // ignore storage failures
      }
      if (!enabled) {
        scoringSessionRef.current.reset();
        lastStatsSignatureRef.current = '';
        setVocalStats(createEmptyVocalStats());
      }
      syncAudioPipeline(presetRef.current, monitorEnabledRef.current, enabled);
    },
    [syncAudioPipeline]
  );

  const toggleScoring = useCallback(() => {
    setScoringEnabled(!scoringEnabledRef.current);
  }, [setScoringEnabled]);

  const buildScoreReport = useCallback((meta: ScoreReportMeta): VocalScoreReport | null => {
    if (!scoringEnabledRef.current) return null;
    return scoringSessionRef.current.buildReport(meta);
  }, []);

  const resetVocalScore = useCallback(() => {
    scoringSessionRef.current.reset();
    lastStatsSignatureRef.current = '';
    setVocalStats(createEmptyVocalStats());
  }, []);

  useEffect(() => {
    return () => {
      stopMic();
    };
  }, [stopMic]);

  return {
    isMicActive,
    isSinging: isMicActive && micLevel > 0.08,
    micLevel,
    error,
    settings,
    toggleMic,
    forceMute: stopMic,
    updateSettings,
    clearError: () => setError(null),
    activeStream,
    preset,
    setPreset,
    monitorEnabled,
    setMonitorEnabled,
    toggleMonitor,
    vocalScore: vocalStats.score,
    vocalStats,
    scoringEnabled,
    setScoringEnabled,
    toggleScoring,
    buildScoreReport,
    resetVocalScore,
    micMode,
    setMicMode,
    audioDevices,
    selectedDeviceId,
    setSelectedDeviceId,
    isBluetoothHandsFreeActive,
  };
}
