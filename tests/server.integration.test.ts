import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createApp } from '../src/server/index';
import { KARAOKE_CATALOG } from '../src/shared/catalog';
import type { ChatMessage, GuestUser, RoomSnapshot, SocketAck } from '../src/shared/types';

let serverHandle: ReturnType<typeof createApp>;
let baseUrl = '';
const activeSockets: ClientSocket[] = [];

function connectClient(): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
    activeSockets.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function emitAck<T = unknown>(
  socket: ClientSocket,
  event: string,
  payload?: unknown
): Promise<SocketAck<T>> {
  return new Promise((resolve) => {
    if (payload !== undefined) {
      socket.emit(event, payload, (res: SocketAck<T>) => resolve(res));
    } else {
      socket.emit(event, (res: SocketAck<T>) => resolve(res));
    }
  });
}

beforeAll(async () => {
  serverHandle = createApp({ aiDailyLimit: 2, geminiApiKey: '' });
  await new Promise<void>((resolve) => {
    serverHandle.httpServer.listen(0, () => resolve());
  });
  const addr = serverHandle.httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  activeSockets.forEach((s) => s.disconnect());
  await new Promise<void>((resolve) => {
    serverHandle.io.close(() => {
      serverHandle.httpServer.close(() => resolve());
    });
  });
});

describe('HTTP API & Realtime Socket.IO Integration — REQ-001..REQ-010', () => {
  let hostUser: GuestUser;
  let guestUser: GuestUser;
  let hostToken = '';
  let roomCode = '';

  it('REQ-001: rejects unauthenticated /api/auth/me then authenticates guest with 30-day cookie', async () => {
    const unauth = await request(serverHandle.app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const login = await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Tuấn Hưng', gender: 'male', color: '#22d3ee' });
    expect(login.status).toBe(200);
    expect(login.headers['set-cookie']?.[0]).toContain('ktvgo_session=');
    hostUser = login.body.user;
    hostToken = login.body.token;

    const me = await request(serverHandle.app)
      .get('/api/auth/me')
      .set('x-session-token', hostToken);
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Tuấn Hưng');

    const guestLogin = await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Bé Mây', gender: 'female', color: '#ec4899' });
    expect(guestLogin.status).toBe(200);
    guestUser = guestLogin.body.user;
  });

  it('REQ-002: creates room, lists rooms, returns 404 for unknown room', async () => {
    const createRes = await request(serverHandle.app)
      .post('/api/rooms')
      .set('x-session-token', hostToken)
      .send({ name: 'VIP Neon Room', seedDefaultTrack: false });
    expect(createRes.status).toBe(201);
    roomCode = createRes.body.room.code;
    expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

    const listRes = await request(serverHandle.app).get('/api/rooms');
    expect(listRes.status).toBe(200);
    expect(listRes.body.rooms.some((r: { code: string }) => r.code === roomCode)).toBe(true);

    const notFound = await request(serverHandle.app).get('/api/rooms/ZZZZZZ');
    expect(notFound.status).toBe(404);
  });

  it('REQ-004 & REQ-007: searches Vietnamese catalog without diacritics and returns bar menu', async () => {
    const catalog = await request(serverHandle.app).get('/api/catalog?q=son%20tung');
    expect(catalog.status).toBe(200);
    expect(catalog.body.tracks.length).toBeGreaterThan(0);

    const menu = await request(serverHandle.app).get('/api/menu');
    expect(menu.status).toBe(200);
    expect(menu.body.items.length).toBeGreaterThanOrEqual(6);
  });

  it('REQ-008: handles AI companion chat and returns 429 when daily quota exceeded', async () => {
    const first = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', hostToken)
      .send({ roomCode, message: 'Chào Vy ơi' });
    expect(first.status).toBe(200);
    expect(first.body.remainingQuota).toBe(1);

    const second = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', hostToken)
      .send({ roomCode, message: 'Nhạc remix đi' });
    expect(second.status).toBe(200);
    expect(second.body.remainingQuota).toBe(0);

    const third = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', hostToken)
      .send({ roomCode, message: 'Quá hạn mức' });
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('REQ-002..REQ-009: syncs two Socket.IO clients across queue, chat XSS, order, reaction, and host kick', async () => {
    const hostSocket = await connectClient();
    const guestSocket = await connectClient();

    const hostJoin = await emitAck<RoomSnapshot>(hostSocket, 'room:join', {
      roomCode,
      user: hostUser,
    });
    expect(hostJoin.ok).toBe(true);

    const guestJoin = await emitAck<RoomSnapshot>(guestSocket, 'room:join', {
      roomCode,
      user: guestUser,
    });
    expect(guestJoin.ok).toBe(true);

    // Queue sync
    const guestSawQueue = new Promise<RoomSnapshot>((resolve) => {
      guestSocket.on('room:updated', (snap: RoomSnapshot) => {
        if (snap.currentTrack?.youtubeId === KARAOKE_CATALOG[0].youtubeId) resolve(snap);
      });
    });
    const addRes = await emitAck(hostSocket, 'queue:add', {
      youtubeInput: `https://youtu.be/${KARAOKE_CATALOG[0].youtubeId}`,
    });
    expect(addRes.ok).toBe(true);
    const updatedSnap = await guestSawQueue;
    expect(updatedSnap.currentTrack?.youtubeId).toBe(KARAOKE_CATALOG[0].youtubeId);

    // @trace: REQ-004 — 2-way real-time playback & timestamp sync (player:sync)
    const guestSawPause = new Promise<RoomSnapshot>((resolve) => {
      const handler = (snap: RoomSnapshot) => {
        if (!snap.playback.isPlaying && snap.playback.positionSec === 65.4) {
          guestSocket.off('room:updated', handler);
          resolve(snap);
        }
      };
      guestSocket.on('room:updated', handler);
    });
    const pauseAck = await emitAck(hostSocket, 'player:sync', {
      isPlaying: false,
      positionSec: 65.4,
    });
    expect(pauseAck.ok).toBe(true);
    const pausedSnap = await guestSawPause;
    expect(pausedSnap.playback.isPlaying).toBe(false);
    expect(pausedSnap.playback.positionSec).toBe(65.4);

    const hostSawResume = new Promise<RoomSnapshot>((resolve) => {
      const handler = (snap: RoomSnapshot) => {
        if (snap.playback.isPlaying && snap.playback.positionSec === 90) {
          hostSocket.off('room:updated', handler);
          resolve(snap);
        }
      };
      hostSocket.on('room:updated', handler);
    });
    const resumeAck = await emitAck(guestSocket, 'player:sync', {
      isPlaying: true,
      positionSec: 90,
    });
    expect(resumeAck.ok).toBe(true);
    const resumedSnap = await hostSawResume;
    expect(resumedSnap.playback.isPlaying).toBe(true);
    expect(resumedSnap.playback.positionSec).toBe(90);

    // Chat XSS sanitization sync
    const guestSawChat = new Promise<ChatMessage>((resolve) => {
      guestSocket.on('chat:message', (msg: ChatMessage) => {
        if (msg.type === 'user') resolve(msg);
      });
    });
    const chatRes = await emitAck(hostSocket, 'chat:send', {
      text: '<script>alert(1)</script> Hát hay quá!',
    });
    expect(chatRes.ok).toBe(true);
    const receivedChat = await guestSawChat;
    expect(receivedChat.text).not.toContain('<script>');
    expect(receivedChat.text).toContain('&lt;script&gt;');

    // Reaction burst sync
    const sawReaction = new Promise<string>((resolve) => {
      hostSocket.once('reaction:burst', (ev: { emoji: string }) => resolve(ev.emoji));
    });
    const reactRes = await emitAck(guestSocket, 'reaction:send', { emoji: '🔥' });
    expect(reactRes.ok).toBe(true);
    expect(await sawReaction).toBe('🔥');

    // Virtual bar order sync
    const sawOrder = new Promise<string>((resolve) => {
      guestSocket.once('order:served', (order: { itemId: string }) => resolve(order.itemId));
    });
    const orderRes = await emitAck(hostSocket, 'order:place', { itemId: 'phao-giay', quantity: 2 });
    expect(orderRes.ok).toBe(true);
    expect(await sawOrder).toBe('phao-giay');

    // Non-host cannot kick host
    const forbiddenKick = await emitAck(guestSocket, 'host:kick', { targetUserId: hostUser.id });
    expect(forbiddenKick.ok).toBe(false);
    expect(forbiddenKick.error?.code).toBe('FORBIDDEN');

    // @trace: REQ-005, REQ-012 — WebRTC signaling relay (offer / answer / ice)
    const guestGotOffer = new Promise<{ fromUserId: string; sdp: { type: string; sdp: string } }>(
      (resolve) => {
        guestSocket.once('webrtc:offer', resolve);
      }
    );
    hostSocket.emit('webrtc:offer', {
      targetUserId: guestUser.id,
      sdp: { type: 'offer', sdp: 'v=0 mock-offer' },
    });
    const offerPayload = await guestGotOffer;
    expect(offerPayload.fromUserId).toBe(hostUser.id);
    expect(offerPayload.sdp.type).toBe('offer');

    const hostGotAnswer = new Promise<{ fromUserId: string; sdp: { type: string; sdp: string } }>(
      (resolve) => {
        hostSocket.once('webrtc:answer', resolve);
      }
    );
    guestSocket.emit('webrtc:answer', {
      targetUserId: hostUser.id,
      sdp: { type: 'answer', sdp: 'v=0 mock-answer' },
    });
    const answerPayload = await hostGotAnswer;
    expect(answerPayload.fromUserId).toBe(guestUser.id);
    expect(answerPayload.sdp.type).toBe('answer');

    const guestGotIce = new Promise<{ fromUserId: string; candidate: { candidate: string } }>(
      (resolve) => {
        guestSocket.once('webrtc:ice', resolve);
      }
    );
    hostSocket.emit('webrtc:ice', {
      targetUserId: guestUser.id,
      candidate: { candidate: 'candidate:mock 1 udp 12345 127.0.0.1 50000 typ host' },
    });
    const icePayload = await guestGotIce;
    expect(icePayload.fromUserId).toBe(hostUser.id);
    expect(icePayload.candidate.candidate).toContain('candidate:mock');

    // @trace: REQ-014 — Vocal score broadcast & invalid score rejection
    const invalidScoreRes = await emitAck(hostSocket, 'vocal:score-submit', {
      score: 150,
      voicedSeconds: 12,
      trackId: 'track-invalid',
      trackTitle: 'Bài Test',
    });
    expect(invalidScoreRes.ok).toBe(false);

    const guestSawScore = new Promise<{
      userName: string;
      score: number;
      grade: string;
      title: string;
      trackTitle: string;
    }>((resolve) => {
      guestSocket.once('vocal:score-result', resolve);
    });
    const guestSawScoreChat = new Promise<ChatMessage>((resolve) => {
      const handler = (msg: ChatMessage) => {
        if (msg.type === 'system' && msg.text.includes('94/100')) {
          guestSocket.off('chat:message', handler);
          resolve(msg);
        }
      };
      guestSocket.on('chat:message', handler);
    });
    const scoreAck = await emitAck(hostSocket, 'vocal:score-submit', {
      score: 94,
      voicedSeconds: 22.5,
      trackId: 'track-score-1',
      trackTitle: 'Bên Trên Tầng Lầu',
      grade: 'D', // server must recompute canonical S+ grade from score
      breakdown: { pitchAccuracy: 95, stability: 93, toneClarity: 94, expression: 90 },
    });
    expect(scoreAck.ok).toBe(true);
    const scoreReport = await guestSawScore;
    expect(scoreReport.userName).toBe(hostUser.name);
    expect(scoreReport.score).toBe(94);
    expect(scoreReport.grade).toBe('S+');
    const scoreChat = await guestSawScoreChat;
    expect(scoreChat.text).toContain('S+');

    // Host kicks guest
    const kickedPromise = new Promise<boolean>((resolve) => {
      guestSocket.once('room:kicked', () => resolve(true));
    });
    const kickRes = await emitAck(hostSocket, 'host:kick', { targetUserId: guestUser.id });
    expect(kickRes.ok).toBe(true);
    expect(await kickedPromise).toBe(true);
  });
});
