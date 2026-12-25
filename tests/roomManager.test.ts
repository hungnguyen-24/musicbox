import { describe, expect, it } from 'vitest';
import { KARAOKE_CATALOG } from '../src/shared/catalog';
import { MAX_TABLE_ORDERS, RoomManager } from '../src/server/roomManager';

const makeUser = (id: string, name = `User ${id}`) => ({
  id,
  name,
  gender: 'male' as const,
  color: '#22d3ee',
});

describe('RoomManager — REQ-002 (Room Lifecycle & Capacity)', () => {
  it('creates room with unique 6-char code and joins valid room', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1', 'Host') });
    expect(room.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(room.hostId).toBe('h1');

    const joinRes = mgr.joinRoom(room.code, makeUser('u2', 'Guest'));
    expect(joinRes.ok).toBe(true);
    if (joinRes.ok) {
      expect(joinRes.value.participants).toHaveLength(2);
    }
  });

  it('returns ROOM_NOT_FOUND for nonexistent room and ROOM_FULL past capacity', () => {
    const mgr = new RoomManager({ maxParticipants: 2 });
    expect(mgr.joinRoom('ZZZZZZ', makeUser('u1'))).toMatchObject({
      ok: false,
      error: { code: 'ROOM_NOT_FOUND' },
    });

    const room = mgr.createRoom({ host: makeUser('h1') });
    expect(mgr.joinRoom(room.code, makeUser('u2')).ok).toBe(true);
    expect(mgr.joinRoom(room.code, makeUser('u3'))).toMatchObject({
      ok: false,
      error: { code: 'ROOM_FULL' },
    });
  });

  it('auto-transfers host on leave and deletes room when empty', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });
    mgr.joinRoom(room.code, makeUser('u2'));

    const leaveHost = mgr.leaveRoom(room.code, 'h1');
    expect(leaveHost.roomDeleted).toBe(false);
    expect(leaveHost.newHostId).toBe('u2');
    expect(leaveHost.snapshot?.participants[0].isHost).toBe(true);

    const leaveLast = mgr.leaveRoom(room.code, 'u2');
    expect(leaveLast.roomDeleted).toBe(true);
    expect(mgr.getRoom(room.code)).toBeNull();
  });
});

describe('RoomManager — REQ-004 (YouTube Queue & Permissions)', () => {
  it('auto-starts first track, queues subsequent, rejects duplicates, prioritizes and progresses', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });
    mgr.joinRoom(room.code, makeUser('u2'));

    const first = mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[0].youtubeId });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.autoStarted).toBe(true);

    // Duplicate currently playing rejected
    expect(
      mgr.addTrack(room.code, 'u2', { youtubeInput: KARAOKE_CATALOG[0].youtubeId })
    ).toMatchObject({ ok: false, error: { code: 'DUPLICATE_TRACK' } });

    const second = mgr.addTrack(room.code, 'u2', { youtubeInput: KARAOKE_CATALOG[1].youtubeId });
    const third = mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[2].youtubeId });
    expect(second.ok && third.ok).toBe(true);
    if (!second.ok || !third.ok) return;

    // Non-host cannot remove another user's track
    expect(mgr.removeTrack(room.code, 'u2', third.value.track.id)).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });

    // Host prioritizes third track to front
    const prio = mgr.prioritizeTrack(room.code, 'h1', third.value.track.id);
    expect(prio.ok).toBe(true);
    if (prio.ok) {
      expect(prio.value.queue[0].id).toBe(third.value.track.id);
    }

    // Next track plays prioritized track
    const next = mgr.nextTrack(room.code, 'h1');
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(next.value.currentTrack?.id).toBe(third.value.track.id);
    }
  });

  it('rejects adding when queue hits max size (QUEUE_FULL)', () => {
    const mgr = new RoomManager({ maxQueueSize: 2 });
    const room = mgr.createRoom({ host: makeUser('h1') });

    expect(mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[0].youtubeId }).ok).toBe(true);
    expect(mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[1].youtubeId }).ok).toBe(true);
    expect(mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[2].youtubeId }).ok).toBe(true);

    expect(
      mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[3].youtubeId })
    ).toMatchObject({ ok: false, error: { code: 'QUEUE_FULL' } });
  });

  // @trace: REQ-004
  it('syncs explicit playback state and timestamp cleanly via setPlaybackState', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });

    // No active track -> TRACK_NOT_FOUND
    expect(mgr.setPlaybackState(room.code, 'h1', { isPlaying: false, positionSec: 10 })).toMatchObject({
      ok: false,
      error: { code: 'TRACK_NOT_FOUND' },
    });

    mgr.addTrack(room.code, 'h1', { youtubeInput: KARAOKE_CATALOG[0].youtubeId });

    // Pause at 42.5s
    const paused = mgr.setPlaybackState(room.code, 'h1', { isPlaying: false, positionSec: 42.5 });
    expect(paused.ok).toBe(true);
    if (paused.ok) {
      expect(paused.value.playback.isPlaying).toBe(false);
      expect(paused.value.playback.positionSec).toBe(42.5);
    }

    // Resume preserves 42.5s when position omitted
    const resumed = mgr.setPlaybackState(room.code, 'h1', { isPlaying: true });
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.value.playback.isPlaying).toBe(true);
      expect(resumed.value.playback.positionSec).toBe(42.5);
    }

    // Outsider rejected
    expect(mgr.setPlaybackState(room.code, 'stranger', { isPlaying: false })).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED' },
    });
  });
});

describe('RoomManager — REQ-005 & REQ-007 (Vocal State & Virtual Bar)', () => {
  it('clamps vocal mic level and respects force-mute', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });
    mgr.joinRoom(room.code, makeUser('u2'));

    const updated = mgr.updateVocalState(room.code, 'u2', {
      isSinging: true,
      isMuted: false,
      micLevel: 1.8,
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      const p = updated.value.participants.find((x) => x.id === 'u2');
      expect(p?.micLevel).toBe(1);
      expect(p?.isSinging).toBe(true);
    }

    mgr.forceMuteParticipant(room.code, 'h1', 'u2', true);
    const blocked = mgr.updateVocalState(room.code, 'u2', {
      isSinging: true,
      isMuted: false,
      micLevel: 0.9,
    });
    if (blocked.ok) {
      const p = blocked.value.participants.find((x) => x.id === 'u2');
      expect(p?.isMuted).toBe(true);
      expect(p?.isSinging).toBe(false);
    }
  });

  it('stores virtual bar orders and caps history length', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });

    for (let i = 0; i < MAX_TABLE_ORDERS + 5; i++) {
      const res = mgr.placeOrder(room.code, 'h1', 'bia-thap', 1);
      expect(res.ok).toBe(true);
    }

    const snap = mgr.getRoom(room.code);
    expect(snap?.tableOrders).toHaveLength(MAX_TABLE_ORDERS);
  });
});

describe('RoomManager — REQ-009 (Host Controls & Moderation)', () => {
  it('enforces host-only lock, mute, kick and ban', () => {
    const mgr = new RoomManager();
    const room = mgr.createRoom({ host: makeUser('h1') });
    mgr.joinRoom(room.code, makeUser('u2'));

    expect(mgr.setRoomLock(room.code, 'u2', true)).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(mgr.kickParticipant(room.code, 'u2', 'h1')).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(mgr.kickParticipant(room.code, 'h1', 'h1')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ACTION' },
    });

    // Host locks room -> u3 cannot join
    expect(mgr.setRoomLock(room.code, 'h1', true).ok).toBe(true);
    expect(mgr.joinRoom(room.code, makeUser('u3'))).toMatchObject({
      ok: false,
      error: { code: 'ROOM_LOCKED' },
    });

    // Host unlocks and kicks+bans u2
    mgr.setRoomLock(room.code, 'h1', false);
    const kickRes = mgr.kickParticipant(room.code, 'h1', 'u2', true);
    expect(kickRes.ok).toBe(true);
    expect(mgr.joinRoom(room.code, makeUser('u2'))).toMatchObject({
      ok: false,
      error: { code: 'ROOM_BANNED' },
    });
  });
});
