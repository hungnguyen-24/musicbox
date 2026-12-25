import crypto from 'node:crypto';
import { KARAOKE_CATALOG, normalizeVietnamese } from '../shared/catalog';
import type {
  AiChatMessage,
  AiChatResponse,
  CatalogTrack,
  ValidationResult,
} from '../shared/types';
import { validateChatMessage } from '../shared/validators';

export const DEFAULT_AI_DAILY_LIMIT = 20;
export const DEFAULT_MAX_CONTEXT_MESSAGES = 12;

interface QuotaRecord {
  dateKey: string;
  count: number;
}

export interface AiReplyInput {
  sessionId: string;
  roomCode: string;
  userName: string;
  message: string;
  currentTrackTitle?: string | null;
}

// @trace: REQ-008
function getDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

// @trace: REQ-008
function pickTracksByMood(moods: string[], limit = 2): CatalogTrack[] {
  const scored = KARAOKE_CATALOG.map((track) => {
    const score = moods.reduce((acc, mood) => {
      const hasMood = track.moods.includes(mood);
      const genreMatch = normalizeVietnamese(track.genre).includes(mood);
      return acc + (hasMood ? 2 : 0) + (genreMatch ? 3 : 0);
    }, 0);
    return { track, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return [KARAOKE_CATALOG[0], KARAOKE_CATALOG[8]];
  }
  return scored.slice(0, limit).map((s) => s.track);
}

function buildLocalCompanionReply(
  userName: string,
  normalizedMessage: string,
  currentTrackTitle?: string | null
): { reply: string; suggestedTracks: CatalogTrack[] } {
  const name = userName || 'bạn';

  if (/(buon|that tinh|chia tay|co don|khoc|dau|nho nguoi yeu|suy)/.test(normalizedMessage)) {
    return {
      reply: `Thương ${name} ghê 💜 Tối nay ở phòng VIP của tụi mình cứ xả hết tâm trạng vào micro đi! Bé Vy gợi ý mấy bản sâu lắng đúng mood nè, hát xong là nhẹ lòng liền:`,
      suggestedTracks: pickTracksByMood(['buon', 'that-tinh', 'tam-trang'], 2),
    };
  }

  if (/(bolero|nhau|tru tinh|que huong|le quyen|duyen phan)/.test(normalizedMessage)) {
    return {
      reply: `Ôi đúng gu chill đêm khuya luôn ${name} ơi! 🥃 Đợi bé Vy rót thêm ly mát lạnh rồi lên liền vài câu Bolero ngọt lịm nha:`,
      suggestedTracks: pickTracksByMood(['bolero', 'nhau'], 2),
    };
  }

  if (/(soi dong|quay|remix|party|nhay|chay|bung no|vui)/.test(normalizedMessage)) {
    return {
      reply: `Quá cháy luôn ${name} ơi!! 🔥 Đèn sân khấu neon sẵn sàng bật max công suất rồi. Lên ngay 2 siêu phẩm quẩy tung nóc này nhé:`,
      suggestedTracks: pickTracksByMood(['party', 'remix', 'soi-dong'], 2),
    };
  }

  if (/(yeu|crush|tinh yeu|ngot|hen ho|dam cuoi|lang man)/.test(normalizedMessage)) {
    return {
      reply: `Uii nghe ngọt xỉu luôn ${name} 💕 Ai đang trong phòng mà nghe mấy bài này chắc đổ đứ đừ! Bé Vy chọn giúp 2 bản tình ca siêu dính nha:`,
      suggestedTracks: pickTracksByMood(['love', 'tinh-yeu', 'ngot-ngao'], 2),
    };
  }

  if (/(tieng anh|us uk|usuk|quoc te|adele|bruno|ed sheeran)/.test(normalizedMessage)) {
    return {
      reply: `Đổi gió sang US-UK cực sang luôn ${name} ơi! 🎧 Mic sẵn sàng chưa, lên ngay 2 bản quốc tế dễ hát mà siêu cuốn này:`,
      suggestedTracks: pickTracksByMood(['us-uk', 'quoc-te'], 2),
    };
  }

  if (/(goi do|bia|cocktail|uong|nuoc|do an|hoa|phao)/.test(normalizedMessage)) {
    return {
      reply: `Dạ ${name} bấm nút "Gọi đồ ảo" ngay trên thanh công cụ nhé! Có Tháp Bia Neon 3L, Cocktail Cyberpunk, Hoa Hồng Neon với cả Pháo Hoa Sân Khấu bay ngập phòng 3D luôn 🍹🎆`,
      suggestedTracks: [],
    };
  }

  if (/(chao|hello|hi|alo|vy oi|bartender)/.test(normalizedMessage)) {
    const trackHint = currentTrackTitle
      ? ` Hiện phòng mình đang phiêu bài "${currentTrackTitle}".`
      : '';
    return {
      reply: `Chào ${name}! Bé Vy — Bartender AI của KTVgo Next đây ✨${trackHint} Bạn đang muốn hát nhạc quẩy Remix, Ballad buồn, Bolero sâu lắng hay cần gọi đồ uống ảo nè?`,
      suggestedTracks: pickTracksByMood(['chill', 'love'], 2),
    };
  }

  return {
    reply: `Bé Vy nghe rõ rồi nè ${name} 🎤 Trong lúc bạn chill cùng mọi người, thử bấm thêm 2 bài đang cực hot này vào hàng chờ xem sao — bảo đảm cả phòng vỗ tay rần rần!`,
    suggestedTracks: [KARAOKE_CATALOG[2], KARAOKE_CATALOG[8]],
  };
}

/**
 * Dịch vụ Nhân viên AI ("Bé Vy" · AI Bartender) với ngữ cảnh trượt và giới hạn lượt/ngày.
 */
// @trace: REQ-008
export class AiCompanionService {
  private readonly contexts = new Map<string, AiChatMessage[]>();
  private readonly quotas = new Map<string, QuotaRecord>();
  private readonly dailyLimit: number;
  private readonly maxContextMessages: number;
  private readonly geminiApiKey: string;

  constructor(options?: {
    dailyLimit?: number;
    maxContextMessages?: number;
    geminiApiKey?: string;
  }) {
    this.dailyLimit = options?.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT;
    this.maxContextMessages = options?.maxContextMessages ?? DEFAULT_MAX_CONTEXT_MESSAGES;
    this.geminiApiKey = options?.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '';
  }

  private contextKey(sessionId: string, roomCode: string): string {
    return `${sessionId}::${roomCode.trim().toUpperCase()}`;
  }

  private getQuotaRecord(sessionId: string, now = new Date()): QuotaRecord {
    const today = getDateKey(now);
    const existing = this.quotas.get(sessionId);
    if (!existing || existing.dateKey !== today) {
      const fresh: QuotaRecord = { dateKey: today, count: 0 };
      this.quotas.set(sessionId, fresh);
      return fresh;
    }
    return existing;
  }

  // @trace: REQ-008
  getQuotaStatus(sessionId: string): { used: number; remaining: number; dailyLimit: number } {
    const record = this.getQuotaRecord(sessionId);
    return {
      used: record.count,
      remaining: Math.max(0, this.dailyLimit - record.count),
      dailyLimit: this.dailyLimit,
    };
  }

  // @trace: REQ-008
  getHistory(sessionId: string, roomCode: string): AiChatMessage[] {
    return [...(this.contexts.get(this.contextKey(sessionId, roomCode)) ?? [])];
  }

  // @trace: REQ-008
  clearContext(sessionId: string, roomCode: string): void {
    this.contexts.delete(this.contextKey(sessionId, roomCode));
  }

  private appendMessage(key: string, msg: AiChatMessage): number {
    const history = this.contexts.get(key) ?? [];
    history.push(msg);
    if (history.length > this.maxContextMessages) {
      history.splice(0, history.length - this.maxContextMessages);
    }
    this.contexts.set(key, history);
    return history.length;
  }

  private async tryGeminiReply(
    history: AiChatMessage[],
    userName: string,
    currentTrackTitle?: string | null
  ): Promise<string | null> {
    if (!this.geminiApiKey) return null;
    try {
      const systemPrompt = `Bạn là Bé Vy, Bartender/MC AI vui vẻ, tinh tế trong phòng karaoke 3D KTVgo Next. Trả lời ngắn gọn (tối đa 3 câu) bằng tiếng Việt thân thiện, gọi khách là "${userName}". Bài hát đang phát: "${currentTrackTitle || 'chưa có'}".`;
      const contents = history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
        }),
      });
      if (!response.ok) return null;
      const json = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text || null;
    } catch {
      return null;
    }
  }

  // @trace: REQ-008
  async reply(input: AiReplyInput): Promise<ValidationResult<AiChatResponse>> {
    const validated = validateChatMessage(input.message);
    if (!validated.ok) return validated;

    const quota = this.getQuotaRecord(input.sessionId);
    if (quota.count >= this.dailyLimit) {
      return {
        ok: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Bạn đã dùng hết ${this.dailyLimit} lượt tâm sự AI miễn phí hôm nay. Quay lại vào ngày mai nhé!`,
        },
      };
    }

    const key = this.contextKey(input.sessionId, input.roomCode);
    const userMsg: AiChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: input.message.trim(),
      timestamp: Date.now(),
    };
    this.appendMessage(key, userMsg);

    const normalized = normalizeVietnamese(input.message);
    const localResult = buildLocalCompanionReply(
      input.userName,
      normalized,
      input.currentTrackTitle
    );

    const geminiText = await this.tryGeminiReply(
      this.contexts.get(key) ?? [],
      input.userName,
      input.currentTrackTitle
    );

    quota.count += 1;

    const replyText = geminiText ?? localResult.reply;
    const provider: AiChatResponse['provider'] = geminiText ? 'gemini' : 'local-companion';

    const assistantMsg: AiChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      text: replyText,
      suggestedTracks: localResult.suggestedTracks,
      timestamp: Date.now(),
    };
    const historyCount = this.appendMessage(key, assistantMsg);

    return {
      ok: true,
      value: {
        reply: replyText,
        suggestedTracks: localResult.suggestedTracks,
        remainingQuota: Math.max(0, this.dailyLimit - quota.count),
        dailyLimit: this.dailyLimit,
        provider,
        historyCount,
      },
    };
  }
}
