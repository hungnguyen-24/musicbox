import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ChatMessage,
  GuestUser,
  ReactionEmoji,
  ReactionEvent,
  RoomSnapshot,
  SocketAck,
  TableOrder,
  VocalScoreBreakdown,
  VocalScoreReport,
} from '../../shared/types';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface ToastNotice {
  id: string;
  text: string;
  kind: 'info' | 'error' | 'order';
}

export interface UseRoomSocketReturn {
  socket: Socket | null;
  getSocket: () => Socket | null;
  connectionState: ConnectionState;
  room: RoomSnapshot | null;
  messages: ChatMessage[];
  reactions: ReactionEvent[];
  toasts: ToastNotice[];
  joinError: string | null;
  kickedReason: string | null;
  forceMuted: boolean;
  lastOrderBurst: TableOrder | null;
  latestScoreReport: VocalScoreReport | null;
  dismissScoreReport: () => void;
  emitAddTrack: (input: {
    youtubeInput: string;
    title?: string;
    artist?: string;
    genre?: string;
    durationSec?: number;
  }) => Promise<SocketAck>;
  emitRemoveTrack: (trackId: string) => Promise<SocketAck>;
  emitPrioritizeTrack: (trackId: string) => Promise<SocketAck>;
  emitTogglePlay: () => Promise<SocketAck>;
  emitSyncPlayback: (payload: { isPlaying: boolean; positionSec?: number }) => Promise<SocketAck>;
  emitNextTrack: () => Promise<SocketAck>;
  emitSendChat: (text: string) => Promise<SocketAck>;
  emitReaction: (emoji: ReactionEmoji) => Promise<SocketAck>;
  emitPlaceOrder: (itemId: string, quantity: number) => Promise<SocketAck>;
  emitVocalState: (state: { isSinging: boolean; isMuted: boolean; micLevel: number }) => void;
  emitScoreReport: (payload: {
    score: number;
    voicedSeconds: number;
    trackId: string;
    trackTitle: string;
    breakdown: VocalScoreBreakdown;
  }) => Promise<SocketAck<VocalScoreReport>>;
  emitKick: (targetUserId: string, ban?: boolean) => Promise<SocketAck>;
  emitForceMute: (targetUserId: string, muted?: boolean) => Promise<SocketAck>;
  emitToggleLock: (locked: boolean) => Promise<SocketAck>;
  leaveRoom: () => void;
  dismissToast: (id: string) => void;
  pushToast: (text: string, kind?: ToastNotice['kind']) => void;
}

/**
 * Hook quản lý kết nối Socket.IO realtime với tự động reconnect & đồng bộ toàn bộ phòng hát.
 */
// @trace: REQ-002, REQ-004, REQ-005, REQ-006, REQ-007, REQ-009, REQ-010
export function useRoomSocket(roomCode: string, user: GuestUser | null): UseRoomSocketReturn {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [forceMuted, setForceMuted] = useState(false);
  const [lastOrderBurst, setLastOrderBurst] = useState<TableOrder | null>(null);
  const [latestScoreReport, setLatestScoreReport] = useState<VocalScoreReport | null>(null);
  const scoreDismissTimerRef = useRef<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);

  const dismissScoreReport = useCallback(() => {
    if (scoreDismissTimerRef.current !== null) {
      window.clearTimeout(scoreDismissTimerRef.current);
      scoreDismissTimerRef.current = null;
    }
    setLatestScoreReport(null);
  }, []);

  const pushToast = useCallback((text: string, kind: ToastNotice['kind'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    if (!user || !roomCode) return;

    setConnectionState('connecting');
    setJoinError(null);
    setKickedReason(null);

    const socket = io({
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;
    setSocketInstance(socket);

    const performJoin = () => {
      socket.emit(
        'room:join',
        {
          roomCode,
          user: {
            id: user.id,
            sessionId: user.sessionId,
            name: user.name,
            gender: user.gender,
            color: user.color,
          },
        },
        (res: SocketAck<RoomSnapshot>) => {
          if (res?.ok && res.data) {
            setRoom(res.data);
            setJoinError(null);
          } else {
            setJoinError(res?.error?.message || 'Không thể vào phòng lúc này.');
          }
        }
      );
    };

    socket.on('connect', () => {
      setConnectionState('connected');
      performJoin();
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.on('connect_error', () => {
      setConnectionState('disconnected');
    });

    socket.on('room:updated', (snapshot: RoomSnapshot) => {
      setRoom(snapshot);
    });

    socket.on('chat:message', (msg: ChatMessage) => {
      setMessages((prev) => [...prev.slice(-119), msg]);
    });

    socket.on('reaction:burst', (event: ReactionEvent) => {
      setReactions((prev) => [...prev.slice(-24), event]);
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== event.id));
      }, 2600);
    });

    socket.on('order:served', (order: TableOrder) => {
      setLastOrderBurst(order);
      pushToast(`${order.emoji} ${order.orderedByName} vừa gọi ${order.quantity}× ${order.itemName}!`, 'order');
    });

    // @trace: REQ-014
    socket.on('vocal:score-result', (report: VocalScoreReport) => {
      setLatestScoreReport(report);
      if (scoreDismissTimerRef.current !== null) {
        window.clearTimeout(scoreDismissTimerRef.current);
      }
      scoreDismissTimerRef.current = window.setTimeout(() => {
        setLatestScoreReport((curr) => (curr?.id === report.id ? null : curr));
      }, 10000);
      pushToast(
        `🏆 ${report.userName} đạt ${report.score}/100 (${report.grade}) — ${report.title}`,
        'order'
      );
    });

    socket.on('room:kicked', (payload: { reason?: string }) => {
      setKickedReason(payload?.reason || 'Bạn đã bị chủ phòng mời ra ngoài.');
      setRoom(null);
    });

    socket.on('vocal:force-muted', (payload: { muted: boolean }) => {
      setForceMuted(Boolean(payload?.muted));
      pushToast(
        payload?.muted
          ? 'Chủ phòng đã tạm thời tắt micro của bạn.'
          : 'Chủ phòng đã mở lại quyền micro cho bạn.',
        payload?.muted ? 'error' : 'info'
      );
    });

    return () => {
      if (scoreDismissTimerRef.current !== null) {
        window.clearTimeout(scoreDismissTimerRef.current);
        scoreDismissTimerRef.current = null;
      }
      socket.emit('room:leave');
      socket.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
    };
  }, [roomCode, user, pushToast]);

  const emitWithAck = useCallback(
    (event: string, payload?: unknown): Promise<SocketAck> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          const error = {
            code: 'INVALID_ACTION' as const,
            message: 'Mất kết nối tới phòng hát, đang thử kết nối lại...',
          };
          pushToast(error.message, 'error');
          resolve({ ok: false, error });
          return;
        }
        const cb = (res: SocketAck) => {
          if (!res?.ok && res?.error?.message) {
            pushToast(res.error.message, 'error');
          }
          resolve(res ?? { ok: true });
        };
        if (payload !== undefined) {
          socket.emit(event, payload, cb);
        } else {
          socket.emit(event, cb);
        }
      });
    },
    [pushToast]
  );

  return {
    socket: socketInstance,
    getSocket: useCallback(() => socketRef.current, []),
    connectionState,
    room,
    messages,
    reactions,
    toasts,
    joinError,
    kickedReason,
    forceMuted,
    lastOrderBurst,
    latestScoreReport,
    dismissScoreReport,
    emitAddTrack: useCallback((input) => emitWithAck('queue:add', input), [emitWithAck]),
    emitRemoveTrack: useCallback(
      (trackId) => emitWithAck('queue:remove', { trackId }),
      [emitWithAck]
    ),
    emitPrioritizeTrack: useCallback(
      (trackId) => emitWithAck('queue:prioritize', { trackId }),
      [emitWithAck]
    ),
    emitTogglePlay: useCallback(() => emitWithAck('player:toggle'), [emitWithAck]),
    emitSyncPlayback: useCallback(
      (payload) => emitWithAck('player:sync', payload),
      [emitWithAck]
    ),
    emitNextTrack: useCallback(() => emitWithAck('player:next'), [emitWithAck]),
    emitSendChat: useCallback((text) => emitWithAck('chat:send', { text }), [emitWithAck]),
    emitReaction: useCallback((emoji) => emitWithAck('reaction:send', { emoji }), [emitWithAck]),
    emitPlaceOrder: useCallback(
      (itemId, quantity) => emitWithAck('order:place', { itemId, quantity }),
      [emitWithAck]
    ),
    emitVocalState: useCallback((state) => {
      socketRef.current?.emit('vocal:state', state);
    }, []),
    emitScoreReport: useCallback(
      (payload) =>
        emitWithAck('vocal:score-submit', payload) as Promise<SocketAck<VocalScoreReport>>,
      [emitWithAck]
    ),
    emitKick: useCallback(
      (targetUserId, ban = false) => emitWithAck('host:kick', { targetUserId, ban }),
      [emitWithAck]
    ),
    emitForceMute: useCallback(
      (targetUserId, muted = true) => emitWithAck('host:mute', { targetUserId, muted }),
      [emitWithAck]
    ),
    emitToggleLock: useCallback((locked) => emitWithAck('host:lock', { locked }), [emitWithAck]),
    leaveRoom: useCallback(() => {
      socketRef.current?.emit('room:leave');
      socketRef.current?.disconnect();
    }, []),
    dismissToast,
    pushToast,
  };
}
