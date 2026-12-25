// @trace: REQ-014
import type {
  VocalGrade,
  VocalLiveStats,
  VocalScoreBreakdown,
  VocalScoreReport,
} from './types';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export interface PitchFrameResult {
  isVoiced: boolean;
  hz: number | null;
  midi: number | null;
  noteName: string | null;
  centsOff: number;
  periodicity: number;
  rms: number;
}

export interface ScoreReportMeta {
  userId: string;
  userName: string;
  userColor: string;
  trackId: string;
  trackTitle: string;
}

/**
 * Đổi số nốt MIDI sang tên nốt nhạc (VD: 69 -> 'A4', 60 -> 'C4').
 */
// @trace: REQ-014
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

/**
 * Xếp hạng và danh hiệu karaoke theo thang điểm chuẩn 0–100.
 */
// @trace: REQ-014
export function getVocalRank(score: number): { grade: VocalGrade; title: string } {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  if (s >= 93) return { grade: 'S+', title: 'Siêu Sao Sân Khấu 🌟' };
  if (s >= 86) return { grade: 'S', title: 'Giọng Ca Vàng 🏆' };
  if (s >= 78) return { grade: 'A', title: 'Ca Sĩ Triển Vọng 🎤' };
  if (s >= 68) return { grade: 'B', title: 'Giọng Hát Truyền Cảm ✨' };
  if (s >= 55) return { grade: 'C', title: 'Nhiệt Tình Quẩy Hết Mình 🔥' };
  return { grade: 'D', title: 'Cần Thêm Chút Hơi Nha 💪' };
}

/**
 * Tạo giá trị thống kê trống khi chưa có dữ liệu hát hoặc sau khi reset bài mới.
 */
// @trace: REQ-014
export function createEmptyVocalStats(): VocalLiveStats {
  return {
    score: 0,
    grade: 'D',
    noteName: null,
    centsOff: 50,
    isOnPitch: false,
    voicedSeconds: 0,
    hasEnoughData: false,
    breakdown: {
      pitchAccuracy: 0,
      stability: 0,
      toneClarity: 0,
      expression: 0,
    },
  };
}

/**
 * Phát hiện cao độ (pitch) giọng hát thời gian thực bằng autocorrelation chuẩn hóa
 * có nội suy parabol và decimation 2x để chạy siêu nhẹ trên trình duyệt.
 */
// @trace: REQ-014
export function detectPitchFrame(
  samples: Float32Array,
  sampleRate: number
): PitchFrameResult {
  if (!samples || samples.length < 256 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: 0,
      rms: 0,
    };
  }

  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / samples.length);

  if (!Number.isFinite(rms) || rms < 0.018) {
    return {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: 0,
      rms: Number.isFinite(rms) ? rms : 0,
    };
  }

  // Decimate 2x for ~4x lower CPU when sampleRate >= 32kHz and buffer is large enough
  let work: Float32Array;
  let effRate: number;
  if (sampleRate >= 32000 && samples.length >= 1024) {
    const halfLen = Math.floor(samples.length / 2);
    work = new Float32Array(halfLen);
    for (let i = 0; i < halfLen; i++) {
      work[i] = 0.5 * (samples[2 * i] + samples[2 * i + 1]);
    }
    effRate = sampleRate / 2;
  } else {
    work = samples;
    effRate = sampleRate;
  }

  // Remove DC offset so autocorrelation peak isn't skewed
  let mean = 0;
  for (let i = 0; i < work.length; i++) {
    mean += work[i];
  }
  mean /= work.length;
  if (Math.abs(mean) > 1e-4) {
    const centered = new Float32Array(work.length);
    for (let i = 0; i < work.length; i++) {
      centered[i] = work[i] - mean;
    }
    work = centered;
  }

  const windowLen = Math.floor(work.length / 2);
  const minLag = Math.max(2, Math.floor(effRate / 988)); // B5 (~988 Hz)
  const maxLag = Math.min(windowLen - 1, Math.ceil(effRate / 82)); // E2 (~82 Hz)
  if (maxLag <= minLag + 2) {
    return {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: 0,
      rms,
    };
  }

  const corrLen = maxLag + 2;
  const corr = new Float32Array(corrLen);
  let globalMax = 0;

  for (let tau = minLag; tau <= maxLag; tau++) {
    let cross = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i < windowLen; i++) {
      const a = work[i];
      const b = work[i + tau];
      cross += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const denom = Math.sqrt(e1 * e2);
    const r = denom > 1e-12 ? cross / denom : 0;
    corr[tau] = r;
    if (r > globalMax) globalMax = r;
  }

  if (globalMax < 0.58) {
    return {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: Math.max(0, globalMax),
      rms,
    };
  }

  // Pick the FIRST strong local peak to avoid octave-doubling errors
  const threshold = Math.max(0.58, globalMax * 0.88);
  let bestLag = -1;
  for (let tau = minLag + 1; tau < maxLag; tau++) {
    const val = corr[tau];
    if (val >= threshold && val >= corr[tau - 1] && val >= corr[tau + 1]) {
      bestLag = tau;
      break;
    }
  }
  if (bestLag === -1) {
    // Fallback to global maximum inside range
    let maxIdx = minLag;
    for (let tau = minLag + 1; tau <= maxLag; tau++) {
      if (corr[tau] > corr[maxIdx]) maxIdx = tau;
    }
    bestLag = maxIdx;
  }

  // Parabolic interpolation around bestLag for sub-sample frequency precision
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = corr[bestLag - 1];
    const y1 = corr[bestLag];
    const y2 = corr[bestLag + 1];
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-9) {
      const delta = 0.5 * (y0 - y2) / denom;
      if (Math.abs(delta) < 1) {
        refinedLag = bestLag + delta;
      }
    }
  }

  const hz = effRate / refinedLag;
  if (!Number.isFinite(hz) || hz < 75 || hz > 1050) {
    return {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: Math.max(0, corr[bestLag]),
      rms,
    };
  }

  const midi = 69 + 12 * Math.log2(hz / 440);
  const nearest = Math.round(midi);
  const centsOff = Math.abs((midi - nearest) * 100);

  return {
    isVoiced: true,
    hz,
    midi,
    noteName: midiToNoteName(nearest),
    centsOff,
    periodicity: Math.max(0, Math.min(1, corr[bestLag])),
    rms,
  };
}

function clamp100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Phiên chấm điểm giọng hát Karaoke 0–100 cho một bài hát:
 * đánh giá chuẩn cao độ (pitch), độ giữ nốt ổn định (stability),
 * độ vang/rõ giọng (tone clarity) và cảm xúc/nhịp hát (expression).
 */
// @trace: REQ-014
export class VocalScoringSession {
  private voicedSeconds = 0;
  private pitchSum = 0;
  private stabilitySum = 0;
  private stabilityCount = 0;
  private claritySum = 0;
  private rmsSum = 0;
  private rmsSqSum = 0;
  private sustainedCount = 0;
  private voicedFrames = 0;
  private lastMidi: number | null = null;
  private currentNoteHoldSec = 0;
  private lastFrame: PitchFrameResult = {
    isVoiced: false,
    hz: null,
    midi: null,
    noteName: null,
    centsOff: 50,
    periodicity: 0,
    rms: 0,
  };

  // @trace: REQ-014
  reset(): void {
    this.voicedSeconds = 0;
    this.pitchSum = 0;
    this.stabilitySum = 0;
    this.stabilityCount = 0;
    this.claritySum = 0;
    this.rmsSum = 0;
    this.rmsSqSum = 0;
    this.sustainedCount = 0;
    this.voicedFrames = 0;
    this.lastMidi = null;
    this.currentNoteHoldSec = 0;
    this.lastFrame = {
      isVoiced: false,
      hz: null,
      midi: null,
      noteName: null,
      centsOff: 50,
      periodicity: 0,
      rms: 0,
    };
  }

  // @trace: REQ-014
  pushFrame(samples: Float32Array, sampleRate: number, dtSec: number): VocalLiveStats {
    const dt = Math.max(0.02, Math.min(0.25, Number.isFinite(dtSec) ? dtSec : 0.085));
    const frame = detectPitchFrame(samples, sampleRate);
    this.lastFrame = frame;

    if (frame.isVoiced && frame.midi !== null) {
      this.voicedSeconds += dt;
      this.voicedFrames += 1;

      // 1) Pitch accuracy: tolerate up to 10 cents natural tuning variance
      const pitchScore = Math.max(35, 100 - Math.max(0, frame.centsOff - 10) * 1.45);
      this.pitchSum += pitchScore;

      // 2) Stability & held notes (allow natural vibrato up to ~65 cents / 0.75 semitone)
      if (this.lastMidi !== null) {
        const deltaSemi = Math.abs(frame.midi - this.lastMidi);
        if (deltaSemi <= 0.75) {
          this.currentNoteHoldSec += dt;
          const stabilityScore = Math.max(40, 100 - Math.max(0, deltaSemi - 0.18) * 95);
          this.stabilitySum += stabilityScore;
          this.stabilityCount += 1;
          if (this.currentNoteHoldSec >= 0.25) {
            this.sustainedCount += 1;
          }
        } else {
          this.currentNoteHoldSec = 0;
        }
      }

      // 3) Tone clarity: periodicity mapped from [0.58..0.95] -> [58..100], slight penalty for clipping/faint
      const baseClarity = 58 + Math.min(1, Math.max(0, (frame.periodicity - 0.58) / 0.37)) * 42;
      let penalty = 0;
      if (frame.rms > 0.65) penalty += 10;
      else if (frame.rms < 0.025) penalty += 8;
      this.claritySum += Math.max(35, baseClarity - penalty);

      // 4) Dynamics for expression
      this.rmsSum += frame.rms;
      this.rmsSqSum += frame.rms * frame.rms;
      this.lastMidi = frame.midi;
    } else {
      this.currentNoteHoldSec = 0;
    }

    return this.getStats();
  }

  private computeBreakdown(): VocalScoreBreakdown {
    if (this.voicedFrames === 0) {
      return {
        pitchAccuracy: 0,
        stability: 0,
        toneClarity: 0,
        expression: 0,
      };
    }

    const sustainedRatio = this.sustainedCount / this.voicedFrames;
    const rawPitch = this.pitchSum / this.voicedFrames + Math.min(8, sustainedRatio * 12);
    const pitchAccuracy = clamp100(rawPitch);

    const stability =
      this.stabilityCount > 0
        ? clamp100(this.stabilitySum / this.stabilityCount)
        : clamp100(pitchAccuracy * 0.9);

    const toneClarity = clamp100(this.claritySum / this.voicedFrames);

    const meanRms = this.rmsSum / this.voicedFrames;
    const variance = Math.max(0, this.rmsSqSum / this.voicedFrames - meanRms * meanRms);
    const rmsStd = Math.sqrt(variance);
    const phrasingScore = Math.min(1, this.voicedSeconds / 15) * 65;
    const dynamicBonus = Math.min(35, rmsStd * 320);
    const expression = Math.max(35, clamp100(phrasingScore + dynamicBonus));

    return { pitchAccuracy, stability, toneClarity, expression };
  }

  // @trace: REQ-014
  getStats(): VocalLiveStats {
    const breakdown = this.computeBreakdown();
    const hasEnoughData = this.voicedSeconds >= 1.0;

    let score = 0;
    if (hasEnoughData) {
      const rawWeighted =
        0.4 * breakdown.pitchAccuracy +
        0.25 * breakdown.stability +
        0.2 * breakdown.toneClarity +
        0.15 * breakdown.expression;
      const ramp = 0.85 + 0.15 * Math.min(1, (this.voicedSeconds - 1) / 4);
      score = clamp100(rawWeighted * ramp);
    }

    const { grade } = getVocalRank(score);

    return {
      score,
      grade,
      noteName: this.lastFrame.isVoiced ? this.lastFrame.noteName : null,
      centsOff: Math.round(this.lastFrame.centsOff),
      isOnPitch: this.lastFrame.isVoiced && this.lastFrame.centsOff <= 28,
      voicedSeconds: Math.round(this.voicedSeconds * 10) / 10,
      hasEnoughData,
      breakdown,
    };
  }

  // @trace: REQ-014
  buildReport(meta: ScoreReportMeta): VocalScoreReport | null {
    if (this.voicedSeconds < 2.5) return null;
    const stats = this.getStats();
    const { grade, title } = getVocalRank(stats.score);
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `score-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    return {
      id,
      userId: meta.userId,
      userName: meta.userName,
      userColor: meta.userColor,
      trackId: meta.trackId,
      trackTitle: meta.trackTitle,
      score: stats.score,
      grade,
      title,
      voicedSeconds: stats.voicedSeconds,
      breakdown: stats.breakdown,
      timestamp: Date.now(),
    };
  }
}
