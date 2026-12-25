import { describe, expect, it } from 'vitest';
import {
  detectPitchFrame,
  getVocalRank,
  midiToNoteName,
  VocalScoringSession,
} from '../src/shared/vocalScoring';
import { validateVocalScoreSubmission } from '../src/shared/validators';

function makeSineWave(freqHz: number, sampleRate = 48000, length = 2048, amp = 0.28): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return buf;
}

function makeNoise(length = 2048, amp = 0.25): Float32Array {
  const buf = new Float32Array(length);
  // Deterministic pseudo-random LCG for reproducible tests
  let seed = 1337;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    buf[i] = ((seed / 0xffffffff) * 2 - 1) * amp;
  }
  return buf;
}

describe('Vocal Pitch Detection & Karaoke Scoring Engine — REQ-014', () => {
  it('converts MIDI note numbers to standard note labels', () => {
    expect(midiToNoteName(69)).toBe('A4');
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(64)).toBe('E4');
    expect(midiToNoteName(57)).toBe('A3');
  });

  it('maps scores to accurate Vietnamese karaoke grades and titles', () => {
    expect(getVocalRank(95).grade).toBe('S+');
    expect(getVocalRank(93).grade).toBe('S+');
    expect(getVocalRank(88).grade).toBe('S');
    expect(getVocalRank(80).grade).toBe('A');
    expect(getVocalRank(70).grade).toBe('B');
    expect(getVocalRank(60).grade).toBe('C');
    expect(getVocalRank(40).grade).toBe('D');
    expect(getVocalRank(-10).grade).toBe('D');
    expect(getVocalRank(150).grade).toBe('S+');
  });

  it('detects accurate pitch for pure vocal-range sine waves (A3, E4, A4)', () => {
    const a4 = detectPitchFrame(makeSineWave(440), 48000);
    expect(a4.isVoiced).toBe(true);
    expect(a4.noteName).toBe('A4');
    expect(a4.hz).toBeCloseTo(440, 0);
    expect(a4.centsOff).toBeLessThan(8);

    const a3 = detectPitchFrame(makeSineWave(220), 48000);
    expect(a3.isVoiced).toBe(true);
    expect(a3.noteName).toBe('A3');
    expect(a3.hz).toBeCloseTo(220, 0);
    expect(a3.centsOff).toBeLessThan(8);

    const e4 = detectPitchFrame(makeSineWave(329.63), 48000);
    expect(e4.isVoiced).toBe(true);
    expect(e4.noteName).toBe('E4');
    expect(e4.hz).toBeCloseTo(329.63, 0);
    expect(e4.centsOff).toBeLessThan(8);
  });

  it('rejects silence and unpitched white noise as unvoiced', () => {
    const silence = detectPitchFrame(new Float32Array(2048), 48000);
    expect(silence.isVoiced).toBe(false);
    expect(silence.noteName).toBeNull();

    const noise = detectPitchFrame(makeNoise(2048, 0.3), 48000);
    expect(noise.isVoiced).toBe(false);
    expect(noise.noteName).toBeNull();
  });

  it('scores steady on-pitch singing higher than shaky off-pitch singing', () => {
    const steadySession = new VocalScoringSession();
    const steadyFrame = makeSineWave(440, 48000, 2048, 0.28);
    for (let i = 0; i < 60; i++) {
      steadySession.pushFrame(steadyFrame, 48000, 0.1);
    }
    const steadyStats = steadySession.getStats();
    expect(steadyStats.hasEnoughData).toBe(true);
    expect(steadyStats.score).toBeGreaterThanOrEqual(85);
    expect(steadyStats.breakdown.pitchAccuracy).toBeGreaterThanOrEqual(90);

    const offPitchSession = new VocalScoringSession();
    // Alternating severely flat/sharp (~48 cents off pitch) with big unstable jumps
    const flatA4 = makeSineWave(427.5, 48000, 2048, 0.28); // ~50 cents flat
    const sharpG4 = makeSineWave(403.5, 48000, 2048, 0.28); // ~50 cents sharp
    for (let i = 0; i < 60; i++) {
      offPitchSession.pushFrame(i % 2 === 0 ? flatA4 : sharpG4, 48000, 0.1);
    }
    const offStats = offPitchSession.getStats();
    expect(offStats.hasEnoughData).toBe(true);
    expect(steadyStats.score).toBeGreaterThan(offStats.score + 15);
  });

  it('requires minimum voiced seconds before emitting score or report, and resets cleanly', () => {
    const session = new VocalScoringSession();
    const frame = makeSineWave(440);

    // 0.5s -> not enough data yet
    for (let i = 0; i < 5; i++) {
      session.pushFrame(frame, 48000, 0.1);
    }
    expect(session.getStats().hasEnoughData).toBe(false);
    expect(session.getStats().score).toBe(0);
    expect(
      session.buildReport({
        userId: 'u1',
        userName: 'Minh Anh',
        userColor: '#ec4899',
        trackId: 't1',
        trackTitle: 'Bài Test',
      })
    ).toBeNull();

    // Reach 3.0s -> valid report
    for (let i = 0; i < 25; i++) {
      session.pushFrame(frame, 48000, 0.1);
    }
    const report = session.buildReport({
      userId: 'u1',
      userName: 'Minh Anh',
      userColor: '#ec4899',
      trackId: 't1',
      trackTitle: 'Bài Test',
    });
    expect(report).not.toBeNull();
    expect(report!.score).toBeGreaterThanOrEqual(80);
    expect(report!.voicedSeconds).toBeGreaterThanOrEqual(2.5);

    // Reset clears everything cleanly for next track
    session.reset();
    expect(session.getStats().score).toBe(0);
    expect(session.getStats().voicedSeconds).toBe(0);
    expect(session.getStats().hasEnoughData).toBe(false);
  });

  it('validates vocal:score-submit payloads strictly', () => {
    const ok = validateVocalScoreSubmission({
      score: 91.4,
      voicedSeconds: 18.2,
      trackId: 'track-1',
      trackTitle: 'Bên Trên Tầng Lầu',
      breakdown: { pitchAccuracy: 94, stability: 90, toneClarity: 88, expression: 85 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.score).toBe(91);
    }

    expect(
      validateVocalScoreSubmission({
        score: 120,
        voicedSeconds: 10,
        trackId: 't1',
        trackTitle: 'Song',
      }).ok
    ).toBe(false);

    expect(
      validateVocalScoreSubmission({
        score: 85,
        voicedSeconds: 0.5,
        trackId: 't1',
        trackTitle: 'Song',
      }).ok
    ).toBe(false);

    expect(validateVocalScoreSubmission(null).ok).toBe(false);
  });
});
