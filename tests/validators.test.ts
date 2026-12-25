import { describe, expect, it } from 'vitest';
import {
  parseYouTubeId,
  sanitizeText,
  validateAudioSettings,
  validateAvatarColor,
  validateChatMessage,
  validateDisplayName,
  validateGender,
  validateOrderInput,
  validateReaction,
  validateRoomCode,
} from '../src/shared/validators';

describe('Validators — REQ-001 (Onboarding & Guest Profile)', () => {
  it('accepts valid display name and trims whitespace', () => {
    const res = validateDisplayName('   Tuấn Hưng   ');
    expect(res).toEqual({ ok: true, value: 'Tuấn Hưng' });
  });

  it('rejects empty or whitespace-only names', () => {
    expect(validateDisplayName('')).toMatchObject({ ok: false, error: { code: 'EMPTY_NAME' } });
    expect(validateDisplayName('   ')).toMatchObject({ ok: false, error: { code: 'EMPTY_NAME' } });
    expect(validateDisplayName(null)).toMatchObject({ ok: false, error: { code: 'EMPTY_NAME' } });
  });

  it('enforces 24-character upper boundary', () => {
    expect(validateDisplayName('a'.repeat(24)).ok).toBe(true);
    expect(validateDisplayName('a'.repeat(25))).toMatchObject({
      ok: false,
      error: { code: 'NAME_TOO_LONG' },
    });
  });

  it('validates gender and neon avatar color', () => {
    expect(validateGender('male')).toEqual({ ok: true, value: 'male' });
    expect(validateGender('female')).toEqual({ ok: true, value: 'female' });
    expect(validateGender('neutral')).toEqual({ ok: true, value: 'neutral' });
    expect(validateGender('robot')).toMatchObject({ ok: false, error: { code: 'INVALID_GENDER' } });

    expect(validateAvatarColor('#22D3EE')).toEqual({ ok: true, value: '#22d3ee' });
    expect(validateAvatarColor(undefined).ok).toBe(true);
    expect(validateAvatarColor('red')).toMatchObject({ ok: false, error: { code: 'INVALID_COLOR' } });
  });
});

describe('Validators — REQ-002 (Room Code)', () => {
  it('normalizes lowercase 6-char codes and rejects invalid inputs', () => {
    expect(validateRoomCode('ab12cd')).toEqual({ ok: true, value: 'AB12CD' });
    expect(validateRoomCode('ABCDE')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ROOM_CODE' },
    });
    expect(validateRoomCode('ABCDEFG')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ROOM_CODE' },
    });
    expect(validateRoomCode('AB-12C')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ROOM_CODE' },
    });
  });
});

describe('Validators — REQ-004 (YouTube URL & ID Parsing)', () => {
  it('extracts 11-char ID from all standard YouTube formats', () => {
    const id = 'knW7-x7Y7RE';
    expect(parseYouTubeId(id)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`https://www.youtube.com/watch?v=${id}`)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`https://youtu.be/${id}?t=42`)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`https://youtube.com/shorts/${id}`)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`https://www.youtube.com/embed/${id}`)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`https://music.youtube.com/watch?v=${id}`)).toEqual({ ok: true, value: id });
    expect(parseYouTubeId(`youtube.com/watch?v=${id}`)).toEqual({ ok: true, value: id });
  });

  it('rejects malformed or non-YouTube URLs', () => {
    expect(parseYouTubeId('')).toMatchObject({ ok: false, error: { code: 'INVALID_YOUTUBE_URL' } });
    expect(parseYouTubeId('https://example.com/watch?v=knW7-x7Y7RE')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_YOUTUBE_URL' },
    });
    expect(parseYouTubeId('https://youtube.com/watch?v=short')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_YOUTUBE_URL' },
    });
  });
});

describe('Validators — REQ-005 (Vocal Studio Audio Bounds)', () => {
  it('accepts valid range boundaries', () => {
    expect(validateAudioSettings({ micVolume: 0, echoLevel: 0, musicVolume: 0 }).ok).toBe(true);
    expect(validateAudioSettings({ micVolume: 200, echoLevel: 100, musicVolume: 100 }).ok).toBe(true);
  });

  it('rejects negative, NaN, Infinity, or out-of-range values', () => {
    expect(validateAudioSettings({ micVolume: -1, echoLevel: 30, musicVolume: 50 })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_AUDIO_RANGE' },
    });
    expect(validateAudioSettings({ micVolume: 201, echoLevel: 30, musicVolume: 50 })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_AUDIO_RANGE' },
    });
    expect(validateAudioSettings({ micVolume: 100, echoLevel: Number.NaN, musicVolume: 50 })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_AUDIO_RANGE' },
    });
    expect(validateAudioSettings({ micVolume: 100, echoLevel: 20, musicVolume: Number.POSITIVE_INFINITY })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_AUDIO_RANGE' },
    });
  });
});

describe('Validators — REQ-006 (Ephemeral Chat XSS & Reactions)', () => {
  it('escapes HTML payloads to prevent XSS', () => {
    expect(sanitizeText('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
    const res = validateChatMessage('  <b>Hi</b>  ');
    expect(res).toEqual({ ok: true, value: '&lt;b&gt;Hi&lt;/b&gt;' });
  });

  it('rejects empty or >300 char chat messages', () => {
    expect(validateChatMessage('   ')).toMatchObject({ ok: false, error: { code: 'EMPTY_MESSAGE' } });
    expect(validateChatMessage('x'.repeat(300)).ok).toBe(true);
    expect(validateChatMessage('x'.repeat(301))).toMatchObject({
      ok: false,
      error: { code: 'MESSAGE_TOO_LONG' },
    });
  });

  it('validates allowed 3D reaction emojis', () => {
    expect(validateReaction('🔥')).toEqual({ ok: true, value: '🔥' });
    expect(validateReaction('💀')).toMatchObject({ ok: false, error: { code: 'INVALID_REACTION' } });
  });
});

describe('Validators — REQ-007 (Virtual Bar Order Validation)', () => {
  it('accepts valid menu item and integer quantity 1..10', () => {
    const res = validateOrderInput('bia-thap', 3);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.item.id).toBe('bia-thap');
      expect(res.value.quantity).toBe(3);
    }
  });

  it('rejects unknown item, zero, negative, float, or >10 quantity', () => {
    expect(validateOrderInput('unknown-item', 1)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_MENU_ITEM' },
    });
    expect(validateOrderInput('bia-thap', 0)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_QUANTITY' },
    });
    expect(validateOrderInput('bia-thap', -2)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_QUANTITY' },
    });
    expect(validateOrderInput('bia-thap', 1.5)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_QUANTITY' },
    });
    expect(validateOrderInput('bia-thap', 11)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_QUANTITY' },
    });
  });
});
