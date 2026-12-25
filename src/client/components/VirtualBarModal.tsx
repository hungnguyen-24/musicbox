import { useEffect, useState } from 'react';
import { Minus, Plus, Sparkles, Wine, X } from 'lucide-react';
import { VIRTUAL_BAR_MENU } from '../../shared/catalog';
import { MAX_ORDER_QUANTITY, MIN_ORDER_QUANTITY } from '../../shared/validators';

export interface VirtualBarModalProps {
  open: boolean;
  onClose: () => void;
  onOrder: (itemId: string, quantity: number) => Promise<unknown>;
}

/**
 * Menu gọi đồ ảo VIP (bia tháp, cocktail neon, hoa hồng, pháo hoa 3D...).
 */
// @trace: REQ-007, REQ-010
export function VirtualBarModal({ open, onClose, onOrder }: VirtualBarModalProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const getQty = (itemId: string) => quantities[itemId] ?? 1;
  const changeQty = (itemId: string, delta: number) => {
    setQuantities((prev) => {
      const next = Math.min(
        MAX_ORDER_QUANTITY,
        Math.max(MIN_ORDER_QUANTITY, (prev[itemId] ?? 1) + delta)
      );
      return { ...prev, [itemId]: next };
    });
  };

  const handleOrder = async (itemId: string) => {
    setBusyId(itemId);
    try {
      await onOrder(itemId, getQty(itemId));
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Menu Gọi Đồ Ảo VIP"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel relative max-h-[88vh] w-full max-w-2xl rounded-t-3xl p-5 sm:rounded-3xl sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-300 uppercase">
              <Wine className="h-4 w-4" /> Quầy Bar Neon 3D
            </div>
            <h2 className="font-display text-xl font-bold text-white sm:text-2xl">
              Gọi đồ & Hiệu ứng Sân khấu
            </h2>
            <p className="text-xs text-slate-300">
              Vật phẩm sẽ xuất hiện ngay trên bàn VIP 3D và phát thông báo chúc mừng toàn phòng.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng menu"
            className="rounded-xl bg-white/10 p-2 text-slate-200 hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid max-h-[60vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 cyber-scrollbar safe-pb">
          {VIRTUAL_BAR_MENU.map((item) => {
            const qty = getQty(item.id);
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/12 bg-black/50 p-4 transition hover:border-cyan-400/50"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl"
                    style={{
                      backgroundColor: `${item.color}22`,
                      boxShadow: `0 0 18px ${item.color}33`,
                      border: `1px solid ${item.color}55`,
                    }}
                  >
                    {item.emoji}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white">{item.name}</h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-200/90">
                      {item.description}
                    </p>
                    <span className="mt-1 inline-block text-[10px] font-semibold text-emerald-300">
                      {item.priceLabel}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-black/60 p-1">
                    <button
                      type="button"
                      onClick={() => changeQty(item.id, -1)}
                      aria-label="Giảm số lượng"
                      className="rounded-lg p-1 text-slate-200 hover:bg-white/15 hover:text-white"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-bold text-white">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQty(item.id, 1)}
                      aria-label="Tăng số lượng"
                      className="rounded-lg p-1 text-slate-200 hover:bg-white/15 hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleOrder(item.id)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-cyan-500 py-2 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-60"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Gọi lên bàn
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default VirtualBarModal;
