import { Award, Music2, Sparkles, Trophy, X } from 'lucide-react';
import type { VocalGrade, VocalScoreReport } from '../../shared/types';

export interface VocalScoreModalProps {
  report: VocalScoreReport | null;
  onClose: () => void;
}

const GRADE_STYLES: Record<VocalGrade, { badge: string; ring: string; glow: string }> = {
  'S+': {
    badge: 'from-amber-300 via-yellow-400 to-pink-500 text-slate-950',
    ring: 'border-amber-300/80',
    glow: 'shadow-[0_0_50px_rgba(251,191,36,0.45)]',
  },
  S: {
    badge: 'from-amber-400 to-orange-500 text-slate-950',
    ring: 'border-amber-400/70',
    glow: 'shadow-[0_0_40px_rgba(245,158,11,0.38)]',
  },
  A: {
    badge: 'from-cyan-400 to-purple-500 text-slate-950',
    ring: 'border-cyan-400/70',
    glow: 'shadow-[0_0_36px_rgba(34,211,238,0.35)]',
  },
  B: {
    badge: 'from-emerald-400 to-cyan-500 text-slate-950',
    ring: 'border-emerald-400/60',
    glow: 'shadow-[0_0_30px_rgba(52,211,153,0.3)]',
  },
  C: {
    badge: 'from-purple-400 to-pink-500 text-white',
    ring: 'border-purple-400/60',
    glow: 'shadow-[0_0_26px_rgba(168,85,247,0.3)]',
  },
  D: {
    badge: 'from-slate-500 to-slate-700 text-white',
    ring: 'border-slate-500/60',
    glow: 'shadow-[0_0_20px_rgba(100,116,139,0.25)]',
  },
};

const BREAKDOWN_LABELS: ReadonlyArray<{
  key: keyof VocalScoreReport['breakdown'];
  label: string;
  barClass: string;
}> = [
  { key: 'pitchAccuracy', label: 'Chuẩn cao độ', barClass: 'from-cyan-400 to-blue-500' },
  { key: 'stability', label: 'Giữ nốt ổn định', barClass: 'from-emerald-400 to-teal-500' },
  { key: 'toneClarity', label: 'Độ vang & rõ', barClass: 'from-purple-400 to-pink-500' },
  { key: 'expression', label: 'Cảm xúc & nhịp', barClass: 'from-amber-400 to-orange-500' },
];

/**
 * Bảng tổng kết điểm giọng hát Karaoke 0–100 phát đồng bộ cho toàn bộ phòng VIP.
 */
// @trace: REQ-014
export function VocalScoreModal({ report, onClose }: VocalScoreModalProps) {
  if (!report) return null;

  const style = GRADE_STYLES[report.grade] ?? GRADE_STYLES.B;
  const formattedSeconds = Math.round(report.voicedSeconds);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-3 sm:top-20"
      role="dialog"
      aria-live="polite"
      aria-label={`Bảng điểm hát của ${report.userName}`}
    >
      <div
        className={`pointer-events-auto w-full max-w-md overflow-hidden rounded-3xl border bg-[#0d0622]/95 p-5 text-white backdrop-blur-xl transition-all ${style.ring} ${style.glow}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-lg font-black shadow-lg ${style.badge}`}
            >
              {report.grade}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                <Trophy className="h-3.5 w-3.5 text-amber-400" />
                <span>Kết quả chấm điểm</span>
              </div>
              <p className="truncate text-sm font-bold text-white">{report.userName}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng điểm"
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Big Score Hero */}
        <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
          <div className="min-w-0 pr-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate">{report.title}</span>
            </p>
            <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-300">
              <Music2 className="h-3 w-3 shrink-0 text-pink-400" />
              <span className="truncate">{report.trackTitle}</span>
            </p>
            <p className="mt-0.5 text-[10px] text-slate-400">
              Thời lượng hát được ghi nhận: <strong className="text-slate-200">{formattedSeconds}s</strong>
            </p>
          </div>
          <div className="shrink-0 text-right">
            <span className="bg-gradient-to-br from-amber-200 via-yellow-300 to-pink-400 bg-clip-text font-mono text-4xl font-black leading-none tabular-nums text-transparent">
              {report.score}
            </span>
            <span className="ml-0.5 text-xs font-bold text-slate-400">/100</span>
          </div>
        </div>

        {/* 4 Breakdown Bars */}
        <div className="mt-4 space-y-2.5">
          {BREAKDOWN_LABELS.map(({ key, label, barClass }) => {
            const val = Math.max(0, Math.min(100, report.breakdown[key] ?? 0));
            return (
              <div key={key} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-300">{label}</span>
                  <span className="font-mono font-bold tabular-nums text-white">{val}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${barClass}`}
                    style={{ width: `${val}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
          <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
            <Award className="h-3.5 w-3.5 text-cyan-400" />
            Phát đồng bộ tới cả phòng
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-1 text-xs font-bold text-white transition hover:brightness-110"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
