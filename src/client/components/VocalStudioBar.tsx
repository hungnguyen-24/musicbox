import { useState } from 'react';
import {
  AlertTriangle,
  Headphones,
  Mic,
  MicOff,
  Music,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Volume2,
} from 'lucide-react';
import { ALLOWED_REACTIONS } from '../../shared/catalog';
import type { AudioSettings, ReactionEmoji, VocalLiveStats } from '../../shared/types';
import {
  VOCAL_PRESETS,
  type AudioInputDevice,
  type MicAudioMode,
  type VocalPresetId,
} from '../hooks/useVocalAudio';

export interface VocalStudioBarProps {
  isMicActive: boolean;
  micLevel: number;
  forceMuted: boolean;
  settings: AudioSettings;
  onToggleMic: () => void;
  onUpdateSettings: (partial: Partial<AudioSettings>) => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  // Pro Vocal Studio optional props (REQ-012) — 100% backward compatible
  preset?: VocalPresetId;
  onPresetChange?: (preset: VocalPresetId) => void;
  monitorEnabled?: boolean;
  onToggleMonitor?: () => void;
  vocalScore?: number;
  vocalStats?: VocalLiveStats;
  scoringEnabled?: boolean;
  onToggleScoring?: () => void;
  onFinishScoring?: () => void;
  // Hi-Fi & Bluetooth anti-distortion props (REQ-012)
  micMode?: MicAudioMode;
  onMicModeChange?: (mode: MicAudioMode) => void;
  audioDevices?: AudioInputDevice[];
  selectedDeviceId?: string;
  onSelectDevice?: (deviceId: string) => void;
  isBluetoothHandsFreeActive?: boolean;
}

/**
 * Thanh điều khiển Vocal Studio dưới đáy:
 * Micro live + VU Meter + 4 Presets + Chế độ Nhạc Hi-Fi / Chống vọng + Chọn micro (né Bluetooth rè)
 * + Headphone Monitor toggle + Vocal Energy Score + Echo/Gain/Nhạc + 3D Reactions.
 */
// @trace: REQ-005, REQ-006, REQ-012, REQ-015
export function VocalStudioBar({
  isMicActive,
  micLevel,
  forceMuted,
  settings,
  onToggleMic,
  onUpdateSettings,
  onSendReaction,
  preset = 'raw',
  onPresetChange,
  monitorEnabled = false,
  onToggleMonitor,
  vocalScore,
  vocalStats,
  scoringEnabled = true,
  onToggleScoring,
  onFinishScoring,
  micMode = 'hifi',
  onMicModeChange,
  audioDevices = [],
  selectedDeviceId = 'auto',
  onSelectDevice,
  isBluetoothHandsFreeActive = false,
}: VocalStudioBarProps) {
  const [mobileSlidersOpen, setMobileSlidersOpen] = useState(false);
  const meterBars = 8;
  const hasProControls = Boolean(onPresetChange || onToggleMonitor || onMicModeChange || onToggleScoring);
  const liveScore = vocalStats?.score ?? vocalScore ?? 0;
  const hasEnoughData = vocalStats ? vocalStats.hasEnoughData : liveScore > 0;
  const canSubmitScore = Boolean(
    scoringEnabled && onFinishScoring && vocalStats && vocalStats.voicedSeconds >= 3
  );
  const showScoreBadge =
    scoringEnabled &&
    typeof liveScore === 'number' &&
    (isMicActive || hasEnoughData || liveScore > 0);

  return (
    <div className="relative">
      {/* Bluetooth Hands-Free quality warning strip */}
      {isMicActive && isBluetoothHandsFreeActive && (
        <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-950/90 px-3 py-1.5 text-[11px] text-amber-100 backdrop-blur">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>
            Đang dùng micro tai nghe Bluetooth (chế độ <strong>Hands-Free</strong> dễ làm nhạc bị rè/nhỏ trên Windows).
            Hãy chọn <strong>micro laptop/USB</strong> ở ô chọn Mic hoặc dùng tai nghe có dây để nhạc trong vắt!
          </span>
        </div>
      )}

      {/* Desktop compact Pro Studio strip (Presets + Hi-Fi Mode + Mic Picker + Monitor + Score) */}
      {(hasProControls || showScoreBadge) && (
        <div className="mb-1.5 hidden items-center justify-between gap-2 lg:flex">
          <div className="glass-panel flex flex-wrap items-center gap-1 rounded-full px-2 py-1">
            {onPresetChange && (
              <>
                <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Preset
                </span>
                {VOCAL_PRESETS.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={p.description}
                      aria-pressed={active}
                      onClick={() => onPresetChange(p.id)}
                      className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                        active
                          ? 'bg-gradient-to-r from-cyan-400 to-purple-500 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.45)]'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </>
            )}

            {onMicModeChange && (
              <>
                {onPresetChange && <span className="mx-1 h-3.5 w-px bg-white/15" />}
                <button
                  type="button"
                  onClick={() => onMicModeChange(micMode === 'hifi' ? 'echo-cancel' : 'hifi')}
                  title={
                    micMode === 'hifi'
                      ? 'Nhạc Hi-Fi: Tắt xử lý giọng tự động của trình duyệt để nhạc YouTube không bị rè hay nhỏ lại (khuyên dùng với tai nghe)'
                      : 'Chống vọng: Lọc tiếng loa ngoài nhưng có thể giảm nhẹ chất lượng nhạc'
                  }
                  className={`flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                    micMode === 'hifi'
                      ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border border-purple-400/40 bg-purple-500/20 text-purple-200'
                  }`}
                >
                  <span>{micMode === 'hifi' ? '🎵 Nhạc Hi-Fi' : '🔇 Chống vọng'}</span>
                </button>
              </>
            )}

            {onToggleMonitor && (
              <>
                <span className="mx-1 h-3.5 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={onToggleMonitor}
                  aria-pressed={monitorEnabled}
                  title="Nghe giọng trực tiếp qua tai nghe (Khuyên dùng tai nghe để tránh hú loa)"
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                    monitorEnabled
                      ? 'border border-amber-400/60 bg-amber-500/20 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Headphones className="h-3.5 w-3.5" />
                  <span>Monitor {monitorEnabled ? 'BẬT' : 'TẮT'}</span>
                </button>
              </>
            )}

            {onToggleScoring && (
              <>
                <span className="mx-1 h-3.5 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={onToggleScoring}
                  aria-pressed={scoringEnabled}
                  title="Chấm điểm giọng hát chuẩn 0–100 (phân tích cao độ & độ ổn định ngay cả ở chế độ Mộc)"
                  className={`flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                    scoringEnabled
                      ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span>🎯 Chấm điểm {scoringEnabled ? 'BẬT' : 'TẮT'}</span>
                </button>
              </>
            )}

            {onSelectDevice && audioDevices.length > 0 && (
              <>
                <span className="mx-1 h-3.5 w-px bg-white/15" />
                <select
                  aria-label="Chọn micro đầu vào"
                  value={selectedDeviceId}
                  onChange={(e) => onSelectDevice(e.target.value)}
                  className="max-w-[175px] truncate rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="auto" className="bg-[#0e0722]">
                    Mic: Tự động (né Bluetooth rè)
                  </option>
                  {audioDevices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId} className="bg-[#0e0722]">
                      {dev.isBluetoothHandsFree ? '⚠ ' : ''}
                      {dev.label}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          {showScoreBadge && (
            <div className="flex shrink-0 items-center gap-1.5">
              {vocalStats?.noteName && isMicActive && (
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold ${
                    vocalStats.isOnPitch
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                  }`}
                  title="Nốt nhạc giọng hát hiện tại"
                >
                  ♪ {vocalStats.noteName}
                </span>
              )}
              <button
                type="button"
                disabled={!canSubmitScore}
                onClick={canSubmitScore ? onFinishScoring : undefined}
                title={
                  canSubmitScore
                    ? 'Nhấn để chốt & phát bảng điểm lên cho cả phòng xem!'
                    : 'Hãy hát ít nhất 3 giây để chốt bảng điểm'
                }
                className={`glass-panel flex shrink-0 items-center gap-1.5 rounded-full border-amber-400/35 px-3 py-1 text-[11px] font-bold text-amber-200 transition ${
                  canSubmitScore ? 'cursor-pointer hover:border-amber-300 hover:bg-amber-500/20' : 'cursor-default'
                }`}
                aria-label={hasEnoughData ? `Điểm hát ${liveScore} trên 100` : 'Đang nghe giọng hát để chấm điểm'}
              >
                <Trophy className="h-3.5 w-3.5 text-amber-400" />
                {hasEnoughData ? (
                  <>
                    <span className="font-mono tabular-nums text-amber-300">{liveScore}/100</span>
                    {vocalStats?.grade && (
                      <span className="rounded bg-amber-400/25 px-1 text-[10px] font-black text-amber-200">
                        {vocalStats.grade}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-medium text-slate-300">Đang nghe...</span>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Compact audio sliders + presets + Hi-Fi + Mic Picker + monitor popover on narrow screens (< lg) */}
      {mobileSlidersOpen && (
        <div
          id="vocal-mobile-popover"
          className="glass-panel mb-2 flex flex-col gap-3 rounded-2xl bg-[#0e0722]/95 p-3 lg:hidden"
        >
          {onPresetChange && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Hiệu ứng giọng hát (Preset)
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {VOCAL_PRESETS.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onPresetChange(p.id)}
                      className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'bg-gradient-to-r from-cyan-400 to-purple-500 text-slate-950'
                          : 'bg-white/10 text-slate-200 hover:bg-white/20'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {onMicModeChange && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={micMode === 'hifi'}
                onClick={() => onMicModeChange('hifi')}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  micMode === 'hifi'
                    ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-300'
                }`}
              >
                🎵 Nhạc Hi-Fi
              </button>
              <button
                type="button"
                aria-pressed={micMode === 'echo-cancel'}
                onClick={() => onMicModeChange('echo-cancel')}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  micMode === 'echo-cancel'
                    ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
                    : 'border-white/10 bg-white/5 text-slate-300'
                }`}
              >
                🔇 Chống vọng
              </button>
            </div>
          )}

          {onSelectDevice && audioDevices.length > 0 && (
            <select
              aria-label="Chọn micro đầu vào"
              value={selectedDeviceId}
              onChange={(e) => onSelectDevice(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/55 px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="auto" className="bg-[#0e0722]">
                Mic: Tự động (né Bluetooth rè)
              </option>
              {audioDevices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId} className="bg-[#0e0722]">
                  {dev.isBluetoothHandsFree ? '⚠ ' : ''}
                  {dev.label}
                </option>
              ))}
            </select>
          )}

          {onToggleScoring && (
            <button
              type="button"
              onClick={onToggleScoring}
              aria-pressed={scoringEnabled}
              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                scoringEnabled
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <span>🎯 Chấm điểm giọng hát (0–100)</span>
              <span className="rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-bold">
                {scoringEnabled ? 'BẬT' : 'TẮT'}
              </span>
            </button>
          )}

          {onToggleMonitor && (
            <button
              type="button"
              onClick={onToggleMonitor}
              aria-pressed={monitorEnabled}
              title="Nghe giọng trực tiếp qua tai nghe (Khuyên dùng tai nghe để tránh hú loa)"
              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                monitorEnabled
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-2">
                <Headphones className="h-4 w-4 text-amber-300" />
                <span>Tai nghe Monitor (tránh hú loa)</span>
              </span>
              <span className="rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-bold">
                {monitorEnabled ? 'BẬT' : 'TẮT'}
              </span>
            </button>
          )}

          <label className="flex items-center gap-2 text-[11px] text-slate-200">
            <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
            <span className="w-10">Mic</span>
            <input
              type="range"
              min={0}
              max={200}
              value={settings.micVolume}
              onChange={(e) => onUpdateSettings({ micVolume: Number(e.target.value) })}
              className="neon-slider flex-1"
            />
            <span className="w-10 text-right font-mono text-cyan-300">{settings.micVolume}%</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            <span className="w-10">Echo</span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.echoLevel}
              onChange={(e) => onUpdateSettings({ echoLevel: Number(e.target.value) })}
              className="neon-slider flex-1"
            />
            <span className="w-10 text-right font-mono text-purple-300">{settings.echoLevel}%</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-200">
            <Music className="h-3.5 w-3.5 text-pink-400" />
            <span className="w-10">Nhạc</span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.musicVolume}
              onChange={(e) => onUpdateSettings({ musicVolume: Number(e.target.value) })}
              className="neon-slider flex-1"
            />
            <span className="w-10 text-right font-mono text-pink-300">{settings.musicVolume}%</span>
          </label>
        </div>
      )}

      <div className="glass-panel flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 sm:gap-3 sm:px-4">
        {/* Mic Button + Live VU Meter + Mobile Sliders Button */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="relative">
            {isMicActive && (
              <span className="mic-pulse-ring pointer-events-none absolute inset-0 rounded-full border-2 border-cyan-400" />
            )}
            <button
              type="button"
              disabled={forceMuted}
              onClick={onToggleMic}
              title="Phím tắt: M"
              className={`relative flex h-10 items-center gap-2 rounded-full px-3.5 text-xs font-bold transition sm:h-11 sm:px-4 ${
                forceMuted
                  ? 'cursor-not-allowed bg-slate-700 text-slate-400'
                  : isMicActive
                    ? 'neon-glow-cyan bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950'
                    : 'bg-gradient-to-r from-pink-500 to-purple-600 text-white hover:brightness-110'
              }`}
            >
              {isMicActive ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
              <span>{forceMuted ? 'Bị khóa mic' : isMicActive ? 'Đang bật mic' : 'Cầm mic hát'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileSlidersOpen((prev) => !prev)}
            aria-expanded={mobileSlidersOpen}
            aria-controls="vocal-mobile-popover"
            aria-label="Chỉnh âm lượng Mic, Echo, Nhạc, Preset & Monitor"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition active:scale-95 lg:hidden ${
              mobileSlidersOpen
                ? 'bg-cyan-400 text-slate-950'
                : 'bg-white/10 text-cyan-300 hover:bg-white/20'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          {/* Compact score chip on mobile/tablet when singing */}
          {showScoreBadge && (
            <button
              type="button"
              disabled={!canSubmitScore}
              onClick={canSubmitScore ? onFinishScoring : undefined}
              className="flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 lg:hidden"
            >
              <Trophy className="h-3 w-3 text-amber-400" />
              {hasEnoughData ? (
                <span className="font-mono tabular-nums">{liveScore}/100</span>
              ) : (
                <span>Đang nghe...</span>
              )}
            </button>
          )}

          {/* Real-time VU Meter */}
          <div className="hidden h-7 items-end gap-0.5 sm:flex" aria-label="Cường độ micro">
            {Array.from({ length: meterBars }).map((_, idx) => {
              const threshold = (idx + 1) / meterBars;
              const active = isMicActive && micLevel >= threshold * 0.85;
              const barColor =
                idx >= 6 ? 'bg-pink-500' : idx >= 4 ? 'bg-purple-400' : 'bg-cyan-400';
              return (
                <span
                  key={idx}
                  className={`w-1.5 rounded-full transition-all duration-75 ${
                    active ? barColor : 'bg-white/15'
                  }`}
                  style={{ height: `${30 + idx * 10}%` }}
                />
              );
            })}
          </div>
        </div>

        {/* Vocal Studio Sliders (Desktop) */}
        <div className="hidden items-center gap-4 lg:flex">
          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
            <span className="w-8">Mic</span>
            <input
              type="range"
              min={0}
              max={200}
              value={settings.micVolume}
              onChange={(e) => onUpdateSettings({ micVolume: Number(e.target.value) })}
              className="neon-slider w-20"
            />
            <span className="w-9 text-right font-mono text-cyan-300">{settings.micVolume}%</span>
          </label>

          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            <span className="w-8">Echo</span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.echoLevel}
              onChange={(e) => onUpdateSettings({ echoLevel: Number(e.target.value) })}
              className="neon-slider w-20"
            />
            <span className="w-9 text-right font-mono text-purple-300">{settings.echoLevel}%</span>
          </label>

          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <Music className="h-3.5 w-3.5 text-pink-400" />
            <span className="w-9">Nhạc</span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.musicVolume}
              onChange={(e) => onUpdateSettings({ musicVolume: Number(e.target.value) })}
              className="neon-slider w-20"
            />
            <span className="w-9 text-right font-mono text-pink-300">{settings.musicVolume}%</span>
          </label>
        </div>

        {/* Quick 3D Reaction Bar */}
        <div className="flex max-w-full flex-wrap items-center gap-1">
          {ALLOWED_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendReaction(emoji)}
              aria-label={`Thả cảm xúc ${emoji}`}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/8 text-base transition hover:-translate-y-0.5 hover:bg-white/20 active:scale-90"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
