import { useEffect, useState } from 'react';
import { Check, Copy, QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';

export interface InviteModalProps {
  open: boolean;
  roomCode: string;
  roomName: string;
  onClose: () => void;
}

/**
 * Hộp thoại mời bạn bè: mã phòng 6 ký tự, copy URL 1 chạm & mã QR quét bằng điện thoại.
 */
// @trace: REQ-002
export function InviteModal({ open, roomCode, roomName, onClose }: InviteModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/room/${roomCode}`
      : `/room/${roomCode}`;

  useEffect(() => {
    if (!open || !roomCode) return;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#090514', light: '#f8fafc' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [open, roomCode, shareUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (value: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Mời bạn bè vào phòng VIP"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel w-full max-w-md rounded-3xl p-6 space-y-5 text-center">
        <div className="flex items-start justify-between text-left">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
              <QrCode className="h-3.5 w-3.5" /> Mời bạn bè vào hát
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-white">{roomName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại mời"
            className="rounded-xl bg-white/10 p-2 text-slate-300 hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* QR Code */}
        <div className="mx-auto flex h-52 w-52 items-center justify-center rounded-2xl border border-cyan-400/40 bg-white p-2 shadow-xl shadow-cyan-500/20">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={`Mã QR vào phòng ${roomCode}`} className="h-full w-full rounded-xl" />
          ) : (
            <span className="text-xs text-slate-500">Đang tạo mã QR...</span>
          )}
        </div>

        {/* Room Code */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-400 uppercase">Mã phòng 6 ký tự</p>
          <div className="flex items-center justify-center gap-2">
            <span className="rounded-xl border border-pink-500/40 bg-pink-500/15 px-5 py-2 font-mono text-2xl font-extrabold tracking-[0.28em] text-pink-300">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => copyText(roomCode, 'code')}
              className="flex h-11 items-center gap-1.5 rounded-xl bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              {copiedType === 'code' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedType === 'code' ? 'Đã chép' : 'Chép'}
            </button>
          </div>
        </div>

        {/* Share URL */}
        <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/45 p-1.5 pl-3">
          <span className="flex-1 truncate text-left text-xs text-slate-300">{shareUrl}</span>
          <button
            type="button"
            onClick={() => copyText(shareUrl, 'link')}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-purple-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:brightness-110"
          >
            {copiedType === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedType === 'link' ? 'Đã copy link' : 'Copy link'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default InviteModal;
