import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { KARAOKE_CATALOG } from '../shared/catalog';
import type {
  ChatMessage,
  Gender,
  ReactionEvent,
  SocketAck,
  VocalScoreReport,
} from '../shared/types';
import {
  parseYouTubeId,
  validateAvatarColor,
  validateChatMessage,
  validateDisplayName,
  validateGender,
  validateReaction,
  validateRoomCode,
  validateVocalScoreSubmission,
} from '../shared/validators';
import { getVocalRank } from '../shared/vocalScoring';
import type { AiCompanionService } from './aiCompanion';
import type { MetricsTracker } from './metrics';
import {
  fetchYouTubeOEmbed,
  type AddTrackInput,
  type RoomManager,
  type YouTubeOEmbedResolver,
} from './roomManager';
import { SocketFloodGuard, type SocketThrottleConfig } from './security';

interface SocketMemberMeta {
  roomCode: string;
  userId: string;
  sessionId: string;
  name: string;
  color: string;
}

// @trace: REQ-011, REQ-013
export interface SocketHandlerOptions {
  metrics?: MetricsTracker;
  throttleConfig?: SocketThrottleConfig;
  oEmbedResolver?: YouTubeOEmbedResolver;
}

/**
 * Đăng ký toàn bộ sự kiện Socket.IO thời gian thực (phòng, hàng chờ, chat, reaction, gọi đồ, mic, host).
 */
// @trace: REQ-002, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-011, REQ-013
export function registerSocketHandlers(
  io: Server,
  roomManager: RoomManager,
  aiService: AiCompanionService,
  options?: SocketHandlerOptions
): void {
  const socketMeta = new Map<string, SocketMemberMeta>();
  const userSocketMap = new Map<string, string>(); // `${roomCode}:${userId}` -> socketId
  const floodGuard = new SocketFloodGuard(options?.throttleConfig);
  const metrics = options?.metrics;
  const oEmbedResolver: YouTubeOEmbedResolver =
    options?.oEmbedResolver ?? ((youtubeId) => fetchYouTubeOEmbed(youtubeId));

  const rejectRateLimit = (ack?: (res: SocketAck) => void, message?: string) => {
    ack?.({
      ok: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: message ?? 'Bạn gửi thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.',
      },
    });
  };

  const memberKey = (roomCode: string, userId: string) => `${roomCode}:${userId}`;

  const detachFromCurrentRoom = (socket: Socket, reason: 'leave' | 'disconnect') => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;

    socketMeta.delete(socket.id);
    const key = memberKey(meta.roomCode, meta.userId);
    if (userSocketMap.get(key) === socket.id) {
      userSocketMap.delete(key);
    }

    socket.leave(meta.roomCode);
    aiService.clearContext(meta.sessionId, meta.roomCode);

    const leaveResult = roomManager.leaveRoom(meta.roomCode, meta.userId);
    if (!leaveResult.roomDeleted && leaveResult.snapshot) {
      io.to(meta.roomCode).emit('room:updated', leaveResult.snapshot);
      if (leaveResult.leftParticipant) {
        const sysMsg: ChatMessage = {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'system',
          text:
            reason === 'leave'
              ? `${leaveResult.leftParticipant.name} đã rời phòng.`
              : `${leaveResult.leftParticipant.name} đã ngắt kết nối.`,
          timestamp: Date.now(),
        };
        io.to(meta.roomCode).emit('chat:message', sysMsg);
      }
      if (leaveResult.newHostId) {
        const newHost = leaveResult.snapshot.participants.find(
          (p) => p.id === leaveResult.newHostId
        );
        if (newHost) {
          const hostMsg: ChatMessage = {
            id: crypto.randomUUID(),
            roomCode: meta.roomCode,
            type: 'system',
            text: `👑 Quyền chủ phòng đã tự động chuyển cho ${newHost.name}.`,
            timestamp: Date.now(),
          };
          io.to(meta.roomCode).emit('chat:message', hostMsg);
        }
      }
    }
  };

  io.on('connection', (socket: Socket) => {
    // @trace: REQ-002
    socket.on(
      'room:join',
      (
        payload: {
          roomCode: string;
          user: { id: string; sessionId?: string; name: string; gender: Gender; color: string };
        },
        ack?: (res: SocketAck) => void
      ) => {
        const codeCheck = validateRoomCode(payload?.roomCode);
        if (!codeCheck.ok) return ack?.({ ok: false, error: codeCheck.error });

        const nameCheck = validateDisplayName(payload?.user?.name);
        if (!nameCheck.ok) return ack?.({ ok: false, error: nameCheck.error });

        const genderCheck = validateGender(payload?.user?.gender);
        if (!genderCheck.ok) return ack?.({ ok: false, error: genderCheck.error });

        const colorCheck = validateAvatarColor(payload?.user?.color);
        if (!colorCheck.ok) return ack?.({ ok: false, error: colorCheck.error });

        const userId = String(payload?.user?.id || socket.id).slice(0, 64);
        const sessionId = String(payload?.user?.sessionId || userId).slice(0, 64);

        const prev = socketMeta.get(socket.id);
        if (prev && (prev.roomCode !== codeCheck.value || prev.userId !== userId)) {
          detachFromCurrentRoom(socket, 'leave');
        }

        const joinRes = roomManager.joinRoom(codeCheck.value, {
          id: userId,
          name: nameCheck.value,
          gender: genderCheck.value,
          color: colorCheck.value,
        });
        if (!joinRes.ok) return ack?.({ ok: false, error: joinRes.error });

        socketMeta.set(socket.id, {
          roomCode: codeCheck.value,
          userId,
          sessionId,
          name: nameCheck.value,
          color: colorCheck.value,
        });
        userSocketMap.set(memberKey(codeCheck.value, userId), socket.id);
        socket.join(codeCheck.value);

        io.to(codeCheck.value).emit('room:updated', joinRes.value);
        const sysMsg: ChatMessage = {
          id: crypto.randomUUID(),
          roomCode: codeCheck.value,
          type: 'system',
          text: `${nameCheck.value} đã bước vào phòng VIP! 🎤`,
          timestamp: Date.now(),
        };
        io.to(codeCheck.value).emit('chat:message', sysMsg);

        ack?.({ ok: true, data: joinRes.value });
      }
    );

    // @trace: REQ-002
    socket.on('room:leave', (ack?: (res: SocketAck) => void) => {
      detachFromCurrentRoom(socket, 'leave');
      ack?.({ ok: true });
    });

    // @trace: REQ-004, REQ-011, REQ-013
    socket.on('queue:add', async (payload: AddTrackInput, ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      if (!floodGuard.allow(socket.id, 'queue')) {
        return rejectRateLimit(ack, 'Bạn thêm bài quá nhanh. Vui lòng chờ vài giây nhé.');
      }

      let enrichedInput: AddTrackInput = payload;
      const ytCheck = parseYouTubeId(payload?.youtubeInput);
      const hasCustomTitle = Boolean(payload?.title?.trim());
      if (ytCheck.ok && !hasCustomTitle) {
        const inCatalog = KARAOKE_CATALOG.some((item) => item.youtubeId === ytCheck.value);
        if (!inCatalog) {
          try {
            const oembed = await oEmbedResolver(ytCheck.value);
            if (oembed) {
              enrichedInput = {
                ...payload,
                title: oembed.title,
                artist: payload?.artist?.trim() || oembed.authorName,
              };
            }
          } catch {
            // Fall back cleanly to default YouTube Karaoke title
          }
        }
      }

      // Ensure socket didn't leave/disconnect while resolving metadata
      const activeMeta = socketMeta.get(socket.id);
      if (!activeMeta || activeMeta.roomCode !== meta.roomCode) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn đã rời khỏi phòng.' },
        });
      }

      const res = roomManager.addTrack(activeMeta.roomCode, activeMeta.userId, enrichedInput);
      if (!res.ok) return ack?.({ ok: false, error: res.error });

      metrics?.recordTrackQueued();
      io.to(activeMeta.roomCode).emit('room:updated', res.value.snapshot);
      io.to(activeMeta.roomCode).emit('chat:message', {
        id: crypto.randomUUID(),
        roomCode: activeMeta.roomCode,
        type: 'system',
        text: res.value.autoStarted
          ? `🎵 ${activeMeta.name} đã bật bài: ${res.value.track.title}`
          : `➕ ${activeMeta.name} đã thêm vào hàng chờ: ${res.value.track.title}`,
        timestamp: Date.now(),
      } satisfies ChatMessage);

      ack?.({ ok: true, data: res.value.track });
    });

    // @trace: REQ-004
    socket.on('queue:remove', (payload: { trackId: string }, ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      const res = roomManager.removeTrack(meta.roomCode, meta.userId, payload?.trackId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      io.to(meta.roomCode).emit('room:updated', res.value);
      ack?.({ ok: true });
    });

    // @trace: REQ-004
    socket.on(
      'queue:prioritize',
      (payload: { trackId: string }, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        const res = roomManager.prioritizeTrack(meta.roomCode, meta.userId, payload?.trackId);
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('room:updated', res.value);
        ack?.({ ok: true });
      }
    );

    // @trace: REQ-004
    socket.on('player:toggle', (ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      const res = roomManager.togglePlayback(meta.roomCode, meta.userId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      io.to(meta.roomCode).emit('room:updated', res.value);
      ack?.({ ok: true, data: res.value.playback });
    });

    // @trace: REQ-004
    socket.on(
      'player:sync',
      (
        payload: { isPlaying: boolean; positionSec?: number },
        ack?: (res: SocketAck) => void
      ) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        const res = roomManager.setPlaybackState(meta.roomCode, meta.userId, {
          isPlaying: Boolean(payload?.isPlaying),
          positionSec:
            typeof payload?.positionSec === 'number' ? payload.positionSec : undefined,
        });
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('room:updated', res.value);
        ack?.({ ok: true, data: res.value.playback });
      }
    );

    // @trace: REQ-004
    socket.on('player:next', (ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      const res = roomManager.nextTrack(meta.roomCode, meta.userId);
      if (!res.ok) return ack?.({ ok: false, error: res.error });
      io.to(meta.roomCode).emit('room:updated', res.value);
      if (res.value.currentTrack) {
        io.to(meta.roomCode).emit('chat:message', {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'system',
          text: `⏭️ ${meta.name} chuyển sang bài: ${res.value.currentTrack.title}`,
          timestamp: Date.now(),
        } satisfies ChatMessage);
      }
      ack?.({ ok: true, data: res.value.currentTrack });
    });

    // @trace: REQ-005
    socket.on(
      'vocal:state',
      (payload: { isSinging: boolean; isMuted: boolean; micLevel: number }) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) return;
        const res = roomManager.updateVocalState(meta.roomCode, meta.userId, {
          isSinging: Boolean(payload?.isSinging),
          isMuted: Boolean(payload?.isMuted),
          micLevel: Number(payload?.micLevel ?? 0),
        });
        if (res.ok) {
          io.to(meta.roomCode).emit('room:updated', res.value);
        }
      }
    );

    // @trace: REQ-014
    socket.on(
      'vocal:score-submit',
      (payload: unknown, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        if (!floodGuard.allow(socket.id, 'order')) {
          return rejectRateLimit(ack, 'Bạn gửi bảng điểm hơi nhanh. Chờ một chút nhé.');
        }
        const validated = validateVocalScoreSubmission(payload);
        if (!validated.ok) {
          return ack?.({ ok: false, error: validated.error });
        }

        const { grade, title } = getVocalRank(validated.value.score);
        const report: VocalScoreReport = {
          id: crypto.randomUUID(),
          userId: meta.userId,
          userName: meta.name,
          userColor: meta.color,
          trackId: validated.value.trackId,
          trackTitle: validated.value.trackTitle,
          score: validated.value.score,
          grade,
          title,
          voicedSeconds: validated.value.voicedSeconds,
          breakdown: validated.value.breakdown,
          timestamp: Date.now(),
        };

        io.to(meta.roomCode).emit('vocal:score-result', report);
        io.to(meta.roomCode).emit('chat:message', {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'system',
          text: `🏆 ${meta.name} ghi ${report.score}/100 điểm (${report.grade} · ${report.title}) với bài "${report.trackTitle}"!`,
          timestamp: Date.now(),
        } satisfies ChatMessage);
        ack?.({ ok: true, data: report });
      }
    );

    // @trace: REQ-006, REQ-011
    socket.on('chat:send', (payload: { text: string }, ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      if (!floodGuard.allow(socket.id, 'chat')) {
        return rejectRateLimit(ack, 'Bạn nhắn tin quá nhanh. Vui lòng chậm lại nhé.');
      }
      const validated = validateChatMessage(payload?.text);
      if (!validated.ok) return ack?.({ ok: false, error: validated.error });

      const room = roomManager.getRoom(meta.roomCode);
      const participant = room?.participants.find((p) => p.id === meta.userId);

      const message: ChatMessage = {
        id: crypto.randomUUID(),
        roomCode: meta.roomCode,
        type: 'user',
        userId: meta.userId,
        userName: meta.name,
        userColor: meta.color,
        isHost: Boolean(participant?.isHost),
        text: validated.value,
        timestamp: Date.now(),
      };
      io.to(meta.roomCode).emit('chat:message', message);
      ack?.({ ok: true, data: message });
    });

    // @trace: REQ-006, REQ-011
    socket.on('reaction:send', (payload: { emoji: string }, ack?: (res: SocketAck) => void) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) {
        return ack?.({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
        });
      }
      if (!floodGuard.allow(socket.id, 'reaction')) {
        return rejectRateLimit(ack, 'Bạn thả cảm xúc quá nhanh. Chờ một chút nhé.');
      }
      const validated = validateReaction(payload?.emoji);
      if (!validated.ok) return ack?.({ ok: false, error: validated.error });

      const event: ReactionEvent = {
        id: crypto.randomUUID(),
        emoji: validated.value,
        userId: meta.userId,
        userName: meta.name,
        userColor: meta.color,
        timestamp: Date.now(),
      };
      io.to(meta.roomCode).emit('reaction:burst', event);
      ack?.({ ok: true, data: event });
    });

    // @trace: REQ-007, REQ-011, REQ-013
    socket.on(
      'order:place',
      (payload: { itemId: string; quantity: number }, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        if (!floodGuard.allow(socket.id, 'order')) {
          return rejectRateLimit(ack, 'Bạn gọi đồ quá nhanh. Bartender đang bưng ra rồi nhé!');
        }
        const res = roomManager.placeOrder(
          meta.roomCode,
          meta.userId,
          payload?.itemId,
          payload?.quantity
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });

        metrics?.recordOrderPlaced();
        io.to(meta.roomCode).emit('room:updated', res.value.snapshot);
        io.to(meta.roomCode).emit('order:served', res.value.order);
        io.to(meta.roomCode).emit('chat:message', {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'order',
          text: res.value.announcement,
          timestamp: Date.now(),
        } satisfies ChatMessage);

        ack?.({ ok: true, data: res.value.order });
      }
    );

    // @trace: REQ-009
    socket.on(
      'host:kick',
      (payload: { targetUserId: string; ban?: boolean }, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        const res = roomManager.kickParticipant(
          meta.roomCode,
          meta.userId,
          payload?.targetUserId,
          Boolean(payload?.ban)
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });

        io.to(meta.roomCode).emit('room:updated', res.value.snapshot);
        io.to(meta.roomCode).emit('chat:message', {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'system',
          text: `🛡️ Chủ phòng đã mời ${res.value.target.name} rời phòng${res.value.banned ? ' (chặn quay lại)' : ''}.`,
          timestamp: Date.now(),
        } satisfies ChatMessage);

        const targetSocketId = userSocketMap.get(
          memberKey(meta.roomCode, payload.targetUserId)
        );
        if (targetSocketId) {
          io.to(targetSocketId).emit('room:kicked', {
            roomCode: meta.roomCode,
            banned: res.value.banned,
            reason: 'Chủ phòng đã mời bạn rời khỏi phòng VIP.',
          });
          const targetSocket = io.sockets.sockets.get(targetSocketId);
          if (targetSocket) {
            targetSocket.leave(meta.roomCode);
            const targetMeta = socketMeta.get(targetSocketId);
            if (targetMeta) {
              aiService.clearContext(targetMeta.sessionId, meta.roomCode);
            }
            socketMeta.delete(targetSocketId);
          }
          userSocketMap.delete(memberKey(meta.roomCode, payload.targetUserId));
        }

        ack?.({ ok: true });
      }
    );

    // @trace: REQ-009
    socket.on(
      'host:mute',
      (payload: { targetUserId: string; muted?: boolean }, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        const muted = payload?.muted ?? true;
        const res = roomManager.forceMuteParticipant(
          meta.roomCode,
          meta.userId,
          payload?.targetUserId,
          muted
        );
        if (!res.ok) return ack?.({ ok: false, error: res.error });

        io.to(meta.roomCode).emit('room:updated', res.value);
        const targetSocketId = userSocketMap.get(
          memberKey(meta.roomCode, payload.targetUserId)
        );
        if (targetSocketId) {
          io.to(targetSocketId).emit('vocal:force-muted', { muted });
        }
        ack?.({ ok: true });
      }
    );

    // @trace: REQ-009
    socket.on(
      'host:lock',
      (payload: { locked: boolean }, ack?: (res: SocketAck) => void) => {
        const meta = socketMeta.get(socket.id);
        if (!meta) {
          return ack?.({
            ok: false,
            error: { code: 'UNAUTHORIZED', message: 'Bạn chưa tham gia phòng nào.' },
          });
        }
        const res = roomManager.setRoomLock(meta.roomCode, meta.userId, Boolean(payload?.locked));
        if (!res.ok) return ack?.({ ok: false, error: res.error });
        io.to(meta.roomCode).emit('room:updated', res.value);
        io.to(meta.roomCode).emit('chat:message', {
          id: crypto.randomUUID(),
          roomCode: meta.roomCode,
          type: 'system',
          text: res.value.isLocked
            ? '🔒 Chủ phòng đã khóa phòng tạm thời.'
            : '🔓 Chủ phòng đã mở khóa phòng.',
          timestamp: Date.now(),
        } satisfies ChatMessage);
        ack?.({ ok: true, data: { isLocked: res.value.isLocked } });
      }
    );

    // @trace: REQ-005
    socket.on('webrtc:offer', (payload: { targetUserId: string; sdp: unknown }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const targetSocketId = userSocketMap.get(memberKey(meta.roomCode, payload?.targetUserId));
      if (targetSocketId) {
        io.to(targetSocketId).emit('webrtc:offer', {
          fromUserId: meta.userId,
          sdp: payload.sdp,
        });
      }
    });

    // @trace: REQ-005
    socket.on('webrtc:answer', (payload: { targetUserId: string; sdp: unknown }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const targetSocketId = userSocketMap.get(memberKey(meta.roomCode, payload?.targetUserId));
      if (targetSocketId) {
        io.to(targetSocketId).emit('webrtc:answer', {
          fromUserId: meta.userId,
          sdp: payload.sdp,
        });
      }
    });

    // @trace: REQ-005
    socket.on('webrtc:ice', (payload: { targetUserId: string; candidate: unknown }) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      const targetSocketId = userSocketMap.get(memberKey(meta.roomCode, payload?.targetUserId));
      if (targetSocketId) {
        io.to(targetSocketId).emit('webrtc:ice', {
          fromUserId: meta.userId,
          candidate: payload.candidate,
        });
      }
    });

    socket.on('disconnect', () => {
      floodGuard.clearSocket(socket.id);
      detachFromCurrentRoom(socket, 'disconnect');
    });
  });
}
