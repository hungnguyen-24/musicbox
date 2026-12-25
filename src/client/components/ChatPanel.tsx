import { useEffect, useRef, useState } from 'react';
import { Crown, Send } from 'lucide-react';
import type { ChatMessage } from '../../shared/types';
import { MAX_CHAT_MESSAGE_LENGTH } from '../../shared/validators';

export interface ChatPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => Promise<unknown>;
}

/**
 * Unescape HTML entities đã sanitize từ server để React render text thuần an toàn (không dùng dangerouslySetInnerHTML).
 */
function decodeHtmlEntities(escaped: string): string {
  return escaped
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Khung chat phòng công khai tạm thời (không lưu lịch sử).
 */
// @trace: REQ-006, REQ-010
export function ChatPanel({ messages, onSendMessage }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSendMessage(trimmed);
      setText('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-hidden">
      <div className="flex-1 space-y-2 overflow-y-auto pr-1 cyber-scrollbar">
        {messages.length === 0 && (
          <div className="rounded-xl border border-dashed border-white/15 px-3 py-4 text-center text-xs text-slate-400">
            Hãy gửi lời chào tới mọi người trong phòng VIP nhé! (Tin nhắn chỉ hiển thị tạm thời, không lưu lại)
          </div>
        )}

        {messages.map((msg) => {
          if (msg.type === 'order') {
            return (
              <div
                key={msg.id}
                className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200"
              >
                {msg.text}
              </div>
            );
          }

          if (msg.type === 'system') {
            return (
              <div
                key={msg.id}
                className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300"
              >
                {msg.text}
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className="rounded-xl border border-white/8 bg-black/35 px-3 py-2 space-y-0.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: msg.userColor || '#22d3ee' }}
                />
                <span style={{ color: msg.userColor || '#e2e8f0' }}>{msg.userName}</span>
                {msg.isHost && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.2 text-[9px] text-amber-300">
                    <Crown className="h-2.5 w-2.5" /> Host
                  </span>
                )}
              </div>
              <p className="break-words text-xs leading-relaxed text-slate-100">
                {decodeHtmlEntities(msg.text)}
              </p>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
        <div className="relative flex-1">
          <input
            type="text"
            maxLength={MAX_CHAT_MESSAGE_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Nhắn gì đó cho phòng..."
            className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2.5 pr-12 text-xs text-white placeholder:text-slate-300/70 focus:border-pink-400 focus:outline-none"
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-500">
            {text.length}/{MAX_CHAT_MESSAGE_LENGTH}
          </span>
        </div>
        <button
          type="submit"
          disabled={!text.trim() || sending}
          aria-label="Gửi tin nhắn"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 text-white transition hover:brightness-110 disabled:opacity-45"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
