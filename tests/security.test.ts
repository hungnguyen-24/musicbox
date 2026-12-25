import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createApp } from '../src/server/index';
import {
  isOriginAllowed,
  parseAllowedOrigins,
  SlidingWindowRateLimiter,
  structuredErrorHandler,
} from '../src/server/security';
import { fetchYouTubeOEmbed } from '../src/server/roomManager';
import { KARAOKE_CATALOG } from '../src/shared/catalog';
import type { KaraokeTrack, SocketAck } from '../src/shared/types';

function connectClient(baseUrl: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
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

describe('Security Headers, CORS & Rate Limiter Unit — REQ-011', () => {
  it('REQ-011: parses ALLOWED_ORIGINS and allows localhost/same-origin by default', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins(' https://ktvgo.vn/ , https://APP.ktvgo.vn ')).toEqual([
      'https://ktvgo.vn',
      'https://app.ktvgo.vn',
    ]);

    // Default (empty allowlist)
    expect(isOriginAllowed(undefined, [])).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', [])).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:3001', [])).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', [])).toBe(false);

    // Explicit allowlist
    const allowlist = ['https://ktvgo.vn'];
    expect(isOriginAllowed(undefined, allowlist)).toBe(true);
    expect(isOriginAllowed('https://ktvgo.vn/', allowlist)).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', allowlist)).toBe(false);
  });

  it('REQ-011: sliding window limiter enforces maxRequests and resets after window', () => {
    const limiter = new SlidingWindowRateLimiter({ windowMs: 1000, maxRequests: 2 });
    const d1 = limiter.consume('ip1', 1000);
    const d2 = limiter.consume('ip1', 1200);
    const d3 = limiter.consume('ip1', 1500);
    const d4 = limiter.consume('ip1', 2100);

    expect(d1.allowed).toBe(true);
    expect(d1.remaining).toBe(1);
    expect(d2.allowed).toBe(true);
    expect(d2.remaining).toBe(0);
    expect(d3.allowed).toBe(false);
    expect(d3.retryAfterSec).toBe(1);
    expect(d4.allowed).toBe(true);
  });

  it('REQ-011 & REQ-013: structured JSON 500 error handler never leaks stack trace in production', async () => {
    const testApp = express();
    testApp.get('/boom', () => {
      throw new Error('SECRET_DB_PASSWORD_LEAK');
    });
    testApp.use(structuredErrorHandler(true));

    const res = await request(testApp).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: expect.any(String),
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('SECRET_DB_PASSWORD_LEAK');
    expect(JSON.stringify(res.body)).not.toContain('stack');
  });

  it('REQ-004 & REQ-011: fetchYouTubeOEmbed disables network calls when disabled in test mode', async () => {
    const result = await fetchYouTubeOEmbed('dQw4w9WgXcQ');
    expect(result).toBeNull();
  });
});

describe('Hardened HTTP & Socket.IO Integration — REQ-011, REQ-013', () => {
  let serverHandle: ReturnType<typeof createApp>;
  let baseUrl = '';
  const activeSockets: ClientSocket[] = [];
  const oEmbedResolver = vi.fn(async (youtubeId: string) => {
    if (youtubeId === 'dQw4w9WgXcQ') {
      return { title: 'Never Gonna Give You Up (Karaoke)', authorName: 'Rick Astley' };
    }
    throw new Error('network timeout');
  });

  beforeAll(async () => {
    serverHandle = createApp({
      aiDailyLimit: 20,
      geminiApiKey: '',
      allowedOrigins: ['https://ktvgo.vn'],
      rateLimit: {
        windowMs: 60_000,
        authGuestMax: 3,
        roomsCreateMax: 2,
        aiChatMax: 2,
      },
      socketThrottle: {
        chat: { windowMs: 10_000, maxEvents: 2 },
        reaction: { windowMs: 10_000, maxEvents: 2 },
        order: { windowMs: 10_000, maxEvents: 1 },
        queue: { windowMs: 10_000, maxEvents: 3 },
      },
      oEmbedResolver,
    });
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

  it('REQ-011: attaches security headers, hides X-Powered-By, and enforces CORS allowlist', async () => {
    const allowedRes = await request(serverHandle.app)
      .get('/api/health')
      .set('Origin', 'https://ktvgo.vn');

    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['x-content-type-options']).toBe('nosniff');
    expect(allowedRes.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(allowedRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(allowedRes.headers['permissions-policy']).toContain('microphone=(self)');
    expect(allowedRes.headers['x-powered-by']).toBeUndefined();
    expect(allowedRes.headers['access-control-allow-origin']).toBe('https://ktvgo.vn');

    const deniedRes = await request(serverHandle.app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');

    expect(deniedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('REQ-013: returns structured JSON 404 for unknown API routes and 400 for malformed JSON', async () => {
    const notFound = await request(serverHandle.app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.body).toEqual({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: expect.stringContaining('/does-not-exist'),
      },
    });

    const badJson = await request(serverHandle.app)
      .post('/api/auth/guest')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(badJson.status).toBe(400);
    expect(badJson.body.ok).toBe(false);
    expect(badJson.body.error.code).toBe('INVALID_JSON');
  });

  it('REQ-011 & REQ-013: enforces HTTP 429 rate limits, socket flood throttles, oEmbed metadata, and live /api/metrics', async () => {
    // 1) POST /api/auth/guest rate limit (max 3; malformed JSON above counts as parsed before route)
    const guest1 = await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Tester 1', gender: 'male', color: '#22d3ee' });
    expect(guest1.status).toBe(200);
    const token = guest1.body.token as string;
    const user = guest1.body.user;

    await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Tester 2', gender: 'female', color: '#ec4899' });
    await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Tester 3', gender: 'neutral', color: '#a855f7' });
    const guest4 = await request(serverHandle.app)
      .post('/api/auth/guest')
      .send({ name: 'Tester 4', gender: 'male', color: '#38bdf8' });

    expect(guest4.status).toBe(429);
    expect(guest4.headers['retry-after']).toBeDefined();
    expect(guest4.body.ok).toBe(false);
    expect(guest4.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // 2) POST /api/rooms rate limit (max 2)
    const room1 = await request(serverHandle.app)
      .post('/api/rooms')
      .set('x-session-token', token)
      .send({ name: 'Hardening Room', seedDefaultTrack: false });
    expect(room1.status).toBe(201);
    const roomCode = room1.body.room.code as string;

    const room2 = await request(serverHandle.app)
      .post('/api/rooms')
      .set('x-session-token', token)
      .send({ name: 'Hardening Room 2', seedDefaultTrack: false });
    expect(room2.status).toBe(201);

    const room3 = await request(serverHandle.app)
      .post('/api/rooms')
      .set('x-session-token', token)
      .send({ name: 'Blocked Room', seedDefaultTrack: false });
    expect(room3.status).toBe(429);
    expect(room3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // 3) POST /api/ai/chat rate limit (max 2)
    const ai1 = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', token)
      .send({ roomCode, message: 'Chào Bé Vy' });
    const ai2 = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', token)
      .send({ roomCode, message: 'Gợi ý nhạc ballad' });
    const ai3 = await request(serverHandle.app)
      .post('/api/ai/chat')
      .set('x-session-token', token)
      .send({ roomCode, message: 'Spam message' });

    expect(ai1.status).toBe(200);
    expect(ai2.status).toBe(200);
    expect(ai3.status).toBe(429);
    expect(ai3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // 4) Socket.IO flood throttles & YouTube oEmbed resolution
    const socket = await connectClient(baseUrl);
    activeSockets.push(socket);

    const joinRes = await emitAck(socket, 'room:join', { roomCode, user });
    expect(joinRes.ok).toBe(true);

    // Non-catalog video resolves via oEmbed
    const q1 = await emitAck<KaraokeTrack>(socket, 'queue:add', {
      youtubeInput: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(q1.ok).toBe(true);
    expect(q1.data?.title).toBe('Never Gonna Give You Up (Karaoke)');
    expect(q1.data?.artist).toBe('Rick Astley');
    expect(oEmbedResolver).toHaveBeenCalledWith('dQw4w9WgXcQ');

    // Failing oEmbed falls back cleanly without failing queue:add
    const q2 = await emitAck<KaraokeTrack>(socket, 'queue:add', {
      youtubeInput: 'abc123XYZ_9',
    });
    expect(q2.ok).toBe(true);
    expect(q2.data?.title).toContain('abc123XYZ_9');

    // Catalog track skips oEmbed
    const prevCalls = oEmbedResolver.mock.calls.length;
    const q3 = await emitAck<KaraokeTrack>(socket, 'queue:add', {
      youtubeInput: KARAOKE_CATALOG[0].youtubeId,
    });
    expect(q3.ok).toBe(true);
    expect(oEmbedResolver.mock.calls.length).toBe(prevCalls);

    // 4th queue:add hits queue flood throttle
    const q4 = await emitAck(socket, 'queue:add', {
      youtubeInput: KARAOKE_CATALOG[1].youtubeId,
    });
    expect(q4.ok).toBe(false);
    expect(q4.error?.code).toBe('RATE_LIMIT_EXCEEDED');

    // Chat flood throttle (max 2)
    expect((await emitAck(socket, 'chat:send', { text: 'msg 1' })).ok).toBe(true);
    expect((await emitAck(socket, 'chat:send', { text: 'msg 2' })).ok).toBe(true);
    const chat3 = await emitAck(socket, 'chat:send', { text: 'msg 3' });
    expect(chat3.ok).toBe(false);
    expect(chat3.error?.code).toBe('RATE_LIMIT_EXCEEDED');

    // Reaction flood throttle (max 2)
    expect((await emitAck(socket, 'reaction:send', { emoji: '🔥' })).ok).toBe(true);
    expect((await emitAck(socket, 'reaction:send', { emoji: '👏' })).ok).toBe(true);
    const react3 = await emitAck(socket, 'reaction:send', { emoji: '🎤' });
    expect(react3.ok).toBe(false);
    expect(react3.error?.code).toBe('RATE_LIMIT_EXCEEDED');

    // Order flood throttle (max 1)
    expect((await emitAck(socket, 'order:place', { itemId: 'bia-thap', quantity: 1 })).ok).toBe(true);
    const order2 = await emitAck(socket, 'order:place', { itemId: 'hoa-hong', quantity: 1 });
    expect(order2.ok).toBe(false);
    expect(order2.error?.code).toBe('RATE_LIMIT_EXCEEDED');

    // 5) GET /api/metrics reflects live counters
    const metricsRes = await request(serverHandle.app).get('/api/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body).toMatchObject({
      ok: true,
      service: 'ktvgo-next',
      activeRooms: 2,
      totalParticipants: 2,
      totalTracksQueued: 3,
      totalOrdersPlaced: 1,
      totalAiReplies: 2,
    });
    expect(typeof metricsRes.body.uptimeSec).toBe('number');
    expect(typeof metricsRes.body.timestamp).toBe('number');
  });
});
