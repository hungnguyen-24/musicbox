import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  FastForward,
  Gauge,
  ListMusic,
  Lock,
  LogOut,
  Maximize2,
  MessageSquare,
  MicOff,
  Minimize2,
  Monitor,
  Pause,
  Play,
  PlusCircle,
  QrCode,
  Radio,
  Rewind,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Tv,
  Unlock,
  UserX,
  Users,
  Volume2,
  Wifi,
  WifiOff,
  Wine,
} from 'lucide-react';
import type {
  CameraPreset,
  CatalogTrack,
  GuestUser,
  RoomSnapshot,
} from '../../shared/types';
import { useRoomSocket } from '../hooks/useRoomSocket';
import { useVocalAudio } from '../hooks/useVocalAudio';
import { useWebRTCVoice } from '../hooks/useWebRTCVoice';
import { ChatPanel } from './ChatPanel';
import type { LegalTab } from './LegalModal';
import { SongQueuePanel } from './SongQueuePanel';
import { Stage3D } from './Stage3D';
import { VocalScoreModal } from './VocalScoreModal';
import { VocalStudioBar } from './VocalStudioBar';

const AiStaffDrawer = lazy(() => import('./AiStaffDrawer'));
const InviteModal = lazy(() => import('./InviteModal'));
const LegalModal = lazy(() => import('./LegalModal'));
const VirtualBarModal = lazy(() => import('./VirtualBarModal'));

const CAMERA_KEY = 'ktvgo_camera_preset';
const PANEL_COLLAPSED_KEY = 'ktvgo_panel_collapsed';
const PLAYER_MODE_KEY = 'ktvgo_player_mode';
const QUALITY_MODE_KEY = 'ktvgo_quality_mode';
const SESSION_TOKEN_KEY = 'ktvgo_session_token';

export type PlayerScreenMode = 'standard' | 'theater' | 'pip';
export type QualityMode = 'auto' | 'low' | 'high';
type MobileView = 'stage' | 'queue' | 'chat' | 'members';

const QUALITY_MODE_OPTIONS: ReadonlyArray<{
  id: QualityMode;
  label: string;
  title: string;
}> = [
  { id: 'auto', label: 'Tự động', title: 'Tự động cân bằng độ nét & FPS mượt mà' },
  { id: 'low', label: 'Mượt', title: 'Ưu tiên mượt mà, giảm tải GPU & tiết kiệm pin' },
  { id: 'high', label: 'Cao', title: 'Đồ họa sắc nét tối đa (DPR cao)' },
];

/**
 * Kiểm tra phần tử đang focus có phải ô nhập liệu hay vùng soạn thảo (để bỏ qua phím tắt).
 */
// @trace: REQ-015
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest('[contenteditable=""], [contenteditable="true"], [role="textbox"]')
  );
}

/**
 * Kiểm tra phần tử đang focus có tự xử lý phím Space (button/link) hay không.
 */
// @trace: REQ-015
function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
  return Boolean(target.closest('button, a, [role="button"]'));
}

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'stage', label: 'Sân khấu' },
  { id: 'lounge', label: 'Toàn phòng' },
  { id: 'vip', label: 'Bàn VIP' },
  { id: 'orbit', label: 'Xoay tự do' },
];

const PLAYER_MODE_OPTIONS: Array<{
  id: PlayerScreenMode;
  label: string;
  title: string;
  icon: typeof Monitor;
}> = [
  {
    id: 'standard',
    label: 'Màn hình 3D',
    title: 'Gắn trực tiếp lên màn hình LED sân khấu 3D',
    icon: Monitor,
  },
  { id: 'theater', label: 'Rạp hát', title: 'Phóng to chính giữa để dễ đọc lời', icon: Maximize2 },
  { id: 'pip', label: 'Thu nhỏ', title: 'Thu nhỏ góc màn hình (PiP)', icon: Minimize2 },
];

interface YTPlayerLike {
  playVideo?: () => void;
  pauseVideo?: () => void;
  loadVideoById?: (videoId: string) => void;
  seekTo?: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime?: () => number;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  unMute?: () => void;
  mute?: () => void;
  isMuted?: () => boolean;
  getPlayerState?: () => number;
  destroy?: () => void;
}

/**
 * Tính vị trí phát nhạc hiệu lực (giây) từ snapshot phòng trên server.
 */
// @trace: REQ-004
function computeEffectivePlaybackPosition(
  playback?: { isPlaying: boolean; positionSec: number; updatedAt: number } | null
): number {
  if (!playback) return 0;
  if (!playback.isPlaying) return Math.max(0, playback.positionSec);
  const elapsedSec = Math.max(0, (Date.now() - playback.updatedAt) / 1000);
  return Math.max(0, playback.positionSec + elapsedSec);
}

interface YTApiGlobal {
  Player?: new (
    element: HTMLElement | string,
    config: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerLike }) => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerLike;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING?: number;
  };
}

let ytApiPromise: Promise<YTApiGlobal | null> | null = null;

/**
 * Tải YouTube IFrame API an toàn theo kiểu singleton, fallback êm nếu mạng/adblock chặn script.
 */
// @trace: REQ-004, REQ-010
function loadYouTubeIframeApi(): Promise<YTApiGlobal | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const win = window as unknown as {
    YT?: YTApiGlobal;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (win.YT?.Player) {
    return Promise.resolve(win.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve(win.YT ?? null), 6000);
    const prevReady = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof prevReady === 'function') prevReady();
      resolve(win.YT ?? null);
    };

    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(null);
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

/**
 * Gửi lệnh điều khiển tới YouTube iframe qua postMessage (fallback khi YT.Player chưa sẵn sàng).
 */
function postYouTubeCommand(iframe: HTMLIFrameElement | null, func: string, args: unknown[] = []) {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      'https://www.youtube.com'
    );
  } catch {
    // ignore cross-origin postMessage restrictions
  }
}

export interface RoomViewProps {
  roomCode: string;
  user: GuestUser;
  initialSnapshot?: RoomSnapshot | null;
  onExit: () => void;
}

/**
 * Màn hình chính phòng Karaoke 3D Cyberpunk VIP Lounge:
 * HUD Glassmorphism, YouTube IFrame API Sync (Sân khấu / Rạp hát / PiP), Auto-Next cho Host,
 * Vocal Studio, WebRTC voice slot, mobile bottom navigation và lazy modals.
 */
// @trace: REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-010, REQ-013
export function RoomView({ roomCode, user, initialSnapshot, onExit }: RoomViewProps) {
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(CAMERA_KEY) : null;
    if (saved === 'stage' || saved === 'lounge' || saved === 'vip' || saved === 'orbit') {
      return saved;
    }
    return 'stage';
  });
  const [panelCollapsed, setPanelCollapsed] = useState<boolean>(() => {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(PANEL_COLLAPSED_KEY) === 'true'
      : false;
  });
  const [playerMode, setPlayerMode] = useState<PlayerScreenMode>(() => {
    const saved =
      typeof window !== 'undefined' ? window.localStorage.getItem(PLAYER_MODE_KEY) : null;
    if (saved === 'standard' || saved === 'theater' || saved === 'pip') return saved;
    return 'standard';
  });
  // @trace: REQ-015 — Persisted 3D graphics quality mode selector
  const [qualityMode, setQualityMode] = useState<QualityMode>(() => {
    const saved =
      typeof window !== 'undefined' ? window.localStorage.getItem(QUALITY_MODE_KEY) : null;
    if (saved === 'auto' || saved === 'low' || saved === 'high') return saved;
    return 'auto';
  });
  const [isSkipping, setIsSkipping] = useState(false);
  const [recoveryCreating, setRecoveryCreating] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'queue' | 'chat' | 'members'>('queue');
  const [mobileView, setMobileView] = useState<MobileView>('stage');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  const [showPlayer, setShowPlayer] = useState(true);
  const [ytApiFallback, setYtApiFallback] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [celebrationNonce, setCelebrationNonce] = useState(0);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const stageScreenOverlayRef = useRef<HTMLDivElement | null>(null);
  const fallbackIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerLike | null>(null);
  const ytReadyRef = useRef(false);
  const loadedVideoIdRef = useRef<string | null>(null);
  const autoAdvancedTrackIdRef = useRef<string | null>(null);
  const skipInFlightRef = useRef(false);
  const skipCooldownTimerRef = useRef<number | null>(null);
  const leavingRef = useRef(false);
  const creatingRecoveryRef = useRef(false);

  const socket = useRoomSocket(roomCode, user);
  const room = socket.room ?? initialSnapshot ?? null;

  const vocal = useVocalAudio((state) => {
    socket.emitVocalState(state);
  });

  // @trace: REQ-005, REQ-012
  const voice = useWebRTCVoice({
    socket: socket.socket,
    roomCode,
    currentUserId: user.id,
    participants: room?.participants ?? [],
    localStream: vocal.activeStream,
    enabled: Boolean(room) && socket.connectionState === 'connected',
  });

  const isHost = Boolean(room && room.hostId === user.id);
  const currentTrack = room?.currentTrack ?? null;
  const isPlaying = Boolean(room?.playback.isPlaying);
  const playbackUpdatedAt = room?.playback.updatedAt ?? 0;
  const musicVolume = vocal.settings.musicVolume;

  // Keep latest state in refs for YouTube API callbacks
  const isHostRef = useRef(isHost);
  const currentTrackIdRef = useRef<string | null>(currentTrack?.id ?? null);
  const isPlayingRef = useRef(isPlaying);
  const playbackRef = useRef(room?.playback ?? null);
  const musicVolumeRef = useRef(musicVolume);
  const emitNextTrackRef = useRef(socket.emitNextTrack);
  const emitSyncPlaybackRef = useRef(socket.emitSyncPlayback);
  const suppressLocalSyncUntilRef = useRef<number>(0);
  const lastObservedPosRef = useRef<{ time: number; at: number } | null>(null);
  const prevTrackRef = useRef<{ id: string; title: string } | null>(
    currentTrack ? { id: currentTrack.id, title: currentTrack.title } : null
  );
  const submittedTrackIdRef = useRef<string | null>(null);
  const scoringEnabledRef = useRef(vocal.scoringEnabled);
  const buildScoreReportRef = useRef(vocal.buildScoreReport);
  const resetVocalScoreRef = useRef(vocal.resetVocalScore);
  const emitScoreReportRef = useRef(socket.emitScoreReport);
  const lastCelebratedReportIdRef = useRef<string | null>(null);

  useEffect(() => {
    isHostRef.current = isHost;
    currentTrackIdRef.current = currentTrack?.id ?? null;
    isPlayingRef.current = isPlaying;
    playbackRef.current = room?.playback ?? null;
    musicVolumeRef.current = musicVolume;
    emitNextTrackRef.current = socket.emitNextTrack;
    emitSyncPlaybackRef.current = socket.emitSyncPlayback;
    scoringEnabledRef.current = vocal.scoringEnabled;
    buildScoreReportRef.current = vocal.buildScoreReport;
    resetVocalScoreRef.current = vocal.resetVocalScore;
    emitScoreReportRef.current = socket.emitScoreReport;
  }, [
    isHost,
    currentTrack?.id,
    isPlaying,
    room?.playback,
    musicVolume,
    socket.emitNextTrack,
    socket.emitSyncPlayback,
    vocal.scoringEnabled,
    vocal.buildScoreReport,
    vocal.resetVocalScore,
    socket.emitScoreReport,
  ]);

  // Dismiss any visible scorecard immediately when user turns scoring OFF
  // @trace: REQ-014
  useEffect(() => {
    if (!vocal.scoringEnabled) {
      socket.dismissScoreReport();
    }
  }, [vocal.scoringEnabled, socket.dismissScoreReport]);

  // @trace: REQ-014 — Submit scorecard to everyone in room
  const submitTrackScore = useCallback(
    (track: { id: string; title: string } | null) => {
      if (!scoringEnabledRef.current) return;
      if (!track || submittedTrackIdRef.current === track.id) return;
      const report = buildScoreReportRef.current({
        userId: user.id,
        userName: user.name,
        userColor: user.color,
        trackId: track.id,
        trackTitle: track.title,
      });
      if (!report) return;
      submittedTrackIdRef.current = track.id;
      void emitScoreReportRef.current({
        score: report.score,
        voicedSeconds: report.voicedSeconds,
        trackId: report.trackId,
        trackTitle: report.trackTitle,
        breakdown: report.breakdown,
      });
    },
    [user.id, user.name, user.color]
  );

  // @trace: REQ-014 — Manual one-click scorecard showcase
  const handleFinishScoring = useCallback(() => {
    if (!scoringEnabledRef.current) return;
    if (!currentTrack) return;
    if (submittedTrackIdRef.current === currentTrack.id) {
      // Allow re-sharing updated score if singer kept singing longer
      submittedTrackIdRef.current = null;
    }
    submitTrackScore({ id: currentTrack.id, title: currentTrack.title });
  }, [currentTrack, submitTrackScore]);

  // Trigger 3D stage fireworks when any singer achieves >= 80/100 (only while scoring is enabled)
  // @trace: REQ-014
  useEffect(() => {
    const report = socket.latestScoreReport;
    if (!vocal.scoringEnabled || !report || report.id === lastCelebratedReportIdRef.current) return;
    lastCelebratedReportIdRef.current = report.id;
    if (report.score >= 80) {
      setCelebrationNonce((n) => n + 1);
    }
  }, [socket.latestScoreReport, vocal.scoringEnabled]);

  const handleVideoEnded = useCallback(() => {
    const trackId = currentTrackIdRef.current;
    if (trackId && prevTrackRef.current?.id === trackId) {
      submitTrackScore(prevTrackRef.current);
    }
    if (!trackId || !isHostRef.current) return;
    if (autoAdvancedTrackIdRef.current === trackId) return;
    autoAdvancedTrackIdRef.current = trackId;
    void emitNextTrackRef.current();
  }, [submitTrackScore]);

  // Auto-submit previous song score (if >= 2.5s voiced) & reset vocal score on every track change
  // @trace: REQ-014
  useEffect(() => {
    const prev = prevTrackRef.current;
    const next = currentTrack ? { id: currentTrack.id, title: currentTrack.title } : null;
    if (prev?.id !== next?.id) {
      if (prev) {
        submitTrackScore(prev);
      }
      resetVocalScoreRef.current();
      submittedTrackIdRef.current = null;
      prevTrackRef.current = next;
    }
    if (currentTrack?.id !== autoAdvancedTrackIdRef.current) {
      autoAdvancedTrackIdRef.current = null;
    }
    lastObservedPosRef.current = null;
    setYtError(null);
  }, [currentTrack?.id, currentTrack?.title, submitTrackScore]);

  // Mount & manage dedicated YouTube IFrame API player (never mutates React iframe src)
  // @trace: REQ-004, REQ-010
  useEffect(() => {
    if (!showPlayer || !currentTrack?.youtubeId) {
      try {
        ytPlayerRef.current?.destroy?.();
      } catch {
        // ignore destroy error
      }
      ytReadyRef.current = false;
      ytPlayerRef.current = null;
      loadedVideoIdRef.current = null;
      if (ytHostRef.current) ytHostRef.current.innerHTML = '';
      setNeedsAudioUnlock(false);
      setYtApiFallback(false);
      return;
    }

    const videoId = currentTrack.youtubeId;

    // Reuse already-mounted YT.Player to preserve unlocked audio across songs
    if (ytReadyRef.current && ytPlayerRef.current?.loadVideoById) {
      if (loadedVideoIdRef.current !== videoId) {
        loadedVideoIdRef.current = videoId;
        setYtError(null);
        try {
          ytPlayerRef.current.loadVideoById(videoId);
          ytPlayerRef.current.setVolume?.(musicVolumeRef.current);
          if (musicVolumeRef.current > 0) ytPlayerRef.current.unMute?.();
          if (!isPlayingRef.current) {
            ytPlayerRef.current.pauseVideo?.();
          }
        } catch {
          // ignore
        }
      }
      return;
    }

    if (ytPlayerRef.current) return;

    let cancelled = false;
    let checkTimer: number | null = null;
    ytReadyRef.current = false;
    setYtApiFallback(false);

    const mountPlayer = async () => {
      const YT = await loadYouTubeIframeApi();
      if (cancelled || !ytHostRef.current) return;
      if (!YT?.Player) {
        setYtApiFallback(true);
        return;
      }

      ytHostRef.current.innerHTML = '';
      const playerMount = document.createElement('div');
      playerMount.className = 'h-full w-full';
      ytHostRef.current.appendChild(playerMount);
      loadedVideoIdRef.current = videoId;

      try {
        const player = new YT.Player(playerMount, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: {
            autoplay: isPlayingRef.current ? 1 : 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            controls: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              ytReadyRef.current = true;
              setYtError(null);
              lastObservedPosRef.current = null;
              suppressLocalSyncUntilRef.current = Date.now() + 1200;
              const target = ev.target;
              try {
                target.setVolume?.(musicVolumeRef.current);
                if (musicVolumeRef.current > 0) {
                  target.unMute?.();
                }
                const targetPos = computeEffectivePlaybackPosition(playbackRef.current);
                if (targetPos > 2.0) {
                  target.seekTo?.(targetPos, true);
                }
                if (isPlayingRef.current) {
                  target.playVideo?.();
                } else {
                  target.pauseVideo?.();
                }
              } catch {
                // ignore player method errors
              }

              // Detect browser autoplay block or muted start
              checkTimer = window.setTimeout(() => {
                if (cancelled || !isPlayingRef.current) return;
                try {
                  const st = target.getPlayerState?.();
                  const muted = Boolean(target.isMuted?.());
                  const notPlaying = st !== 1 && st !== 3;
                  if (muted || notPlaying) {
                    setNeedsAudioUnlock(true);
                  }
                } catch {
                  setNeedsAudioUnlock(true);
                }
              }, 1200);
            },
            onStateChange: (ev) => {
              const endedState = YT.PlayerState?.ENDED ?? 0;
              const playingState = YT.PlayerState?.PLAYING ?? 1;
              const pausedState = YT.PlayerState?.PAUSED ?? 2;

              if (ev.data === playingState) {
                setYtError(null);
                try {
                  setNeedsAudioUnlock(Boolean(ytPlayerRef.current?.isMuted?.()));
                } catch {
                  setNeedsAudioUnlock(false);
                }
                // Sync local Play / Scrub inside YouTube iframe to everyone else
                if (Date.now() >= suppressLocalSyncUntilRef.current) {
                  const localPos = ytPlayerRef.current?.getCurrentTime?.() ?? 0;
                  const expectedPos = computeEffectivePlaybackPosition(playbackRef.current);
                  if (!isPlayingRef.current || Math.abs(localPos - expectedPos) > 2.5) {
                    void emitSyncPlaybackRef.current({
                      isPlaying: true,
                      positionSec: Number.isFinite(localPos) ? localPos : undefined,
                    });
                  }
                }
              } else if (ev.data === pausedState) {
                // Sync local Pause inside YouTube iframe to everyone else!
                if (Date.now() >= suppressLocalSyncUntilRef.current && isPlayingRef.current) {
                  const localPos = ytPlayerRef.current?.getCurrentTime?.();
                  void emitSyncPlaybackRef.current({
                    isPlaying: false,
                    positionSec:
                      typeof localPos === 'number' && Number.isFinite(localPos)
                        ? localPos
                        : undefined,
                  });
                }
              } else if (ev.data === endedState) {
                handleVideoEnded();
              }
            },
            onError: (ev) => {
              const code = ev?.data;
              setNeedsAudioUnlock(false);
              if (code === 101 || code === 150) {
                setYtError(
                  'Kênh YouTube này đã tắt tính năng phát nhúng (lỗi ' +
                    code +
                    '). Hãy chuyển bài khác hoặc mở trực tiếp trên YouTube!'
                );
              } else if (code === 100) {
                setYtError('Video này không còn khả dụng hoặc đã bị xóa trên YouTube.');
              } else {
                setYtError('Không phát được video YouTube này lúc này (lỗi ' + (code ?? 'mạng') + ').');
              }
            },
          },
        });
        ytPlayerRef.current = player;
      } catch {
        setYtApiFallback(true);
        ytPlayerRef.current = null;
      }
    };

    void mountPlayer();

    return () => {
      cancelled = true;
      if (checkTimer !== null) window.clearTimeout(checkTimer);
      try {
        ytPlayerRef.current?.destroy?.();
      } catch {
        // ignore destroy error
      }
      ytReadyRef.current = false;
      ytPlayerRef.current = null;
      loadedVideoIdRef.current = null;
      if (ytHostRef.current) ytHostRef.current.innerHTML = '';
    };
  }, [showPlayer, Boolean(currentTrack?.youtubeId), handleVideoEnded]);

  // Trigger loadVideoById cleanly whenever track changes while player is already mounted
  useEffect(() => {
    const videoId = currentTrack?.youtubeId;
    if (!showPlayer || !videoId || !ytReadyRef.current || !ytPlayerRef.current?.loadVideoById) {
      return;
    }
    if (loadedVideoIdRef.current === videoId) return;
    loadedVideoIdRef.current = videoId;
    setYtError(null);
    try {
      ytPlayerRef.current.loadVideoById(videoId);
      ytPlayerRef.current.setVolume?.(musicVolumeRef.current);
      if (musicVolumeRef.current > 0) ytPlayerRef.current.unMute?.();
      if (!isPlayingRef.current) ytPlayerRef.current.pauseVideo?.();
    } catch {
      // ignore
    }
  }, [currentTrack?.youtubeId, showPlayer]);

  // Fallback postMessage listener for YouTube playerState updates
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube.com')) return;
      if (typeof event.data !== 'string') return;
      try {
        const payload = JSON.parse(event.data) as {
          event?: string;
          info?: { playerState?: number };
        };
        if (payload.event === 'infoDelivery' && payload.info?.playerState === 0) {
          handleVideoEnded();
        }
      } catch {
        // ignore non-JSON messages
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handleVideoEnded]);

  const currentVideoId = currentTrack?.youtubeId ?? null;

  // Sync musicVolume slider -> YouTube player volume (only on actual value/videoId change, NEVER on room:updated ticks!)
  // @trace: REQ-004, REQ-010
  useEffect(() => {
    if (!showPlayer || !currentVideoId) return;
    if (ytReadyRef.current && ytPlayerRef.current?.setVolume) {
      try {
        ytPlayerRef.current.setVolume(musicVolume);
        if (musicVolume > 0) ytPlayerRef.current.unMute?.();
      } catch {
        // fallback below
      }
    }
    if (ytApiFallback) {
      postYouTubeCommand(fallbackIframeRef.current, 'setVolume', [musicVolume]);
    }
  }, [musicVolume, showPlayer, currentVideoId, ytApiFallback]);

  // Remote -> Local playback & timestamp sync (triggered ONLY when playbackUpdatedAt or isPlaying changes)
  // @trace: REQ-004, REQ-010
  useEffect(() => {
    if (!showPlayer || !currentVideoId) return;
    suppressLocalSyncUntilRef.current = Date.now() + 900;
    lastObservedPosRef.current = null;

    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        const targetPos = computeEffectivePlaybackPosition(playbackRef.current);
        const localPos = ytPlayerRef.current.getCurrentTime?.() ?? 0;
        if (isPlaying) {
          if (Math.abs(localPos - targetPos) > 2.0) {
            ytPlayerRef.current.seekTo?.(targetPos, true);
          }
          ytPlayerRef.current.playVideo?.();
        } else {
          // ALWAYS force pauseVideo() regardless of buffering/transition state
          ytPlayerRef.current.pauseVideo?.();
          if (Math.abs(localPos - targetPos) > 1.5) {
            ytPlayerRef.current.seekTo?.(targetPos, true);
          }
        }
      } catch {
        // fallback below
      }
    }
    if (ytApiFallback) {
      postYouTubeCommand(fallbackIframeRef.current, isPlaying ? 'playVideo' : 'pauseVideo');
    }
  }, [isPlaying, playbackUpdatedAt, showPlayer, currentVideoId, ytApiFallback]);

  // Lightweight 1s seek/scrub detector: catches cached backward seeks & paused seeks inside YouTube iframe
  // @trace: REQ-004, REQ-010
  useEffect(() => {
    if (!showPlayer || !currentVideoId) {
      lastObservedPosRef.current = null;
      return;
    }

    const timer = window.setInterval(() => {
      if (!ytReadyRef.current || !ytPlayerRef.current?.getCurrentTime) return;
      const now = Date.now();
      if (now < suppressLocalSyncUntilRef.current) return;

      let localPos: number;
      let st: number | undefined;
      try {
        localPos = ytPlayerRef.current.getCurrentTime();
        st = ytPlayerRef.current.getPlayerState?.();
      } catch {
        return;
      }
      if (!Number.isFinite(localPos) || localPos < 0) return;

      const prev = lastObservedPosRef.current;
      if (prev) {
        if (st === 1) {
          const expectedLocal = prev.time + Math.max(0, (now - prev.at) / 1000);
          if (Math.abs(localPos - expectedLocal) > 2.2) {
            suppressLocalSyncUntilRef.current = now + 900;
            void emitSyncPlaybackRef.current({
              isPlaying: true,
              positionSec: Number(localPos.toFixed(1)),
            });
          }
        } else if (st === 2) {
          if (Math.abs(localPos - prev.time) > 1.2) {
            suppressLocalSyncUntilRef.current = now + 900;
            void emitSyncPlaybackRef.current({
              isPlaying: false,
              positionSec: Number(localPos.toFixed(1)),
            });
          }
        }
      }

      lastObservedPosRef.current = { time: localPos, at: now };
    }, 1000);

    return () => window.clearInterval(timer);
  }, [showPlayer, currentVideoId]);

  // Tua nhanh -10s / +10s đồng bộ cả phòng
  // @trace: REQ-004, REQ-010
  const handleSeekDelta = useCallback(
    (deltaSec: number) => {
      const now = Date.now();
      const rawCurrent = ytPlayerRef.current?.getCurrentTime?.();
      const basePos =
        typeof rawCurrent === 'number' && Number.isFinite(rawCurrent)
          ? rawCurrent
          : computeEffectivePlaybackPosition(playbackRef.current);
      const nextPos = Math.max(0, Number((basePos + deltaSec).toFixed(1)));

      suppressLocalSyncUntilRef.current = now + 900;
      lastObservedPosRef.current = { time: nextPos, at: now };
      try {
        ytPlayerRef.current?.seekTo?.(nextPos, true);
      } catch {
        // ignore
      }
      if (ytApiFallback) {
        postYouTubeCommand(fallbackIframeRef.current, 'seekTo', [nextPos, true]);
      }
      void socket.emitSyncPlayback({
        isPlaying: isPlayingRef.current,
        positionSec: nextPos,
      });
    },
    [socket, ytApiFallback]
  );

  // Explicit user-gesture audio unlock handler for browser autoplay policies
  // @trace: REQ-004, REQ-010
  const handleUnlockAudio = useCallback(() => {
    const targetVol = Math.max(50, musicVolumeRef.current);
    if (musicVolumeRef.current === 0) {
      vocal.updateSettings({ musicVolume: targetVol });
    }
    suppressLocalSyncUntilRef.current = Date.now() + 900;
    try {
      const targetPos = computeEffectivePlaybackPosition(playbackRef.current);
      if (targetPos > 2.0) {
        ytPlayerRef.current?.seekTo?.(targetPos, true);
      }
      ytPlayerRef.current?.unMute?.();
      ytPlayerRef.current?.setVolume?.(targetVol);
      ytPlayerRef.current?.playVideo?.();
    } catch {
      // ignore
    }
    if (ytApiFallback) {
      postYouTubeCommand(fallbackIframeRef.current, 'unMute');
      postYouTubeCommand(fallbackIframeRef.current, 'setVolume', [targetVol]);
      postYouTubeCommand(fallbackIframeRef.current, 'playVideo');
    }
    setNeedsAudioUnlock(false);
    setYtError(null);
  }, [vocal, ytApiFallback]);

  const handleTogglePlayClick = useCallback(() => {
    const nextPlaying = !isPlaying;
    suppressLocalSyncUntilRef.current = Date.now() + 900;
    let currentPos: number | undefined;
    try {
      const pos = ytPlayerRef.current?.getCurrentTime?.();
      if (typeof pos === 'number' && Number.isFinite(pos)) currentPos = pos;
      if (nextPlaying) {
        const targetVol = Math.max(50, musicVolumeRef.current);
        ytPlayerRef.current?.unMute?.();
        ytPlayerRef.current?.setVolume?.(targetVol);
        ytPlayerRef.current?.playVideo?.();
        setNeedsAudioUnlock(false);
      } else {
        ytPlayerRef.current?.pauseVideo?.();
      }
    } catch {
      // ignore
    }
    void socket.emitSyncPlayback({ isPlaying: nextPlaying, positionSec: currentPos });
  }, [isPlaying, socket]);

  // @trace: REQ-015 — Guard against double-click spam on nextTrack / skip actions
  const handleSkipTrack = useCallback(async () => {
    if (skipInFlightRef.current) return;
    skipInFlightRef.current = true;
    setIsSkipping(true);
    try {
      return await emitNextTrackRef.current();
    } finally {
      if (skipCooldownTimerRef.current !== null) {
        window.clearTimeout(skipCooldownTimerRef.current);
      }
      skipCooldownTimerRef.current = window.setTimeout(() => {
        skipInFlightRef.current = false;
        setIsSkipping(false);
        skipCooldownTimerRef.current = null;
      }, 400);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (skipCooldownTimerRef.current !== null) {
        window.clearTimeout(skipCooldownTimerRef.current);
      }
    };
  }, []);

  // @trace: REQ-015 — 1-click recovery when room code expired/deleted (joinError)
  const handleCreateNewRoomFromError = useCallback(async () => {
    if (creatingRecoveryRef.current) return;
    creatingRecoveryRef.current = true;
    setRecoveryCreating(true);
    setRecoveryError(null);
    try {
      let token: string | null = null;
      try {
        token = window.localStorage.getItem(SESSION_TOKEN_KEY);
      } catch {
        // ignore storage errors
      }
      let activeUser = user;
      const authRes = await fetch('/api/auth/guest', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: user.name,
          gender: user.gender,
          color: user.color,
        }),
      });
      const authData = await authRes.json().catch(() => null);
      if (authRes.ok && authData?.ok && authData.user) {
        activeUser = authData.user as GuestUser;
        if (typeof authData.token === 'string' && authData.token.trim()) {
          const nextToken = authData.token.trim();
          token = nextToken;
          try {
            window.localStorage.setItem(SESSION_TOKEN_KEY, nextToken);
          } catch {
            // ignore storage errors
          }
        }
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['x-session-token'] = token;

      const roomRes = await fetch('/api/rooms', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          name: `Phòng VIP của ${activeUser.name}`,
          hostName: activeUser.name,
          hostGender: activeUser.gender,
          hostColor: activeUser.color,
        }),
      });
      const roomData = await roomRes.json().catch(() => null);
      if (!roomRes.ok || !roomData?.ok || !roomData?.room?.code) {
        setRecoveryError(
          roomData?.error?.message || 'Không tạo được phòng mới lúc này. Hãy thử quay về trang chủ nhé!'
        );
        return;
      }
      window.location.assign(`/room/${encodeURIComponent(roomData.room.code)}`);
    } catch {
      setRecoveryError('Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.');
    } finally {
      creatingRecoveryRef.current = false;
      setRecoveryCreating(false);
    }
  }, [user]);

  useEffect(() => {
    if (socket.forceMuted && vocal.isMicActive) {
      vocal.forceMute();
    }
  }, [socket.forceMuted, vocal]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CAMERA_KEY, cameraPreset);
    } catch {
      // ignore storage errors
    }
  }, [cameraPreset]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_COLLAPSED_KEY, String(panelCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [panelCollapsed]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PLAYER_MODE_KEY, playerMode);
    } catch {
      // ignore storage errors
    }
  }, [playerMode]);

  // @trace: REQ-015 — Persist graphics quality mode preference
  useEffect(() => {
    try {
      window.localStorage.setItem(QUALITY_MODE_KEY, qualityMode);
    } catch {
      // ignore storage errors
    }
  }, [qualityMode]);

  // Stable refs so keyboard shortcut listener does not re-bind on every mic VU frame
  const toggleMicRef = useRef(vocal.toggleMic);
  const forceMutedRef = useRef(socket.forceMuted);
  const togglePlayRef = useRef(handleTogglePlayClick);
  const hasOverlayModalRef = useRef(false);
  useEffect(() => {
    toggleMicRef.current = vocal.toggleMic;
    forceMutedRef.current = socket.forceMuted;
    togglePlayRef.current = handleTogglePlayClick;
    hasOverlayModalRef.current = inviteOpen || barOpen || aiOpen || legalOpen;
  }, [vocal.toggleMic, socket.forceMuted, handleTogglePlayClick, inviteOpen, barOpen, aiOpen, legalOpen]);

  // Keyboard shortcuts: M = toggle mic, C = toggle side panel, Space = play/pause
  // Strictly ignores INPUT, TEXTAREA, SELECT, contentEditable, modifier combos, and key repeat.
  // @trace: REQ-010, REQ-015
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (e.key === 'm' || e.key === 'M') {
        if (!forceMutedRef.current) {
          void toggleMicRef.current();
        }
      } else if (e.key === 'c' || e.key === 'C') {
        if (!hasOverlayModalRef.current) {
          setPanelCollapsed((prev) => !prev);
        }
      } else if (e.code === 'Space' || e.key === ' ') {
        if (hasOverlayModalRef.current || isInteractiveControl(e.target)) return;
        if (currentTrackIdRef.current) {
          e.preventDefault();
          togglePlayRef.current();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const stageAudioLevel = vocal.isMicActive
    ? vocal.micLevel
    : isPlaying
      ? 0.35
      : 0.08;

  const handleQueueFromAi = async (track: CatalogTrack) => {
    await socket.emitAddTrack({
      youtubeInput: track.youtubeId,
      title: track.title,
      artist: track.artist,
      genre: track.genre,
      durationSec: track.durationSec,
    });
  };

  const handleLeave = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    vocal.forceMute();
    socket.leaveRoom();
    onExit();
  };

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const embedOrigin = typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';
  const isMountedOnStage3D =
    showPlayer && Boolean(currentTrack) && playerMode === 'standard' && mobileView === 'stage';

  // @trace: REQ-015 — Always call hook before early return (fixes Rules-of-Hooks crash on kick/joinError)
  // Reset inline matrix3d transforms when leaving 3D stage screen mode (Theater / PiP / Hidden)
  useEffect(() => {
    const el = stageScreenOverlayRef.current;
    if (!el) return;
    if (!isMountedOnStage3D) {
      el.style.transform = '';
      el.style.opacity = '';
      el.style.pointerEvents = '';
    }
  }, [isMountedOnStage3D, playerMode, showPlayer, mobileView]);

  if (socket.kickedReason || socket.joinError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090514] p-4 text-center">
        <div className="glass-panel max-w-md rounded-3xl p-7 space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="font-display text-xl font-bold text-white">
            {socket.kickedReason ? 'Đã rời khỏi phòng VIP' : 'Không thể vào phòng'}
          </h2>
          <p className="text-sm text-slate-300">{socket.kickedReason || socket.joinError}</p>
          {recoveryError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
              {recoveryError}
            </div>
          )}
          {/* @trace: REQ-015 — 1-click recovery CTA on expired/deleted room joinError */}
          <div className="space-y-2.5 pt-1">
            {socket.joinError && !socket.kickedReason && (
              <button
                type="button"
                disabled={recoveryCreating}
                onClick={() => void handleCreateNewRoomFromError()}
                className="neon-glow-cyan flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-300/60 bg-cyan-500/20 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <PlusCircle className="h-4 w-4 text-cyan-300" />
                <span>{recoveryCreating ? 'Đang tạo phòng mới...' : 'Tạo phòng mới ngay'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="w-full rounded-xl bg-gradient-to-r from-pink-500 to-cyan-500 py-3 text-sm font-bold text-white transition hover:brightness-110"
            >
              Quay về trang chủ
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderPanelContent = (tab: 'queue' | 'chat' | 'members') => (
    <>
      {tab === 'queue' && (
        <SongQueuePanel
          currentTrack={currentTrack}
          queue={room?.queue ?? []}
          currentUserId={user.id}
          isHost={isHost}
          onAddTrack={socket.emitAddTrack}
          onRemoveTrack={socket.emitRemoveTrack}
          onPrioritizeTrack={socket.emitPrioritizeTrack}
          onSkipTrack={handleSkipTrack}
        />
      )}

      {tab === 'chat' && (
        <ChatPanel messages={socket.messages} onSendMessage={socket.emitSendChat} />
      )}

      {tab === 'members' && (
        <div className="h-full space-y-2 overflow-y-auto pr-1 cyber-scrollbar">
          {(room?.participants ?? []).map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{
                    backgroundColor: p.color,
                    boxShadow: `0 0 10px ${p.color}`,
                  }}
                />
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate text-xs font-semibold text-white">
                    {p.name}
                    {p.id === user.id && (
                      <span className="text-[10px] text-cyan-300">(Bạn)</span>
                    )}
                    {p.isHost && <Crown className="h-3 w-3 text-amber-400" />}
                  </p>
                  <p className="text-[10px] text-slate-300">
                    {p.isSinging
                      ? '🎤 Đang hát...'
                      : p.forceMuted
                        ? '🔇 Đã bị tắt mic'
                        : 'Đang chill trong phòng'}
                  </p>
                </div>
              </div>

              {isHost && p.id !== user.id && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={p.forceMuted ? 'Mở khóa mic' : 'Tắt mic'}
                    onClick={() => socket.emitForceMute(p.id, !p.forceMuted)}
                    className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-amber-500/25 hover:text-amber-300"
                  >
                    <MicOff className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Mời rời phòng"
                    onClick={() => socket.emitKick(p.id, false)}
                    className="rounded-lg bg-white/10 p-1.5 text-slate-200 hover:bg-rose-500/25 hover:text-rose-300"
                  >
                    <UserX className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#090514] text-slate-100">
      {/* Full-viewport 3D Cyberpunk VIP Lounge Stage */}
      <div className="absolute inset-0">
        <Stage3D
          participants={room?.participants ?? []}
          tableOrders={room?.tableOrders ?? []}
          cameraPreset={cameraPreset}
          audioLevel={stageAudioLevel}
          isPlaying={isPlaying}
          currentTrackTitle={currentTrack?.title ?? null}
          lastOrderBurst={socket.lastOrderBurst}
          stageScreenElementRef={stageScreenOverlayRef}
          stageScreenActive={isMountedOnStage3D}
          celebrationNonce={celebrationNonce}
          qualityMode={qualityMode}
        />
      </div>

      {/* Single Persistent YouTube Player Overlay (projects onto 3D LED Stage Screen OR Theater/PiP — zero reloads!) */}
      {showPlayer && currentTrack && (
        <div
          ref={stageScreenOverlayRef}
          data-player-mode={playerMode}
          className={
            isMountedOnStage3D
              ? 'fixed left-0 top-0 z-[5] h-[540px] w-[960px] origin-top-left overflow-hidden rounded-[3px] bg-black shadow-[0_0_32px_rgba(34,211,238,0.22)] will-change-transform'
              : playerMode === 'theater'
                ? `fixed left-1/2 top-[56%] z-[25] w-[min(92vw,740px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-cyan-400/45 bg-black shadow-2xl shadow-purple-900/60 ${
                    mobileView !== 'stage' ? 'hidden md:block' : 'block'
                  }`
                : `fixed bottom-32 left-3 z-[25] w-[250px] overflow-hidden rounded-2xl border border-white/20 bg-black shadow-2xl sm:bottom-28 sm:left-4 sm:w-[300px] ${
                    mobileView !== 'stage' ? 'hidden md:block' : 'block'
                  }`
          }
        >
          <div className={isMountedOnStage3D ? 'relative h-full w-full bg-black' : 'relative aspect-video w-full bg-black'}>
            {ytApiFallback ? (
              <iframe
                key={currentTrack.youtubeId}
                ref={fallbackIframeRef}
                src={`https://www.youtube.com/embed/${currentTrack.youtubeId}?autoplay=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${
                  embedOrigin ? `&origin=${embedOrigin}` : ''
                }`}
                title={currentTrack.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            ) : (
              <div ref={ytHostRef} className="h-full w-full" />
            )}

            {/* Embed restriction / playback error fallback */}
            {ytError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0c061f]/95 p-6 text-center">
                <p className="max-w-md text-base leading-relaxed text-amber-200">{ytError}</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={isSkipping}
                    onClick={() => void handleSkipTrack()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <SkipForward className="h-4 w-4" /> {isSkipping ? 'Đang chuyển...' : 'Qua bài khác'}
                  </button>
                  <a
                    href={`https://www.youtube.com/watch?v=${currentTrack.youtubeId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <ExternalLink className="h-4 w-4" /> Mở trên YouTube
                  </a>
                </div>
              </div>
            )}

            {/* Autoplay / muted unlock pill (non-intrusive) */}
            {needsAudioUnlock && !ytError && (
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="neon-glow-cyan absolute bottom-14 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-cyan-300/80 bg-[#0c061f]/92 px-5 py-2.5 text-sm font-bold text-cyan-200 shadow-2xl transition hover:scale-105 hover:bg-cyan-400 hover:text-slate-950"
              >
                <Volume2 className="h-5 w-5 animate-pulse" />
                Bấm để bật tiếng nhạc
              </button>
            )}
          </div>
        </div>
      )}

      {/* Floating 3D Reaction Bursts */}
      <div className="pointer-events-none absolute inset-x-0 bottom-40 z-20 flex justify-center overflow-visible md:bottom-24 lg:bottom-36">
        {socket.reactions.map((ev, idx) => {
          const leftPercent = 20 + ((idx * 17 + ev.id.charCodeAt(0)) % 60);
          const drift = (idx % 2 === 0 ? 1 : -1) * (18 + (idx % 3) * 14);
          return (
            <div
              key={ev.id}
              className="reaction-burst fixed bottom-40 flex flex-col items-center md:bottom-24 lg:bottom-36"
              style={{
                left: `${leftPercent}%`,
                ['--drift' as string]: `${drift}px`,
              }}
            >
              <span className="text-4xl drop-shadow-[0_0_16px_rgba(236,72,153,0.75)]">{ev.emoji}</span>
              <span
                className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white"
                style={{ borderColor: ev.userColor }}
              >
                {ev.userName}
              </span>
            </div>
          );
        })}
      </div>

      {/* HUD Layer */}
      <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between p-2.5 sm:p-4 safe-pt safe-pb">
        {/* Top Bar */}
        <header className="pointer-events-auto flex flex-wrap items-center justify-between gap-2">
          {/* Room Identity */}
          <div className="glass-panel flex min-w-0 items-center gap-2.5 rounded-2xl px-3 py-1.5 sm:gap-3 sm:px-3.5 sm:py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="font-display text-sm font-extrabold">
                  <span className="text-pink-500">KTV</span>
                  <span className="text-cyan-400">go</span>
                </span>
                <span className="rounded-md bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wider text-cyan-300 sm:px-2 sm:text-xs">
                  {roomCode}
                </span>
                {room?.isLocked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
              </div>
              <p className="max-w-[140px] truncate text-[11px] text-slate-200/90 sm:max-w-[240px]">
                {room?.name ?? 'Đang đồng bộ phòng VIP...'}
              </p>
            </div>

            <div className="h-6 w-px bg-white/15" />

            <div className="flex items-center gap-1 text-xs text-slate-100">
              <Users className="h-3.5 w-3.5 text-pink-400" />
              <span className="font-semibold">
                {room?.participants.length ?? 1}/{room?.maxParticipants ?? 12}
              </span>
            </div>

            <div
              title={
                socket.connectionState === 'connected'
                  ? 'Kết nối realtime ổn định'
                  : 'Đang kết nối lại...'
              }
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                socket.connectionState === 'connected'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {socket.connectionState === 'connected' ? (
                <Wifi className="h-3 w-3" />
              ) : (
                <WifiOff className="h-3 w-3" />
              )}
              <span className="hidden sm:inline">
                {socket.connectionState === 'connected' ? 'Live' : 'Reconnecting'}
              </span>
            </div>

            {voice.voiceStatus !== 'idle' && voice.voiceStatus !== 'unsupported' && (
              <div
                data-testid="voice-peer-badge"
                title={
                  voice.voiceStatus === 'connected'
                    ? `Đang kết nối giọng hát P2P với ${voice.connectedPeersCount} bạn`
                    : voice.voiceStatus === 'connecting'
                      ? 'Đang thiết lập kênh thoại P2P...'
                      : 'Kênh thoại P2P tạm thời gián đoạn'
                }
                className={`hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold sm:flex ${
                  voice.voiceStatus === 'connected'
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/35'
                    : voice.voiceStatus === 'connecting'
                      ? 'bg-purple-500/20 text-purple-200'
                      : 'bg-rose-500/20 text-rose-200'
                }`}
              >
                <Radio className="h-3 w-3" />
                <span>
                  {voice.voiceStatus === 'connected'
                    ? `Voice ${voice.connectedPeersCount}`
                    : voice.voiceStatus === 'connecting'
                      ? 'Voice...'
                      : 'Voice lỗi'}
                </span>
              </div>
            )}

            {voice.remoteAudioBlocked && (
              <button
                type="button"
                onClick={voice.unlockRemoteAudio}
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-200 transition hover:bg-amber-400 hover:text-slate-950"
              >
                <Volume2 className="h-3 w-3 animate-pulse" />
                <span className="hidden sm:inline">Bấm để nghe mic phòng</span>
                <span className="sm:hidden">Bật mic phòng</span>
              </button>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setBarOpen(true)}
              aria-label="Gọi đồ ảo"
              className="glass-panel flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-amber-200 transition hover:border-amber-400/50 hover:bg-amber-500/15 sm:px-3"
            >
              <Wine className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Gọi đồ ảo</span>
            </button>

            <button
              type="button"
              onClick={() => setAiOpen(true)}
              aria-label="AI Bé Vy"
              className="glass-panel flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-cyan-200 transition hover:border-cyan-400/50 hover:bg-cyan-500/15 sm:px-3"
            >
              <Bot className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden sm:inline">AI Bé Vy</span>
            </button>

            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              aria-label="Mời bạn"
              className="glass-panel flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-pink-200 transition hover:border-pink-400/50 hover:bg-pink-500/15 sm:px-3"
            >
              <QrCode className="h-3.5 w-3.5 text-pink-400" />
              <span className="hidden sm:inline">Mời bạn</span>
            </button>

            <button
              type="button"
              onClick={() => openLegal('privacy')}
              title="Bảo mật & Điều khoản"
              aria-label="Bảo mật & Điều khoản"
              className="glass-panel hidden items-center rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 md:flex"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />
            </button>

            {isHost && (
              <button
                type="button"
                onClick={() => socket.emitToggleLock(!room?.isLocked)}
                title={room?.isLocked ? 'Mở khóa phòng' : 'Khóa phòng tạm thời'}
                aria-label={room?.isLocked ? 'Mở khóa phòng' : 'Khóa phòng'}
                className="glass-panel flex items-center rounded-xl px-2.5 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-500/20"
              >
                {room?.isLocked ? (
                  <Lock className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleLeave}
              title="Rời phòng"
              aria-label="Rời phòng"
              className="glass-panel flex items-center rounded-xl px-2.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Middle Area */}
        <div className="my-2 flex min-h-0 flex-1 items-start justify-between gap-3 overflow-hidden">
          {/* Left Stage Controls + Compact Now Playing Pill (hidden on mobile when inspecting queue/chat/members tab) */}
          <div
            className={`pointer-events-auto flex min-w-0 flex-1 flex-col gap-2 ${
              mobileView !== 'stage' ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Camera Presets + Compact 3D Graphics Mode Selector */}
            <div className="flex max-w-full flex-wrap items-center gap-1.5">
              <div className="glass-panel flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 cyber-scrollbar">
                <Camera className="ml-2 mr-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                {CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => setCameraPreset(cam.id)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      cameraPreset === cam.id
                        ? 'bg-gradient-to-r from-cyan-400 to-purple-500 text-slate-950'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* @trace: REQ-015 — Compact graphics quality selector (auto/low/high) */}
              <div
                role="group"
                aria-label="Chất lượng đồ họa 3D"
                className="glass-panel flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 cyber-scrollbar"
              >
                <Gauge className="ml-2 mr-0.5 h-3.5 w-3.5 shrink-0 text-pink-400" />
                <span className="hidden pr-1 text-[10px] font-semibold text-slate-300 sm:inline">
                  Đồ họa
                </span>
                {QUALITY_MODE_OPTIONS.map((opt) => {
                  const active = qualityMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.title}
                      aria-pressed={active}
                      onClick={() => setQualityMode(opt.id)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold transition sm:text-[11px] ${
                        active
                          ? 'bg-gradient-to-r from-pink-500 to-purple-500 text-white shadow-[0_0_10px_rgba(236,72,153,0.4)]'
                          : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Now Playing Control Pill (video itself is mounted on the giant 3D LED Stage Screen!) */}
            {showPlayer && currentTrack && (
              <div className="glass-panel flex w-fit max-w-full flex-col gap-1.5 rounded-2xl px-3 py-2 sm:max-w-[430px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-white">{currentTrack.title}</p>
                    <p className="truncate text-[10px] text-slate-300">
                      {currentTrack.artist} · {currentTrack.requestedByName}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleSeekDelta(-10)}
                      title="Tua lùi 10 giây (đồng bộ cả phòng)"
                      aria-label="Tua lùi 10 giây"
                      className="inline-flex items-center gap-0.5 rounded-lg bg-white/10 px-1.5 py-1.5 text-[10px] font-semibold text-slate-100 hover:bg-cyan-500/25 hover:text-cyan-200"
                    >
                      <Rewind className="h-3 w-3" />
                      <span>10s</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleTogglePlayClick}
                      aria-label={isPlaying ? 'Tạm dừng' : 'Phát tiếp'}
                      className="rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
                    >
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSeekDelta(10)}
                      title="Tua tới 10 giây (đồng bộ cả phòng)"
                      aria-label="Tua tới 10 giây"
                      className="inline-flex items-center gap-0.5 rounded-lg bg-white/10 px-1.5 py-1.5 text-[10px] font-semibold text-slate-100 hover:bg-cyan-500/25 hover:text-cyan-200"
                    >
                      <span>10s</span>
                      <FastForward className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isSkipping}
                      onClick={() => void handleSkipTrack()}
                      aria-label="Qua bài tiếp theo"
                      className="rounded-lg bg-white/10 p-1.5 text-white transition hover:bg-pink-500/35 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={`https://www.youtube.com/watch?v=${currentTrack.youtubeId}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Mở trên YouTube"
                      className="rounded-lg bg-white/10 p-1.5 text-cyan-300 hover:bg-cyan-500/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                {/* Compact Screen Mode Switcher */}
                <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1.5">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {PLAYER_MODE_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = playerMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.title}
                          onClick={() => setPlayerMode(opt.id)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-semibold transition ${
                            active
                              ? 'bg-cyan-400/25 text-cyan-200 ring-1 ring-cyan-400/50'
                              : 'text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPlayer(false)}
                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    Ẩn
                  </button>
                </div>
              </div>
            )}

            {!showPlayer && (
              <button
                type="button"
                onClick={() => setShowPlayer(true)}
                className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-white/15 bg-black/60 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 backdrop-blur hover:bg-black/75"
              >
                <Tv className="h-3.5 w-3.5" />
                Hiện màn hình YouTube
              </button>
            )}

            {/* Mic Error Banner */}
            {vocal.error && (
              <div className="w-fit max-w-md rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-100 backdrop-blur">
                <span>{vocal.error}</span>
                <button
                  type="button"
                  onClick={vocal.clearError}
                  className="ml-2 font-bold underline"
                >
                  Đóng
                </button>
              </div>
            )}
          </div>

          {/* Mobile Active Sheet (< md) */}
          {mobileView !== 'stage' && (
            <aside className="pointer-events-auto glass-panel flex h-full w-full flex-col rounded-2xl p-3 md:hidden">
              {renderPanelContent(mobileView)}
            </aside>
          )}

          {/* Desktop Right Collapsible Panel (>= md) */}
          <div className="pointer-events-auto hidden h-full shrink-0 items-start gap-1.5 md:flex">
            <button
              type="button"
              onClick={() => setPanelCollapsed((prev) => !prev)}
              title="Thu gọn/mở bảng bên (phím C)"
              className="glass-panel mt-2 flex h-9 w-7 items-center justify-center rounded-xl text-slate-200 hover:text-white"
            >
              {panelCollapsed ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            {!panelCollapsed && (
              <aside className="glass-panel flex h-full w-[320px] flex-col rounded-2xl p-3 lg:w-[345px]">
                {/* Tabs */}
                <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-black/45 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('queue')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                      activeTab === 'queue'
                        ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <ListMusic className="h-3.5 w-3.5" /> Chọn bài
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                      activeTab === 'chat'
                        ? 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('members')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                      activeTab === 'members'
                        ? 'bg-purple-500 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" /> Phòng ({room?.participants.length ?? 0})
                  </button>
                </div>

                {/* Tab Body */}
                <div className="min-h-0 flex-1">{renderPanelContent(activeTab)}</div>
              </aside>
            )}
          </div>
        </div>

        {/* Bottom Stack: Vocal Studio Bar + Mobile Bottom Nav Tabs */}
        <div className="pointer-events-auto space-y-2">
          <VocalStudioBar
            isMicActive={vocal.isMicActive}
            micLevel={vocal.micLevel}
            forceMuted={socket.forceMuted}
            settings={vocal.settings}
            preset={vocal.preset}
            onPresetChange={vocal.setPreset}
            monitorEnabled={vocal.monitorEnabled}
            onToggleMonitor={vocal.toggleMonitor}
            vocalScore={vocal.vocalScore}
            vocalStats={vocal.vocalStats}
            scoringEnabled={vocal.scoringEnabled}
            onToggleScoring={vocal.toggleScoring}
            onFinishScoring={currentTrack ? handleFinishScoring : undefined}
            micMode={vocal.micMode}
            onMicModeChange={vocal.setMicMode}
            audioDevices={vocal.audioDevices}
            selectedDeviceId={vocal.selectedDeviceId}
            onSelectDevice={vocal.setSelectedDeviceId}
            isBluetoothHandsFreeActive={vocal.isBluetoothHandsFreeActive}
            onToggleMic={vocal.toggleMic}
            onUpdateSettings={vocal.updateSettings}
            onSendReaction={socket.emitReaction}
          />

          {/* Mobile Bottom Navigation Tabs (< md) */}
          <nav
            aria-label="Điều hướng phòng trên điện thoại"
            className="glass-panel grid grid-cols-4 gap-1 rounded-2xl p-1 md:hidden"
          >
            {(
              [
                { id: 'stage', label: 'Sân khấu', icon: Tv },
                { id: 'queue', label: 'Chọn bài', icon: ListMusic },
                { id: 'chat', label: 'Chat', icon: MessageSquare },
                { id: 'members', label: `Phòng (${room?.participants.length ?? 0})`, icon: Users },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = mobileView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMobileView(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                    active
                      ? 'bg-gradient-to-r from-pink-500/80 to-purple-600/80 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Toast Notifications */}
      <div className="pointer-events-none fixed bottom-40 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 flex-col items-center gap-2 md:bottom-24 lg:bottom-36">
        {socket.toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-full border px-4 py-2 text-xs font-semibold shadow-xl backdrop-blur-md ${
              toast.kind === 'error'
                ? 'border-rose-400/50 bg-rose-950/90 text-rose-100'
                : toast.kind === 'order'
                  ? 'border-amber-400/50 bg-amber-950/90 text-amber-100'
                  : 'border-cyan-400/40 bg-slate-950/90 text-cyan-100'
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>

      {/* Broadcast Vocal Score Result Modal (REQ-014) */}
      <VocalScoreModal
        report={vocal.scoringEnabled ? socket.latestScoreReport : null}
        onClose={socket.dismissScoreReport}
      />

      {/* Lazy-loaded Modals & Drawers */}
      <Suspense fallback={null}>
        {inviteOpen && (
          <InviteModal
            open={inviteOpen}
            roomCode={roomCode}
            roomName={room?.name ?? `Phòng ${roomCode}`}
            onClose={() => setInviteOpen(false)}
          />
        )}

        {barOpen && (
          <VirtualBarModal
            open={barOpen}
            onClose={() => setBarOpen(false)}
            onOrder={socket.emitPlaceOrder}
          />
        )}

        {aiOpen && (
          <AiStaffDrawer
            open={aiOpen}
            roomCode={roomCode}
            sessionId={user.sessionId}
            userName={user.name}
            currentTrackTitle={currentTrack?.title}
            onClose={() => setAiOpen(false)}
            onQueueTrack={handleQueueFromAi}
          />
        )}

        {legalOpen && (
          <LegalModal
            open={legalOpen}
            initialTab={legalTab}
            onClose={() => setLegalOpen(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
