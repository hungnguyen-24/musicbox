import { ALLOWED_REACTIONS, AVATAR_NEON_COLORS, findBarItemById } from './catalog';
import type {
  AudioSettings,
  Gender,
  ReactionEmoji,
  ValidationResult,
  VirtualBarItem,
  VocalScoreBreakdown,
} from './types';

export const MAX_DISPLAY_NAME_LENGTH = 24;
export const MAX_CHAT_MESSAGE_LENGTH = 300;
export const MAX_ORDER_QUANTITY = 10;
export const MIN_ORDER_QUANTITY = 1;
export const ROOM_CODE_LENGTH = 6;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const ROOM_CODE_RE = /^[A-Z0-9]{6}$/;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Escape ký tự HTML đặc biệt nhằm chống XSS trong chat và hiển thị.
 */
// @trace: REQ-006
export function sanitizeText(raw: string): string {
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Kiểm tra và chuẩn hóa tên hiển thị (1..24 ký tự).
 */
// @trace: REQ-001
export function validateDisplayName(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: { code: 'EMPTY_NAME', message: 'Tên hiển thị không được để trống.' },
    };
  }
  const cleaned = raw.replace(CONTROL_CHARS_RE, '').trim();
  if (!cleaned) {
    return {
      ok: false,
      error: { code: 'EMPTY_NAME', message: 'Vui lòng nhập tên của bạn.' },
    };
  }
  if (cleaned.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      ok: false,
      error: {
        code: 'NAME_TOO_LONG',
        message: `Tên hiển thị tối đa ${MAX_DISPLAY_NAME_LENGTH} ký tự.`,
      },
    };
  }
  return { ok: true, value: cleaned };
}

/**
 * Kiểm tra giới tính avatar 3D hợp lệ.
 */
// @trace: REQ-001
export function validateGender(raw: unknown): ValidationResult<Gender> {
  if (raw === 'male' || raw === 'female' || raw === 'neutral') {
    return { ok: true, value: raw };
  }
  return {
    ok: false,
    error: { code: 'INVALID_GENDER', message: 'Giới tính không hợp lệ.' },
  };
}

/**
 * Kiểm tra màu neon avatar 3D hợp lệ (trả về màu mặc định khi bỏ trống).
 */
// @trace: REQ-001
export function validateAvatarColor(raw: unknown): ValidationResult<string> {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: AVATAR_NEON_COLORS[0] };
  }
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim())) {
    return { ok: true, value: raw.trim().toLowerCase() };
  }
  return {
    ok: false,
    error: { code: 'INVALID_COLOR', message: 'Mã màu avatar không hợp lệ.' },
  };
}

/**
 * Kiểm tra và chuẩn hóa mã phòng 6 ký tự (A-Z, 0-9).
 */
// @trace: REQ-002
export function validateRoomCode(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: { code: 'INVALID_ROOM_CODE', message: 'Mã phòng phải gồm 6 ký tự chữ hoặc số.' },
    };
  }
  const normalized = raw.trim().toUpperCase();
  if (!ROOM_CODE_RE.test(normalized)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ROOM_CODE',
        message: 'Mã phòng không hợp lệ (cần đúng 6 ký tự A-Z, 0-9).',
      },
    };
  }
  return { ok: true, value: normalized };
}

/**
 * Bóc tách YouTube video ID 11 ký tự từ mọi định dạng URL phổ biến hoặc ID trực tiếp.
 */
// @trace: REQ-004
export function parseYouTubeId(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: { code: 'INVALID_YOUTUBE_URL', message: 'Link hoặc ID YouTube không hợp lệ.' },
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: { code: 'INVALID_YOUTUBE_URL', message: 'Vui lòng dán link hoặc mã bài YouTube.' },
    };
  }

  if (YOUTUBE_ID_RE.test(trimmed)) {
    return { ok: true, value: trimmed };
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    if (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(candidateUrl)) {
      candidateUrl = `https://${candidateUrl}`;
    } else {
      return {
        ok: false,
        error: {
          code: 'INVALID_YOUTUBE_URL',
          message: 'Không nhận diện được link YouTube hợp lệ.',
        },
      };
    }
  }

  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

    let id: string | null = null;
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v');
      } else {
        const match = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
        id = match ? match[1] : null;
      }
    }

    if (id && YOUTUBE_ID_RE.test(id)) {
      return { ok: true, value: id };
    }
  } catch {
    // Fall through to error result
  }

  return {
    ok: false,
    error: {
      code: 'INVALID_YOUTUBE_URL',
      message: 'Link YouTube chưa đúng định dạng (ví dụ: youtube.com/watch?v=... hoặc youtu.be/...).',
    },
  };
}

/**
 * Kẹp thông số âm thanh vào khoảng an toàn cho Web Audio API.
 */
// @trace: REQ-005
export function clampAudioSettings(settings: AudioSettings): AudioSettings {
  const clamp = (val: number, min: number, max: number) =>
    Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : min;
  return {
    micVolume: clamp(settings.micVolume, 0, 200),
    echoLevel: clamp(settings.echoLevel, 0, 100),
    musicVolume: clamp(settings.musicVolume, 0, 100),
  };
}

/**
 * Kiểm tra nghiêm ngặt thông số phòng thu giọng hát (chặn số âm, NaN, Infinity, vượt biên).
 */
// @trace: REQ-005
export function validateAudioSettings(raw: Partial<AudioSettings>): ValidationResult<AudioSettings> {
  const micVolume = raw.micVolume;
  const echoLevel = raw.echoLevel;
  const musicVolume = raw.musicVolume;

  const isInRange = (val: unknown, min: number, max: number): val is number =>
    typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;

  if (!isInRange(micVolume, 0, 200)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_AUDIO_RANGE',
        message: 'Âm lượng mic phải nằm trong khoảng 0% đến 200%.',
      },
    };
  }
  if (!isInRange(echoLevel, 0, 100)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_AUDIO_RANGE',
        message: 'Độ vang Echo phải nằm trong khoảng 0% đến 100%.',
      },
    };
  }
  if (!isInRange(musicVolume, 0, 100)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_AUDIO_RANGE',
        message: 'Âm lượng nhạc phải nằm trong khoảng 0% đến 100%.',
      },
    };
  }

  return { ok: true, value: { micVolume, echoLevel, musicVolume } };
}

/**
 * Kiểm tra và làm sạch tin nhắn chat phòng (1..300 ký tự, chống XSS).
 */
// @trace: REQ-006
export function validateChatMessage(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: { code: 'EMPTY_MESSAGE', message: 'Nội dung tin nhắn không được để trống.' },
    };
  }
  const trimmed = raw.replace(CONTROL_CHARS_RE, '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: { code: 'EMPTY_MESSAGE', message: 'Nội dung tin nhắn không được để trống.' },
    };
  }
  if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: {
        code: 'MESSAGE_TOO_LONG',
        message: `Tin nhắn tối đa ${MAX_CHAT_MESSAGE_LENGTH} ký tự.`,
      },
    };
  }
  return { ok: true, value: sanitizeText(trimmed) };
}

/**
 * Kiểm tra biểu cảm nhanh 3D hợp lệ.
 */
// @trace: REQ-006
export function validateReaction(raw: unknown): ValidationResult<ReactionEmoji> {
  if (typeof raw === 'string' && (ALLOWED_REACTIONS as readonly string[]).includes(raw)) {
    return { ok: true, value: raw as ReactionEmoji };
  }
  return {
    ok: false,
    error: { code: 'INVALID_REACTION', message: 'Biểu cảm không nằm trong danh sách hỗ trợ.' },
  };
}

/**
 * Kiểm tra dữ liệu gọi đồ ảo (món tồn tại và số lượng nguyên 1..10).
 */
// @trace: REQ-007
export function validateOrderInput(
  itemId: unknown,
  quantity: unknown
): ValidationResult<{ item: VirtualBarItem; quantity: number }> {
  if (typeof itemId !== 'string') {
    return {
      ok: false,
      error: { code: 'INVALID_MENU_ITEM', message: 'Món gọi không tồn tại trong menu.' },
    };
  }
  const item = findBarItemById(itemId.trim());
  if (!item) {
    return {
      ok: false,
      error: { code: 'INVALID_MENU_ITEM', message: 'Món gọi không tồn tại trong menu.' },
    };
  }

  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < MIN_ORDER_QUANTITY ||
    quantity > MAX_ORDER_QUANTITY
  ) {
    return {
      ok: false,
      error: {
        code: 'INVALID_QUANTITY',
        message: `Số lượng gọi phải là số nguyên từ ${MIN_ORDER_QUANTITY} đến ${MAX_ORDER_QUANTITY}.`,
      },
    };
  }

  return { ok: true, value: { item, quantity } };
}

// @trace: REQ-014
export interface ValidatedVocalScoreSubmission {
  score: number;
  voicedSeconds: number;
  trackId: string;
  trackTitle: string;
  breakdown: VocalScoreBreakdown;
}

/**
 * Kiểm tra và làm sạch dữ liệu nộp điểm giọng hát `vocal:score-submit` trước khi phát cho cả phòng.
 */
// @trace: REQ-014
export function validateVocalScoreSubmission(
  raw: unknown
): ValidationResult<ValidatedVocalScoreSubmission> {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      error: { code: 'INVALID_ACTION', message: 'Dữ liệu điểm hát không hợp lệ.' },
    };
  }
  const obj = raw as Record<string, unknown>;
  const score = obj.score;
  const voicedSeconds = obj.voicedSeconds;
  const trackId = typeof obj.trackId === 'string' ? obj.trackId.replace(CONTROL_CHARS_RE, '').trim().slice(0, 64) : '';
  const trackTitle =
    typeof obj.trackTitle === 'string'
      ? obj.trackTitle.replace(CONTROL_CHARS_RE, '').trim().slice(0, 120)
      : '';

  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) {
    return {
      ok: false,
      error: { code: 'INVALID_ACTION', message: 'Điểm hát phải nằm trong khoảng 0 đến 100.' },
    };
  }

  if (
    typeof voicedSeconds !== 'number' ||
    !Number.isFinite(voicedSeconds) ||
    voicedSeconds < 2 ||
    voicedSeconds > 3600
  ) {
    return {
      ok: false,
      error: { code: 'INVALID_ACTION', message: 'Thời lượng hát quá ngắn để chấm điểm (cần ít nhất 2 giây).' },
    };
  }

  if (!trackId || !trackTitle) {
    return {
      ok: false,
      error: { code: 'INVALID_ACTION', message: 'Thiếu thông tin bài hát cần chấm điểm.' },
    };
  }

  const rawBreakdown = (obj.breakdown && typeof obj.breakdown === 'object'
    ? obj.breakdown
    : {}) as Record<string, unknown>;
  const clampField = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;

  return {
    ok: true,
    value: {
      score: Math.round(score),
      voicedSeconds: Math.round(voicedSeconds * 10) / 10,
      trackId,
      trackTitle,
      breakdown: {
        pitchAccuracy: clampField(rawBreakdown.pitchAccuracy),
        stability: clampField(rawBreakdown.stability),
        toneClarity: clampField(rawBreakdown.toneClarity),
        expression: clampField(rawBreakdown.expression),
      },
    },
  };
}
