import { describe, expect, it } from 'vitest';
import { AiCompanionService } from '../src/server/aiCompanion';

describe('AiCompanionService — REQ-008 (AI Bartender Companion)', () => {
  it('returns contextual Vietnamese reply with suggested karaoke tracks', async () => {
    const ai = new AiCompanionService({ dailyLimit: 5, geminiApiKey: '' });
    const res = await ai.reply({
      sessionId: 's1',
      roomCode: 'AB12CD',
      userName: 'An',
      message: 'Hôm nay hơi buồn, muốn hát nhạc suy',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.provider).toBe('local-companion');
      expect(res.value.remainingQuota).toBe(4);
      expect(res.value.suggestedTracks.length).toBeGreaterThan(0);
    }
  });

  it('caps sliding context window to 12 messages and clears on room exit', async () => {
    const ai = new AiCompanionService({
      dailyLimit: 20,
      maxContextMessages: 12,
      geminiApiKey: '',
    });

    for (let i = 0; i < 8; i++) {
      await ai.reply({
        sessionId: 's2',
        roomCode: 'XY99ZZ',
        userName: 'Vy',
        message: `Câu hỏi số ${i}`,
      });
    }

    expect(ai.getHistory('s2', 'XY99ZZ')).toHaveLength(12);
    ai.clearContext('s2', 'XY99ZZ');
    expect(ai.getHistory('s2', 'XY99ZZ')).toHaveLength(0);
  });

  it('enforces daily free quota and returns RATE_LIMIT_EXCEEDED', async () => {
    const ai = new AiCompanionService({ dailyLimit: 2, geminiApiKey: '' });
    expect(
      (
        await ai.reply({
          sessionId: 's3',
          roomCode: 'AA11BB',
          userName: 'Minh',
          message: 'Chào Vy ơi',
        })
      ).ok
    ).toBe(true);

    expect(
      (
        await ai.reply({
          sessionId: 's3',
          roomCode: 'AA11BB',
          userName: 'Minh',
          message: 'Gợi ý nhạc remix',
        })
      ).ok
    ).toBe(true);

    const exceeded = await ai.reply({
      sessionId: 's3',
      roomCode: 'AA11BB',
      userName: 'Minh',
      message: 'Thêm bài nữa',
    });
    expect(exceeded).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMIT_EXCEEDED' },
    });
  });

  it('rejects empty or oversized messages', async () => {
    const ai = new AiCompanionService({ dailyLimit: 5, geminiApiKey: '' });
    expect(
      await ai.reply({
        sessionId: 's4',
        roomCode: 'AA11BB',
        userName: 'Minh',
        message: '   ',
      })
    ).toMatchObject({ ok: false, error: { code: 'EMPTY_MESSAGE' } });

    expect(
      await ai.reply({
        sessionId: 's4',
        roomCode: 'AA11BB',
        userName: 'Minh',
        message: 'a'.repeat(301),
      })
    ).toMatchObject({ ok: false, error: { code: 'MESSAGE_TOO_LONG' } });
  });
});
