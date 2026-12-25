import crypto from 'node:crypto';
import {
  KARAOKE_CATALOG,
  normalizeVietnamese,
} from '../shared/catalog';
import type {
  Gender,
  KaraokeTrack,
  Participant,
  PlaybackState,
  RoomSnapshot,
  RoomSummary,
  TableOrder,
  ValidationResult,
} from '../shared/types';
import {
  parseYouTubeId,
  validateOrderInput,
  validateRoomCode,
} from '../shared/validators';

export const MAX_PARTICIPANTS = 12;
export const MAX_QUEUE_SIZE = 50;
export const MAX_TABLE_ORDERS = 12;

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface InternalRoom {
  code: string;
  name: string;
  hostId: string;
  isLocked: boolean;
  maxParticipants: number;
  participants: Map<string, Participant>;
  bannedIds: Set<string>;
  currentTrack: KaraokeTrack | null;
  queue: KaraokeTrack[];
  playback: PlaybackState;
  tableOrders: TableOrder[];
  createdAt: number;
}

export interface AddTrackInput {
  youtubeInput: string;
  title?: string;
  artist?: string;
  genre?: string;
  durationSec?: number;
  allowDuplicate?: boolean;
}

export interface LeaveRoomResult {
  roomDeleted: boolean;
  snapshot: RoomSnapshot | null;
  newHostId: string | null;
  leftParticipant: Participant | null;
}

export interface KickResult {
  target: Participant;
  snapshot: RoomSnapshot;
  banned: boolean;
}

// @trace: REQ-004, REQ-011
export interface YouTubeOEmbedMetadata {
  title: string;
  authorName: string;
}

// @trace: REQ-004, REQ-011
export type YouTubeOEmbedResolver = (youtubeId: string) => Promise<YouTubeOEmbedMetadata | null>;

/**
 * Tra cứu tiêu đề & tên kênh thật của video YouTube qua oEmbed (timeout 2.5s, fallback an toàn).
 */
// @trace: REQ-004, REQ-011
export async function fetchYouTubeOEmbed(
  youtubeId: string,
  options?: { timeoutMs?: number; enabled?: boolean }
): Promise<YouTubeOEmbedMetadata | null> {
  const enabled = options?.enabled ?? process.env.NODE_ENV !== 'test';
  if (!enabled) return null;

  const trimmedId = youtubeId.trim();
  if (!trimmedId) return null;

  const timeoutMs = options?.timeoutMs ?? 2500;
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${trimmedId}`
  )}&format=json`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as { title?: unknown; author_name?: unknown };
    const title = typeof data.title === 'string' ? data.title.trim().slice(0, 100) : '';
    const authorName =
      typeof data.author_name === 'string' ? data.author_name.trim().slice(0, 64) : '';
    if (!title) return null;

    return { title, authorName: authorName || 'YouTube' };
  } catch {
    return null;
  }
}

/**
 * Sinh mã phòng 6 ký tự dễ đọc (loại bỏ ký tự dễ nhầm I/O/0/1).
 */
// @trace: REQ-002
function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      const idx = crypto.randomInt(0, ROOM_CODE_CHARS.length);
      code += ROOM_CODE_CHARS[idx];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

/**
 * Quản lý trạng thái phòng karaoke, hàng chờ YouTube, gọi đồ ảo và quyền Host.
 */
// @trace: REQ-002, REQ-004, REQ-005, REQ-007, REQ-009
export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly maxParticipants: number;
  private readonly maxQueueSize: number;

  constructor(options?: { maxParticipants?: number; maxQueueSize?: number }) {
    this.maxParticipants = options?.maxParticipants ?? MAX_PARTICIPANTS;
    this.maxQueueSize = options?.maxQueueSize ?? MAX_QUEUE_SIZE;
  }

  private toSnapshot(room: InternalRoom): RoomSnapshot {
    return {
      code: room.code,
      name: room.name,
      hostId: room.hostId,
      isLocked: room.isLocked,
      maxParticipants: room.maxParticipants,
      participants: Array.from(room.participants.values()).map((p) => ({ ...p })),
      currentTrack: room.currentTrack ? { ...room.currentTrack } : null,
      queue: room.queue.map((t) => ({ ...t })),
      playback: { ...room.playback },
      tableOrders: room.tableOrders.map((o) => ({ ...o })),
      createdAt: room.createdAt,
    };
  }

  private resolveRoom(rawCode: string): ValidationResult<InternalRoom> {
    const codeCheck = validateRoomCode(rawCode);
    if (!codeCheck.ok) return codeCheck;

    const room = this.rooms.get(codeCheck.value);
    if (!room) {
      return {
        ok: false,
        error: { code: 'ROOM_NOT_FOUND', message: `Không tìm thấy phòng ${codeCheck.value}.` },
      };
    }
    return { ok: true, value: room };
  }

  // @trace: REQ-002
  createRoom(params: {
    name?: string;
    host: { id: string; name: string; gender: Gender; color: string };
    seedDefaultTrack?: boolean;
  }): RoomSnapshot {
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const cleanName = (params.name ?? '').trim().slice(0, 48) || `Phòng VIP của ${params.host.name}`;

    const hostParticipant: Participant = {
      id: params.host.id,
      name: params.host.name,
      gender: params.host.gender,
      color: params.host.color,
      isHost: true,
      isSinging: false,
      isMuted: true,
      forceMuted: false,
      micLevel: 0,
      joinedAt: Date.now(),
    };

    const room: InternalRoom = {
      code,
      name: cleanName,
      hostId: params.host.id,
      isLocked: false,
      maxParticipants: this.maxParticipants,
      participants: new Map([[hostParticipant.id, hostParticipant]]),
      bannedIds: new Set(),
      currentTrack: null,
      queue: [],
      playback: { isPlaying: false, positionSec: 0, updatedAt: Date.now() },
      tableOrders: [],
      createdAt: Date.now(),
    };

    if (params.seedDefaultTrack) {
      const starter = KARAOKE_CATALOG[0];
      room.currentTrack = {
        id: crypto.randomUUID(),
        youtubeId: starter.youtubeId,
        title: starter.title,
        artist: starter.artist,
        genre: starter.genre,
        durationSec: starter.durationSec,
        requestedById: params.host.id,
        requestedByName: 'KTVgo DJ',
        addedAt: Date.now(),
      };
      room.playback = { isPlaying: true, positionSec: 0, updatedAt: Date.now() };
    }

    this.rooms.set(code, room);
    return this.toSnapshot(room);
  }

  // @trace: REQ-002
  getRoom(rawCode: string): RoomSnapshot | null {
    const res = this.resolveRoom(rawCode);
    return res.ok ? this.toSnapshot(res.value) : null;
  }

  // @trace: REQ-002
  listPublicRooms(): RoomSummary[] {
    return Array.from(this.rooms.values())
      .map((room) => ({
        code: room.code,
        name: room.name,
        hostName: room.participants.get(room.hostId)?.name ?? 'Host',
        participantCount: room.participants.size,
        maxParticipants: room.maxParticipants,
        isLocked: room.isLocked,
        currentTrackTitle: room.currentTrack?.title ?? null,
      }))
      .sort((a, b) => b.participantCount - a.participantCount);
  }

  // @trace: REQ-002, REQ-009
  joinRoom(
    rawCode: string,
    user: { id: string; name: string; gender: Gender; color: string }
  ): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (room.bannedIds.has(user.id)) {
      return {
        ok: false,
        error: { code: 'ROOM_BANNED', message: 'Bạn đã bị chủ phòng mời ra và chặn quay lại phòng này.' },
      };
    }

    const existing = room.participants.get(user.id);
    if (existing) {
      existing.name = user.name;
      existing.gender = user.gender;
      existing.color = user.color;
      return { ok: true, value: this.toSnapshot(room) };
    }

    if (room.isLocked && user.id !== room.hostId) {
      return {
        ok: false,
        error: { code: 'ROOM_LOCKED', message: 'Phòng hiện đang được chủ phòng khóa tạm thời.' },
      };
    }

    if (room.participants.size >= room.maxParticipants) {
      return {
        ok: false,
        error: { code: 'ROOM_FULL', message: `Phòng đã đầy (${room.maxParticipants}/${room.maxParticipants} người).` },
      };
    }

    const participant: Participant = {
      id: user.id,
      name: user.name,
      gender: user.gender,
      color: user.color,
      isHost: room.participants.size === 0 || room.hostId === user.id,
      isSinging: false,
      isMuted: true,
      forceMuted: false,
      micLevel: 0,
      joinedAt: Date.now(),
    };

    room.participants.set(participant.id, participant);
    if (room.participants.size === 1) {
      room.hostId = participant.id;
      participant.isHost = true;
    }

    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-002, REQ-009
  leaveRoom(rawCode: string, userId: string): LeaveRoomResult {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) {
      return { roomDeleted: true, snapshot: null, newHostId: null, leftParticipant: null };
    }
    const room = res.value;
    const leftParticipant = room.participants.get(userId) ?? null;
    if (!leftParticipant) {
      return {
        roomDeleted: false,
        snapshot: this.toSnapshot(room),
        newHostId: null,
        leftParticipant: null,
      };
    }

    room.participants.delete(userId);

    if (room.participants.size === 0) {
      this.rooms.delete(room.code);
      return {
        roomDeleted: true,
        snapshot: null,
        newHostId: null,
        leftParticipant,
      };
    }

    let newHostId: string | null = null;
    if (room.hostId === userId) {
      const nextHost = Array.from(room.participants.values()).sort(
        (a, b) => a.joinedAt - b.joinedAt
      )[0];
      if (nextHost) {
        nextHost.isHost = true;
        room.hostId = nextHost.id;
        newHostId = nextHost.id;
      }
    }

    return {
      roomDeleted: false,
      snapshot: this.toSnapshot(room),
      newHostId,
      leftParticipant,
    };
  }

  // @trace: REQ-004
  addTrack(
    rawCode: string,
    userId: string,
    input: AddTrackInput
  ): ValidationResult<{ track: KaraokeTrack; autoStarted: boolean; snapshot: RoomSnapshot }> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const participant = room.participants.get(userId);
    if (!participant) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Bạn cần ở trong phòng để thêm bài hát.' },
      };
    }

    const ytRes = parseYouTubeId(input.youtubeInput);
    if (!ytRes.ok) return ytRes;
    const youtubeId = ytRes.value;

    if (room.queue.length >= this.maxQueueSize) {
      return {
        ok: false,
        error: {
          code: 'QUEUE_FULL',
          message: `Hàng chờ đã đạt tối đa ${this.maxQueueSize} bài hát.`,
        },
      };
    }

    if (!input.allowDuplicate) {
      const isSameCurrent = room.currentTrack?.youtubeId === youtubeId;
      const lastQueued = room.queue[room.queue.length - 1];
      const isSameLast = lastQueued?.youtubeId === youtubeId;
      if (isSameCurrent || isSameLast) {
        return {
          ok: false,
          error: {
            code: 'DUPLICATE_TRACK',
            message: 'Bài hát này đang phát hoặc vừa được thêm ngay trước đó.',
          },
        };
      }
    }

    const catalogMatch = KARAOKE_CATALOG.find((item) => item.youtubeId === youtubeId);
    const title = (input.title?.trim() || catalogMatch?.title || `YouTube Karaoke (${youtubeId})`).slice(0, 100);
    const artist = (input.artist?.trim() || catalogMatch?.artist || 'YouTube').slice(0, 64);

    const track: KaraokeTrack = {
      id: crypto.randomUUID(),
      youtubeId,
      title,
      artist,
      genre: input.genre ?? catalogMatch?.genre ?? 'YouTube',
      durationSec: input.durationSec ?? catalogMatch?.durationSec ?? 240,
      requestedById: participant.id,
      requestedByName: participant.name,
      addedAt: Date.now(),
    };

    let autoStarted = false;
    if (!room.currentTrack) {
      room.currentTrack = track;
      room.playback = { isPlaying: true, positionSec: 0, updatedAt: Date.now() };
      autoStarted = true;
    } else {
      room.queue.push(track);
    }

    return {
      ok: true,
      value: { track, autoStarted, snapshot: this.toSnapshot(room) },
    };
  }

  // @trace: REQ-004, REQ-009
  removeTrack(rawCode: string, actorId: string, trackId: string): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) {
      return {
        ok: false,
        error: { code: 'TRACK_NOT_FOUND', message: 'Không tìm thấy bài hát trong hàng chờ.' },
      };
    }

    const track = room.queue[idx];
    if (room.hostId !== actorId && track.requestedById !== actorId) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Chỉ chủ phòng hoặc người chọn bài mới được xóa.' },
      };
    }

    room.queue.splice(idx, 1);
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-004
  prioritizeTrack(rawCode: string, actorId: string, trackId: string): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) {
      return {
        ok: false,
        error: { code: 'TRACK_NOT_FOUND', message: 'Không tìm thấy bài hát trong hàng chờ.' },
      };
    }

    const track = room.queue[idx];
    if (room.hostId !== actorId && track.requestedById !== actorId) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Chỉ chủ phòng hoặc người chọn bài mới được ưu tiên.' },
      };
    }

    room.queue.splice(idx, 1);
    room.queue.unshift(track);
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-004, REQ-009
  nextTrack(rawCode: string, actorId: string): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const isHost = room.hostId === actorId;
    const isCurrentRequester = room.currentTrack?.requestedById === actorId;
    if (!isHost && !isCurrentRequester && !room.participants.has(actorId)) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Bạn không có quyền chuyển bài trong phòng này.' },
      };
    }

    const next = room.queue.shift() ?? null;
    room.currentTrack = next;
    room.playback = {
      isPlaying: Boolean(next),
      positionSec: 0,
      updatedAt: Date.now(),
    };
    return { ok: true, value: this.toSnapshot(room) };
  }

  private getEffectivePositionSec(playback: PlaybackState, now = Date.now()): number {
    if (!playback.isPlaying) {
      return Math.max(0, playback.positionSec);
    }
    const elapsedSec = Math.max(0, (now - playback.updatedAt) / 1000);
    return Math.max(0, playback.positionSec + elapsedSec);
  }

  // @trace: REQ-004
  togglePlayback(rawCode: string, actorId: string): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (!room.participants.has(actorId)) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Bạn cần ở trong phòng để điều khiển phát nhạc.' },
      };
    }
    if (!room.currentTrack) {
      return {
        ok: false,
        error: { code: 'TRACK_NOT_FOUND', message: 'Hiện chưa có bài hát nào đang phát.' },
      };
    }

    const now = Date.now();
    const effectivePos = Number(this.getEffectivePositionSec(room.playback, now).toFixed(2));
    room.playback = {
      isPlaying: !room.playback.isPlaying,
      positionSec: effectivePos,
      updatedAt: now,
    };
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-004
  setPlaybackState(
    rawCode: string,
    actorId: string,
    state: { isPlaying: boolean; positionSec?: number }
  ): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (!room.participants.has(actorId)) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Bạn cần ở trong phòng để đồng bộ phát nhạc.' },
      };
    }
    if (!room.currentTrack) {
      return {
        ok: false,
        error: { code: 'TRACK_NOT_FOUND', message: 'Hiện chưa có bài hát nào đang phát.' },
      };
    }

    const now = Date.now();
    const hasValidPos =
      typeof state.positionSec === 'number' &&
      Number.isFinite(state.positionSec) &&
      state.positionSec >= 0;
    const nextPos = hasValidPos
      ? Number(Math.min(state.positionSec!, 86400).toFixed(2))
      : Number(this.getEffectivePositionSec(room.playback, now).toFixed(2));

    room.playback = {
      isPlaying: Boolean(state.isPlaying),
      positionSec: nextPos,
      updatedAt: now,
    };
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-005
  updateVocalState(
    rawCode: string,
    userId: string,
    state: { isSinging: boolean; isMuted: boolean; micLevel: number }
  ): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const participant = room.participants.get(userId);
    if (!participant) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Không tìm thấy thành viên trong phòng.' },
      };
    }

    const safeLevel = Number.isFinite(state.micLevel)
      ? Math.max(0, Math.min(1, state.micLevel))
      : 0;
    participant.isMuted = participant.forceMuted ? true : Boolean(state.isMuted);
    participant.isSinging = participant.isMuted ? false : Boolean(state.isSinging);
    participant.micLevel = participant.isMuted ? 0 : safeLevel;
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-007
  placeOrder(
    rawCode: string,
    userId: string,
    itemId: unknown,
    quantity: unknown
  ): ValidationResult<{ order: TableOrder; announcement: string; snapshot: RoomSnapshot }> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    const participant = room.participants.get(userId);
    if (!participant) {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Bạn cần ở trong phòng để gọi đồ.' },
      };
    }

    const validated = validateOrderInput(itemId, quantity);
    if (!validated.ok) return validated;

    const { item, quantity: validQty } = validated.value;
    const order: TableOrder = {
      id: crypto.randomUUID(),
      itemId: item.id,
      itemName: item.name,
      emoji: item.emoji,
      meshKind: item.meshKind,
      color: item.color,
      quantity: validQty,
      orderedById: participant.id,
      orderedByName: participant.name,
      timestamp: Date.now(),
    };

    room.tableOrders.push(order);
    if (room.tableOrders.length > MAX_TABLE_ORDERS) {
      room.tableOrders.splice(0, room.tableOrders.length - MAX_TABLE_ORDERS);
    }

    const announcement = item.toastTemplate
      .replace('{user}', participant.name)
      .replace('{qty}', String(validQty));

    return {
      ok: true,
      value: { order, announcement, snapshot: this.toSnapshot(room) },
    };
  }

  // @trace: REQ-009
  kickParticipant(
    rawCode: string,
    actorId: string,
    targetUserId: string,
    ban = false
  ): ValidationResult<KickResult> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (room.hostId !== actorId) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Chỉ chủ phòng mới có quyền mời thành viên ra ngoài.' },
      };
    }
    if (actorId === targetUserId) {
      return {
        ok: false,
        error: { code: 'INVALID_ACTION', message: 'Chủ phòng không thể tự kick chính mình.' },
      };
    }

    const target = room.participants.get(targetUserId);
    if (!target) {
      return {
        ok: false,
        error: { code: 'INVALID_ACTION', message: 'Thành viên không tồn tại trong phòng.' },
      };
    }

    room.participants.delete(targetUserId);
    if (ban) {
      room.bannedIds.add(targetUserId);
    }

    return {
      ok: true,
      value: { target, snapshot: this.toSnapshot(room), banned: ban },
    };
  }

  // @trace: REQ-009
  setRoomLock(rawCode: string, actorId: string, locked: boolean): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (room.hostId !== actorId) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Chỉ chủ phòng mới có quyền khóa hoặc mở phòng.' },
      };
    }

    room.isLocked = Boolean(locked);
    return { ok: true, value: this.toSnapshot(room) };
  }

  // @trace: REQ-009
  forceMuteParticipant(
    rawCode: string,
    actorId: string,
    targetUserId: string,
    muted = true
  ): ValidationResult<RoomSnapshot> {
    const res = this.resolveRoom(rawCode);
    if (!res.ok) return res;
    const room = res.value;

    if (room.hostId !== actorId) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Chỉ chủ phòng mới có quyền tắt mic thành viên khác.' },
      };
    }

    const target = room.participants.get(targetUserId);
    if (!target) {
      return {
        ok: false,
        error: { code: 'INVALID_ACTION', message: 'Thành viên không tồn tại trong phòng.' },
      };
    }

    target.forceMuted = muted;
    if (muted) {
      target.isMuted = true;
      target.isSinging = false;
      target.micLevel = 0;
    }

    return { ok: true, value: this.toSnapshot(room) };
  }

  /**
   * Tìm kiếm phòng nhanh theo mã hoặc tên (phục vụ mở rộng sảnh phòng).
   */
  // @trace: REQ-002
  searchRooms(query: string): RoomSummary[] {
    const norm = normalizeVietnamese(query);
    return this.listPublicRooms().filter((room) => {
      if (!norm) return true;
      return normalizeVietnamese(`${room.code} ${room.name} ${room.hostName}`).includes(norm);
    });
  }

  /**
   * Trả về thống kê không nhạy cảm về số phòng đang hoạt động và tổng số người tham gia.
   */
  // @trace: REQ-013
  getStats(): { activeRooms: number; totalParticipants: number } {
    let totalParticipants = 0;
    for (const room of this.rooms.values()) {
      totalParticipants += room.participants.size;
    }
    return {
      activeRooms: this.rooms.size,
      totalParticipants,
    };
  }
}
