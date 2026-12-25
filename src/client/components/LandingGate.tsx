import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Lock,
  Mic2,
  PlayCircle,
  QrCode,
  ShieldCheck,
  Sparkles,
  Users,
  Wine,
} from 'lucide-react';
import { AVATAR_NEON_COLORS } from '../../shared/catalog';
import type { Gender, GuestUser, RoomSnapshot, RoomSummary } from '../../shared/types';
import {
  MAX_DISPLAY_NAME_LENGTH,
  validateDisplayName,
  validateRoomCode,
} from '../../shared/validators';
import type { LegalTab } from './LegalModal';
import { Stage3D } from './Stage3D';

const LegalModal = lazy(() => import('./LegalModal'));

export interface LandingGateProps {
  initialUser: GuestUser | null;
  initialRoomCode?: string;
  onEnterRoom: (roomCode: string, user: GuestUser, roomSnapshot?: RoomSnapshot) => void;
}

interface PublicMetrics {
  activeRooms: number;
  totalParticipants: number;
  totalTracksQueued: number;
  totalOrders?: number;
}

const GENDER_OPTIONS: Array<{ value: Gender; label: string; emoji: string; hint: string }> = [
  { value: 'male', label: 'Nam', emoji: '👦', hint: 'Model người thật 3D' },
  { value: 'female', label: 'Nữ', emoji: '👧', hint: 'Model người thật 3D' },
  { value: 'neutral', label: 'Khác', emoji: '🌟', hint: 'Model 3D trung tính' },
];

const DEMO_NAMES = ['Khách VIP', 'Minh Khang', 'Hạ Vy', 'Bảo Ngọc', 'Hoàng Sơn', 'Thảo Nhi'];
const SESSION_TOKEN_KEY = 'ktvgo_session_token';

function saveSessionToken(token: unknown): string | null {
  if (typeof token !== 'string' || !token.trim()) return null;
  const cleaned = token.trim();
  try {
    window.localStorage.setItem(SESSION_TOKEN_KEY, cleaned);
  } catch {
    // ignore storage failures in strict private/in-app browsers
  }
  return cleaned;
}

/**
 * Chuẩn hóa dữ liệu GET /api/metrics để hiển thị linh hoạt và an toàn.
 */
function parseMetricsPayload(payload: unknown): PublicMetrics | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const source =
    root.metrics && typeof root.metrics === 'object'
      ? (root.metrics as Record<string, unknown>)
      : root.data && typeof root.data === 'object'
        ? (root.data as Record<string, unknown>)
        : root;

  const toNum = (val: unknown) => (typeof val === 'number' && Number.isFinite(val) ? val : 0);

  if (
    'activeRooms' in source ||
    'totalParticipants' in source ||
    'totalTracksQueued' in source ||
    'rooms' in source
  ) {
    return {
      activeRooms: toNum(source.activeRooms ?? source.rooms),
      totalParticipants: toNum(source.totalParticipants ?? source.participants),
      totalTracksQueued: toNum(source.totalTracksQueued ?? source.tracksQueued),
      totalOrders: toNum(source.totalOrders ?? source.orders),
    };
  }
  return null;
}

/**
 * Trang chủ KTVgo Next với Live 3D Cyberpunk VIP Lounge preview, Demo VIP 1 chạm, Live Stats & Legal Modal.
 */
// @trace: REQ-001, REQ-002, REQ-010, REQ-013
export function LandingGate({
  initialUser,
  initialRoomCode = '',
  onEnterRoom,
}: LandingGateProps) {
  const [name, setName] = useState(initialUser?.name ?? '');
  const [gender, setGender] = useState<Gender>(initialUser?.gender ?? 'male');
  const [color, setColor] = useState(initialUser?.color ?? AVATAR_NEON_COLORS[0]);
  const [mode, setMode] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [roomName, setRoomName] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [metrics, setMetrics] = useState<PublicMetrics | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  // @trace: REQ-015 — Synchronous double-click lock across create / join / demo requests
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    fetch('/api/rooms')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.ok && Array.isArray(data.rooms)) {
          setPublicRooms(data.rooms);
        }
      })
      .catch(() => {});

    fetch('/api/metrics')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const parsed = parseMetricsPayload(data);
        if (parsed) setMetrics(parsed);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // @trace: REQ-015 — Prevent double-click race conditions on create/join
    if (actionInFlightRef.current || submitting || demoLoading) return;
    setError(null);

    const nameCheck = validateDisplayName(name);
    if (!nameCheck.ok) {
      setError(nameCheck.error.message);
      return;
    }

    if (mode === 'join') {
      const codeCheck = validateRoomCode(roomCode);
      if (!codeCheck.ok) {
        setError(codeCheck.error.message);
        return;
      }
    }

    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const authRes = await fetch('/api/auth/guest', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nameCheck.value, gender, color }),
      });
      const authData = await authRes.json();
      if (!authRes.ok || !authData?.ok) {
        setError(authData?.error?.message || 'Không thể khởi tạo phiên khách.');
        return;
      }
      const user: GuestUser = authData.user;
      const token = saveSessionToken(authData.token ?? user.sessionId);

      if (mode === 'create') {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['x-session-token'] = token;
        const roomRes = await fetch('/api/rooms', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            name: roomName.trim() || undefined,
            hostName: user.name,
            hostGender: user.gender,
            hostColor: user.color,
          }),
        });
        const roomData = await roomRes.json();
        if (!roomRes.ok || !roomData?.ok) {
          setError(roomData?.error?.message || 'Không thể tạo phòng lúc này.');
          return;
        }
        onEnterRoom(roomData.room.code, roomData.user ?? user, roomData.room);
      } else {
        const targetCode = roomCode.trim().toUpperCase();
        const checkRes = await fetch(`/api/rooms/${encodeURIComponent(targetCode)}`, {
          credentials: 'same-origin',
        });
        const checkData = await checkRes.json();
        if (!checkRes.ok || !checkData?.ok) {
          setError(checkData?.error?.message || `Không tìm thấy phòng ${targetCode}.`);
          return;
        }
        onEnterRoom(targetCode, user, checkData.room);
      }
    } catch {
      setError('Không kết nối được máy chủ. Có thể đường link cũ đã hết hạn hoặc mạng đang bị chặn — hãy mở đúng link mới nhất nhé!');
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  /**
   * Vào thử phòng 3D VIP ngay lập tức chỉ với 1 chạm (không cần điền form).
   */
  // @trace: REQ-001, REQ-002, REQ-010, REQ-015
  const handleQuickDemo = async () => {
    if (actionInFlightRef.current || submitting || demoLoading) return;
    setError(null);
    actionInFlightRef.current = true;
    setDemoLoading(true);
    try {
      const checked = validateDisplayName(name);
      const randomBase = DEMO_NAMES[Math.floor(Math.random() * DEMO_NAMES.length)];
      const suffix = Math.floor(10 + Math.random() * 89);
      const guestName = checked.ok ? checked.value : `${randomBase} ${suffix}`;
      const guestColor =
        color || AVATAR_NEON_COLORS[Math.floor(Math.random() * AVATAR_NEON_COLORS.length)];

      const authRes = await fetch('/api/auth/guest', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: guestName, gender, color: guestColor }),
      });
      const authData = await authRes.json();
      if (!authRes.ok || !authData?.ok) {
        setError(authData?.error?.message || 'Không thể khởi tạo phiên Demo VIP.');
        return;
      }
      const token = saveSessionToken(authData.token ?? authData.user?.sessionId);
      const roomHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) roomHeaders['x-session-token'] = token;

      const roomRes = await fetch('/api/rooms', {
        method: 'POST',
        credentials: 'same-origin',
        headers: roomHeaders,
        body: JSON.stringify({
          name: 'Phòng Demo VIP 🎤',
          hostName: authData.user?.name ?? guestName,
          hostGender: authData.user?.gender ?? gender,
          hostColor: authData.user?.color ?? guestColor,
        }),
      });
      const roomData = await roomRes.json();
      if (!roomRes.ok || !roomData?.ok) {
        setError(roomData?.error?.message || 'Không thể mở phòng Demo lúc này.');
        return;
      }

      onEnterRoom(
        roomData.room.code,
        (roomData.user ?? authData.user) as GuestUser,
        roomData.room as RoomSnapshot
      );
    } catch {
      setError('Không kết nối được máy chủ để vào thử. Có thể đường link cũ đã hết hạn — hãy mở đúng link mới nhất nhé!');
    } finally {
      actionInFlightRef.current = false;
      setDemoLoading(false);
    }
  };

  const quickJoinRoom = (summary: RoomSummary) => {
    if (actionInFlightRef.current) return;
    setMode('join');
    setRoomCode(summary.code);
    setError(null);
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-hidden bg-[#090514] text-slate-100">
      {/* Live 3D Cyberpunk VIP Lounge Preview Background */}
      <div className="fixed inset-0 z-0">
        <Stage3D
          participants={[]}
          tableOrders={[]}
          cameraPreset="stage"
          audioLevel={0.48}
          isPlaying
          previewMode
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090514]/90 via-[#090514]/56 to-[#090514]/84" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090514] via-transparent to-[#090514]/50" />
      </div>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-8 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:gap-14 lg:px-10 lg:py-10">
        {/* Left Hero Showcase */}
        <div className="flex-1 space-y-5 sm:space-y-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-1.5 text-[11px] font-semibold tracking-wider text-cyan-300 uppercase sm:text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              Thế hệ Karaoke 3D Cyberpunk mới
            </div>

            {metrics && (
              <div
                data-testid="live-stats-pill"
                className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-1.5 text-[11px] font-semibold text-emerald-200 backdrop-blur sm:text-xs"
              >
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                <span>
                  {metrics.activeRooms} phòng · {metrics.totalParticipants} người online
                  {metrics.totalTracksQueued > 0 ? ` · ${metrics.totalTracksQueued} bài hát` : ''}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-6xl">
              <span className="text-pink-500 drop-shadow-[0_0_24px_rgba(236,72,153,0.65)]">KTV</span>
              <span className="text-cyan-400 drop-shadow-[0_0_24px_rgba(34,211,238,0.65)]">go</span>{' '}
              <span className="neon-text-gradient text-2xl font-bold sm:text-4xl">NEXT</span>
            </h1>
            <p className="text-lg font-medium text-slate-100 sm:text-2xl">
              Cầm mic hát đi em 🎤 — Phòng VIP 3D ngay trên trình duyệt.
            </p>
            <p className="max-w-xl text-sm leading-relaxed text-slate-200/90 sm:text-base">
              Không cần đăng ký email hay tải app. Tạo phòng bằng mã 6 ký tự, chia sẻ QR mời bạn bè,
              hát YouTube đồng bộ thời gian thực, chỉnh Echo phòng thu, gọi đồ ảo bay lên bàn VIP và
              tâm sự cùng AI Bartender Bé Vy.
            </p>
          </div>

          {/* 1-Click Demo CTA for immediate trial */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleQuickDemo}
              disabled={demoLoading || submitting}
              className="neon-glow-cyan inline-flex items-center gap-2.5 rounded-2xl border border-cyan-300/60 bg-cyan-500/20 px-5 py-3 text-sm font-bold text-cyan-100 backdrop-blur transition hover:bg-cyan-500/30 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <PlayCircle className="h-5 w-5 text-cyan-300" />
              <span>{demoLoading ? 'Đang mở sân khấu Demo...' : 'Vào thử 1 chạm (Demo VIP)'}</span>
            </button>
            <span className="text-xs text-slate-300">
              Không cần nhập tên · Tự tạo phòng riêng để trải nghiệm ngay
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            {[
              { icon: Mic2, label: 'Vocal Studio & Echo' },
              { icon: QrCode, label: 'Mã phòng & QR' },
              { icon: Wine, label: 'Gọi đồ ảo 3D' },
              { icon: Sparkles, label: 'AI Bartender Bé Vy' },
            ].map((item) => (
              <div
                key={item.label}
                className="glass-card flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-100"
              >
                <item.icon className="h-4 w-4 shrink-0 text-cyan-400" />
                <span>{item.label}</span>
              </div>
            ))}
          </div>

          {/* Live public rooms preview */}
          {publicRooms.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-semibold tracking-wider text-purple-300 uppercase">
                Phòng VIP đang mở ({publicRooms.length})
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {publicRooms.slice(0, 4).map((rm) => (
                  <button
                    key={rm.code}
                    type="button"
                    onClick={() => quickJoinRoom(rm)}
                    className="glass-card group flex items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition hover:border-cyan-400/60 hover:bg-cyan-500/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">{rm.name}</span>
                        {rm.isLocked && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                      </div>
                      <p className="truncate text-xs text-slate-300">
                        Mã: <strong className="text-cyan-300">{rm.code}</strong> · {rm.hostName}
                      </p>
                    </div>
                    <span className="ml-2 flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-slate-100">
                      <Users className="h-3 w-3 text-pink-400" />
                      {rm.participantCount}/{rm.maxParticipants}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Glassmorphism Onboarding Card */}
        <div className="w-full max-w-md shrink-0 self-center lg:self-auto">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="glass-panel rounded-3xl p-5 sm:p-7 space-y-5"
          >
            {/* Mode Switch */}
            <div className="grid grid-cols-2 rounded-2xl bg-black/45 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('create');
                  setError(null);
                }}
                className={`rounded-xl py-2 text-sm font-semibold transition ${
                  mode === 'create'
                    ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-lg shadow-pink-500/30'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Tạo phòng VIP
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('join');
                  setError(null);
                }}
                className={`rounded-xl py-2 text-sm font-semibold transition ${
                  mode === 'join'
                    ? 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white shadow-lg shadow-cyan-500/30'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Vào bằng mã
              </button>
            </div>

            {/* Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                <label htmlFor="guest-name">Tên hiển thị của bạn</label>
                <span className={name.length > MAX_DISPLAY_NAME_LENGTH ? 'text-rose-400' : 'text-slate-400'}>
                  {name.length}/{MAX_DISPLAY_NAME_LENGTH}
                </span>
              </div>
              <input
                id="guest-name"
                type="text"
                maxLength={MAX_DISPLAY_NAME_LENGTH + 4}
                autoComplete="nickname"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Tuấn Hưng, Bé Mây..."
                className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
              />
            </div>

            {/* Gender */}
            {/* @trace: REQ-015 — Clear hint that options load real 3D human models tinted with chosen neon aura */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <span className="text-xs font-medium text-slate-200">Nhân vật Avatar 3D</span>
                <span className="text-[10px] text-cyan-300/85">Model người thật 3D + hào quang neon</span>
              </div>
              <div role="radiogroup" aria-label="Giới tính avatar 3D" className="grid grid-cols-3 gap-2">
                {GENDER_OPTIONS.map((opt) => {
                  const active = gender === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={`${opt.label} — ${opt.hint}, tự nhuộm hào quang theo màu neon`}
                      onClick={() => setGender(opt.value)}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-2 text-center transition ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/20 text-white shadow-inner shadow-cyan-400/25'
                          : 'border-white/10 bg-black/35 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <span className="flex items-center gap-1 whitespace-nowrap text-sm font-semibold">
                        <span>{opt.emoji}</span>
                        <span>{opt.label}</span>
                      </span>
                      <span className="text-[9px] leading-tight text-slate-300/80">
                        {opt.value === 'neutral' ? 'Trung tính 3D' : 'Người thật 3D'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Neon Color Swatches */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <span className="text-xs font-medium text-slate-200">Màu hào quang Neon</span>
                <span className="text-[10px] text-slate-400">Nhuộm vòng chân & ánh sáng nhân vật</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {AVATAR_NEON_COLORS.map((hex) => {
                  const selected = color.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Chọn màu ${hex}`}
                      onClick={() => setColor(hex)}
                      className={`h-8 w-8 rounded-full transition ${
                        selected ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#120926]' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{
                        backgroundColor: hex,
                        boxShadow: selected ? `0 0 16px ${hex}` : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Room Name / Code Input */}
            {mode === 'create' ? (
              <div className="space-y-1.5">
                <label htmlFor="room-name" className="text-xs font-medium text-slate-200">
                  Tên phòng VIP (tùy chọn)
                </label>
                <input
                  id="room-name"
                  type="text"
                  maxLength={48}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="VD: Quẩy cuối tuần cùng team 🔥"
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-pink-400 focus:outline-none focus:ring-2 focus:ring-pink-400/25"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="room-code" className="text-xs font-medium text-slate-200">
                  Mã phòng 6 ký tự
                </label>
                <input
                  id="room-code"
                  type="text"
                  maxLength={6}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="VD: AB12CD"
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-2.5 font-mono text-base font-bold tracking-[0.25em] text-cyan-300 uppercase placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-100">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || demoLoading}
              className="neon-glow-pink flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-500 via-purple-500 to-cyan-500 py-3.5 text-sm font-bold text-white transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>
                {submitting
                  ? 'Đang mở cửa phòng VIP...'
                  : mode === 'create'
                    ? 'Tạo phòng VIP & Vào hát'
                    : 'Vào phòng ngay'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <p className="text-center text-[11px] leading-relaxed text-slate-300/90">
              Phiên khách lưu tự động bằng cookie 30 ngày · Không lưu âm thanh micro · Chat phòng tạm thời.
            </p>
          </form>
        </div>
      </main>

      {/* Footer with Privacy & Terms */}
      <footer className="relative z-10 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-4 text-xs text-slate-300 sm:px-6 lg:px-10 safe-pb">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-400" />
          <span>© 2026 KTVgo Next · Trải nghiệm Karaoke 3D an toàn & riêng tư</span>
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => openLegal('privacy')}
            className="underline decoration-white/25 underline-offset-4 transition hover:text-cyan-300 hover:decoration-cyan-300"
          >
            Chính sách Bảo mật
          </button>
          <button
            type="button"
            onClick={() => openLegal('terms')}
            className="underline decoration-white/25 underline-offset-4 transition hover:text-pink-300 hover:decoration-pink-300"
          >
            Điều khoản Sử dụng
          </button>
        </div>
      </footer>

      {legalOpen && (
        <Suspense fallback={null}>
          <LegalModal
            open={legalOpen}
            initialTab={legalTab}
            onClose={() => setLegalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
