import { useEffect, useState } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';

export type LegalTab = 'privacy' | 'terms';

export interface LegalModalProps {
  open: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
}

/**
 * Hộp thoại Chính sách Bảo mật & Điều khoản Sử dụng bằng tiếng Việt rõ ràng, minh bạch.
 */
// @trace: REQ-010, REQ-013
export function LegalModal({ open, initialTab = 'privacy', onClose }: LegalModalProps) {
  const [tab, setTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={tab === 'privacy' ? 'Chính sách Bảo mật' : 'Điều khoản Sử dụng'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel flex max-h-[86vh] w-full max-w-2xl flex-col rounded-3xl p-5 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
              <ShieldCheck className="h-4 w-4" /> Minh bạch & An toàn
            </div>
            <h2 className="font-display text-xl font-bold text-white sm:text-2xl">
              {tab === 'privacy' ? 'Chính sách Bảo mật' : 'Điều khoản Sử dụng'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại pháp lý"
            className="rounded-xl bg-white/10 p-2 text-slate-300 transition hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-black/45 p-1">
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'privacy'
                ? 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Chính sách Bảo mật
          </button>
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition sm:text-sm ${
              tab === 'terms'
                ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-lg shadow-pink-500/20'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <FileText className="h-4 w-4" />
            Điều khoản Sử dụng
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1 text-xs leading-relaxed text-slate-200 sm:text-sm cyber-scrollbar">
          {tab === 'privacy' ? (
            <>
              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-cyan-300">1. Quyền riêng tư Micro & Âm thanh</h3>
                <p>
                  KTVgo Next chỉ xin quyền truy cập micro khi bạn chủ động bấm bật mic. Tín hiệu
                  Vocal Studio (EQ, Echo, Reverb) được xử lý trực tiếp trên trình duyệt của bạn bằng
                  Web Audio API. Âm thanh giọng hát truyền giữa bạn bè thông qua kết nối ngang hàng
                  (WebRTC P2P) và <strong>tuyệt đối không ghi âm hay lưu trữ trên máy chủ</strong>.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-cyan-300">2. Tin nhắn chat tạm thời</h3>
                <p>
                  Tin nhắn chat trong phòng VIP chỉ phục vụ giao lưu thời gian thực trong bộ nhớ
                  phiên (RAM) và sẽ tự động biến mất khi phòng đóng hoặc khởi động lại. Hệ thống tự
                  động lọc mã độc HTML/XSS để bảo vệ tất cả người tham gia.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-cyan-300">3. Phiên khách & Cookie 30 ngày</h3>
                <p>
                  KTVgo Next không yêu cầu email, số điện thoại hay mật khẩu. Khi tạo hoặc vào
                  phòng, hệ thống lưu một mã phiên khách ẩn danh qua cookie bảo mật (thời hạn 30
                  ngày) cùng tên hiển thị, giới tính avatar và màu neon bạn chọn.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-cyan-300">4. Hội thoại AI Bartender Bé Vy</h3>
                <p>
                  Mỗi phiên khách có hạn mức lượt trò chuyện miễn phí mỗi ngày (quota) để đảm bảo
                  tốc độ phục vụ công bằng cho mọi phòng. Ngữ cảnh trò chuyện với Bé Vy chỉ giữ
                  tạm trong phiên phòng và tự xóa sạch khi bạn đóng/rời phòng hoặc bấm xóa hội
                  thoại.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-pink-300">1. Văn hóa phòng hát & Ứng xử</h3>
                <p>
                  Người dùng cam kết giao lưu văn minh, tôn trọng bạn cùng phòng, không sử dụng ngôn
                  từ kích động, thù ghét, quấy rối, spam tin nhắn hoặc phát tán nội dung vi phạm
                  pháp luật. Hệ thống áp dụng giới hạn tần suất (rate-limit) để chống phá rối.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-pink-300">2. Quyền Kiểm duyệt của Chủ phòng (Host)</h3>
                <p>
                  Người tạo phòng giữ vai trò Host và có toàn quyền giữ gìn không khí vui vẻ trong
                  phòng: khóa/mở khóa phòng, tắt/mở micro thành viên, ưu tiên/xóa bài trong hàng chờ
                  và mời thành viên vi phạm rời phòng.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-pink-300">3. Vật phẩm Quầy Bar Ảo & Hạn mức AI</h3>
                <p>
                  Các vật phẩm trong Quầy Bar Neon 3D (bia tháp, cocktail, hoa hồng, pháo hoa...) là
                  hiệu ứng giải trí ảo miễn phí, không phát sinh giao dịch tài chính thật. Lượt gọi
                  AI Bartender Bé Vy được giới hạn theo ngày nhằm tối ưu chi phí vận hành.
                </p>
              </section>

              <section className="space-y-1.5 rounded-2xl border border-white/10 bg-black/35 p-4">
                <h3 className="font-bold text-pink-300">4. Nội dung YouTube & Bản quyền</h3>
                <p>
                  KTVgo Next nhúng trình phát chính thức của YouTube (IFrame Player API) và không
                  lưu trữ tệp âm thanh/video bản quyền. Khi sử dụng tính năng phát YouTube, bạn đồng
                  ý tuân thủ Điều khoản Dịch vụ của YouTube.
                </p>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3.5 text-[11px] text-slate-400">
          <span>Cập nhật gần nhất: 2026 · KTVgo Next</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/10 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}

export default LegalModal;
