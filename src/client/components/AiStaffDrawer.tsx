import { useEffect, useRef, useState } from 'react';
import { Bot, Plus, Send, Sparkles, Trash2, X } from 'lucide-react';
import type { AiChatMessage, CatalogTrack } from '../../shared/types';

export interface AiStaffDrawerProps {
  open: boolean;
  roomCode: string;
  sessionId: string;
  userName: string;
  currentTrackTitle?: string | null;
  onClose: () => void;
  onQueueTrack: (track: CatalogTrack) => Promise<unknown>;
}

const QUICK_PROMPTS = [
  'Hôm nay hơi buồn, gợi ý nhạc suy đi Vy',
  'Lên nhạc Remix quẩy tung nóc nào!',
  'Gợi ý bài tình yêu ngọt ngào',
  'Có nhạc Bolero đêm khuya không?',
  'Đổi gió sang US-UK cực sang đi',
];

/**
 * Khung chat riêng với Nhân viên AI ("Bé Vy" · AI Bartender) có gợi ý bài hát 1 chạm.
 */
// @trace: REQ-008
export function AiStaffDrawer({
  open,
  roomCode,
  sessionId,
  userName,
  currentTrackTitle,
  onClose,
  onQueueTrack,
}: AiStaffDrawerProps) {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [remaining, setRemaining] = useState<number>(20);
  const [dailyLimit, setDailyLimit] = useState<number>(20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch(`/api/ai/status/${encodeURIComponent(roomCode)}`, {
      headers: { 'x-session-token': sessionId },
    })
      .then((res) => res.json())
      .then((data) => {
        if (data?.ok) {
          setRemaining(data.quota.remaining);
          setDailyLimit(data.quota.dailyLimit);
          setMessages(data.history || []);
        }
      })
      .catch(() => {});
  }, [open, roomCode, sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;
    setError(null);
    setInput('');

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': sessionId,
        },
        body: JSON.stringify({
          sessionId,
          roomCode,
          userName,
          message: trimmed,
          currentTrackTitle: currentTrackTitle ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error?.message || 'Bé Vy đang bận chút, bạn thử lại nhé!');
        return;
      }

      setRemaining(data.remainingQuota);
      setDailyLimit(data.dailyLimit);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          suggestedTracks: data.suggestedTracks || [],
          timestamp: Date.now(),
        },
      ]);
    } catch {
      setError('Không kết nối được với Bé Vy lúc này.');
    } finally {
      setLoading(false);
    }
  };

  const handleClear = async () => {
    await fetch(`/api/ai/chat/${encodeURIComponent(roomCode)}`, {
      method: 'DELETE',
      headers: { 'x-session-token': sessionId },
    }).catch(() => {});
    setMessages([]);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Bé Vy AI Bartender"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-purple-500/40 bg-[#0d0724]/98 p-4 shadow-2xl backdrop-blur-xl safe-pt safe-pb">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-cyan-500 text-white shadow-lg shadow-pink-500/30">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
              Bé Vy · AI Bartender
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
            </h2>
            <p className="text-[11px] text-cyan-300">
              Còn {remaining}/{dailyLimit} lượt miễn phí hôm nay
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleClear}
            title="Xóa hội thoại trong phiên"
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-rose-300"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ AI"
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto py-3 pr-1 cyber-scrollbar">
        {messages.length === 0 && (
          <div className="space-y-3 rounded-2xl border border-purple-500/25 bg-purple-500/10 p-4 text-xs text-slate-200">
            <p className="leading-relaxed">
              Chào <strong>{userName}</strong>! 👋 Bé Vy luôn trực ở quầy bar phòng{' '}
              <span className="font-mono text-cyan-300">{roomCode}</span>. Kể Vy nghe tâm trạng hôm nay
              hoặc chọn nhanh gợi ý bên dưới để Vy chọn bài chuẩn gu cho bạn nhé!
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="rounded-full border border-cyan-400/35 bg-black/40 px-3 py-1.5 text-[11px] text-cyan-200 transition hover:border-cyan-300 hover:bg-cyan-500/20"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col gap-1.5 ${
              msg.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white'
                  : 'border border-white/12 bg-black/45 text-slate-100'
              }`}
            >
              {msg.text}
            </div>
            {msg.suggestedTracks && msg.suggestedTracks.length > 0 && (
              <div className="w-[92%] space-y-1.5">
                {msg.suggestedTracks.map((track) => (
                  <div
                    key={`${msg.id}-${track.youtubeId}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-white">{track.title}</p>
                      <p className="truncate text-[10px] text-cyan-200">{track.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQueueTrack(track)}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-cyan-400 px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-cyan-300"
                    >
                      <Plus className="h-3 w-3" /> Thêm
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-black/40 px-3.5 py-2 text-xs text-purple-200">
            <span className="h-2 w-2 animate-ping rounded-full bg-cyan-400" />
            Bé Vy đang pha nhạc & trả lời...
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2 border-t border-white/10 pt-3"
      >
        <input
          type="text"
          maxLength={300}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Tâm sự với Bé Vy hoặc nhờ chọn bài..."
          className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading || remaining <= 0}
          aria-label="Gửi tin nhắn AI"
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 text-slate-950 transition hover:brightness-110 disabled:opacity-45"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
      <p className="mt-2 text-center text-[10px] text-slate-300">
        Ngữ cảnh tự xóa sạch ngay khi bạn đóng hoặc rời phòng.
      </p>
      </div>
    </div>
  );
}

export default AiStaffDrawer;
