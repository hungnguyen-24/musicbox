import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import {
  VIRTUAL_BAR_MENU,
  searchKaraokeCatalog,
} from '../shared/catalog';
import type { CatalogTrack, GuestUser } from '../shared/types';
import {
  validateAvatarColor,
  validateDisplayName,
  validateGender,
  validateRoomCode,
} from '../shared/validators';
import { AiCompanionService, DEFAULT_AI_DAILY_LIMIT } from './aiCompanion';
import { MetricsTracker } from './metrics';
import {
  fetchYouTubeOEmbed,
  RoomManager,
  type YouTubeOEmbedResolver,
} from './roomManager';
import {
  createCorsOriginChecker,
  createHttpRateLimitMiddleware,
  notFoundApiHandler,
  parseAllowedOrigins,
  securityHeadersMiddleware,
  structuredErrorHandler,
  type SocketThrottleConfig,
} from './security';
import { registerSocketHandlers } from './socketHandlers';

const SESSION_COOKIE_NAME = 'ktvgo_session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 ngày

export interface CreateAppOptions {
  aiDailyLimit?: number;
  geminiApiKey?: string;
  youtubeApiKey?: string;
  allowedOrigins?: string[];
  rateLimit?: {
    windowMs?: number;
    authGuestMax?: number;
    roomsCreateMax?: number;
    aiChatMax?: number;
  };
  socketThrottle?: SocketThrottleConfig;
  oEmbedResolver?: YouTubeOEmbedResolver;
  enableYouTubeOEmbed?: boolean;
  metrics?: MetricsTracker;
}

/**
 * Khởi tạo ứng dụng Express + Socket.IO (tách factory để test tích hợp trên ephemeral port).
 */
// @trace: REQ-001, REQ-002, REQ-004, REQ-007, REQ-008, REQ-010, REQ-011, REQ-013
export function createApp(options?: CreateAppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  const allowedOrigins =
    options?.allowedOrigins ?? parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
  const corsOriginChecker = createCorsOriginChecker(allowedOrigins);

  const io = new SocketIOServer(httpServer, {
    cors: { origin: corsOriginChecker, credentials: true },
  });

  const sessions = new Map<string, GuestUser>();
  const roomManager = new RoomManager();
  const metrics = options?.metrics ?? new MetricsTracker();
  const aiService = new AiCompanionService({
    dailyLimit:
      options?.aiDailyLimit ??
      (Number(process.env.AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT),
    geminiApiKey: options?.geminiApiKey,
  });
  const youtubeApiKey = options?.youtubeApiKey ?? process.env.YOUTUBE_API_KEY ?? '';
  const windowMs = options?.rateLimit?.windowMs ?? 60_000;

  const authRateLimiter = createHttpRateLimitMiddleware({
    windowMs,
    maxRequests: options?.rateLimit?.authGuestMax ?? 30,
    keyPrefix: 'auth-guest',
    message: 'Bạn tạo phiên khách quá nhanh. Vui lòng thử lại sau ít phút.',
  });
  const roomCreateRateLimiter = createHttpRateLimitMiddleware({
    windowMs,
    maxRequests: options?.rateLimit?.roomsCreateMax ?? 20,
    keyPrefix: 'rooms-create',
    message: 'Bạn tạo phòng quá nhanh. Vui lòng thử lại sau ít phút.',
  });
  const aiChatRateLimiter = createHttpRateLimitMiddleware({
    windowMs,
    maxRequests: options?.rateLimit?.aiChatMax ?? 30,
    keyPrefix: 'ai-chat',
    message: 'Bạn gửi tin nhắn cho Bé Vy quá nhanh. Vui lòng chờ một lát nhé.',
  });

  app.use(securityHeadersMiddleware());
  app.use(cors({ origin: corsOriginChecker, credentials: true }));
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  const isHttpsRequest = (req: Request): boolean => {
    const proto = req.header('x-forwarded-proto');
    if (proto) return proto.split(',')[0].trim().toLowerCase() === 'https';
    return req.secure;
  };

  const setSessionCookie = (req: Request, res: Response, sessionId: string) => {
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsRequest(req),
      maxAge: SESSION_MAX_AGE_MS,
      path: '/',
    });
  };

  const getSessionFromRequest = (req: Request): GuestUser | null => {
    const headerToken = req.header('x-session-token');
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = (headerToken || cookieToken || '').trim();
    if (!token) return null;
    return sessions.get(token) ?? null;
  };

  // Health check
  // @trace: REQ-013
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'ktvgo-next',
      rooms: roomManager.listPublicRooms().length,
      timestamp: Date.now(),
    });
  });

  // Public non-sensitive operational metrics for monitoring & landing page social proof
  // @trace: REQ-013
  app.get('/api/metrics', (_req: Request, res: Response) => {
    res.json(metrics.getSnapshot(roomManager.getStats()));
  });

  // @trace: REQ-001, REQ-011
  app.post('/api/auth/guest', authRateLimiter, (req: Request, res: Response) => {
    const nameRes = validateDisplayName(req.body?.name);
    if (!nameRes.ok) return res.status(400).json({ ok: false, error: nameRes.error });

    const genderRes = validateGender(req.body?.gender);
    if (!genderRes.ok) return res.status(400).json({ ok: false, error: genderRes.error });

    const colorRes = validateAvatarColor(req.body?.color);
    if (!colorRes.ok) return res.status(400).json({ ok: false, error: colorRes.error });

    const existing = getSessionFromRequest(req);
    const sessionId = existing?.sessionId ?? crypto.randomBytes(24).toString('hex');
    const user: GuestUser = {
      id: existing?.id ?? crypto.randomUUID(),
      sessionId,
      name: nameRes.value,
      gender: genderRes.value,
      color: colorRes.value,
      createdAt: existing?.createdAt ?? Date.now(),
    };

    sessions.set(sessionId, user);
    setSessionCookie(req, res, sessionId);

    return res.status(200).json({ ok: true, user, token: sessionId });
  });

  // @trace: REQ-001
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const user = getSessionFromRequest(req);
    if (!user) {
      return res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Chưa có phiên khách đăng nhập.' },
      });
    }
    return res.json({ ok: true, user });
  });

  // @trace: REQ-001
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const user = getSessionFromRequest(req);
    if (user) {
      sessions.delete(user.sessionId);
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return res.json({ ok: true });
  });

  // @trace: REQ-002
  app.get('/api/rooms', (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rooms = query ? roomManager.searchRooms(query) : roomManager.listPublicRooms();
    return res.json({ ok: true, rooms });
  });

  // @trace: REQ-002, REQ-011
  app.post('/api/rooms', roomCreateRateLimiter, (req: Request, res: Response) => {
    let user = getSessionFromRequest(req);
    if (!user) {
      // Allow direct creation when guest payload is sent with room creation
      const nameRes = validateDisplayName(req.body?.hostName);
      const genderRes = validateGender(req.body?.hostGender ?? 'neutral');
      const colorRes = validateAvatarColor(req.body?.hostColor);
      if (!nameRes.ok || !genderRes.ok || !colorRes.ok) {
        return res.status(401).json({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Vui lòng tạo phiên khách trước khi tạo phòng.' },
        });
      }
      const sessionId = crypto.randomBytes(24).toString('hex');
      user = {
        id: crypto.randomUUID(),
        sessionId,
        name: nameRes.value,
        gender: genderRes.value,
        color: colorRes.value,
        createdAt: Date.now(),
      };
      sessions.set(sessionId, user);
      setSessionCookie(req, res, sessionId);
    }

    const room = roomManager.createRoom({
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      host: {
        id: user.id,
        name: user.name,
        gender: user.gender,
        color: user.color,
      },
      seedDefaultTrack: req.body?.seedDefaultTrack !== false,
    });
    return res.status(201).json({ ok: true, room, user });
  });

  // @trace: REQ-002
  app.get('/api/rooms/:code', (req: Request, res: Response) => {
    const codeCheck = validateRoomCode(req.params.code);
    if (!codeCheck.ok) {
      return res.status(400).json({ ok: false, error: codeCheck.error });
    }
    const room = roomManager.getRoom(codeCheck.value);
    if (!room) {
      return res.status(404).json({
        ok: false,
        error: {
          code: 'ROOM_NOT_FOUND',
          message: `Không tìm thấy phòng ${codeCheck.value}.`,
        },
      });
    }
    return res.json({ ok: true, room });
  });

  // @trace: REQ-004
  app.get('/api/catalog', async (req: Request, res: Response) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const genre = typeof req.query.genre === 'string' ? req.query.genre : undefined;
    const localTracks = searchKaraokeCatalog(query, genre);

    if (youtubeApiKey && query.trim().length >= 2) {
      try {
        const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8&videoEmbeddable=true&q=${encodeURIComponent(`${query} karaoke`)}&key=${encodeURIComponent(youtubeApiKey)}`;
        const ytRes = await fetch(ytUrl);
        if (ytRes.ok) {
          const data = (await ytRes.json()) as {
            items?: Array<{
              id?: { videoId?: string };
              snippet?: { title?: string; channelTitle?: string };
            }>;
          };
          const ytTracks: CatalogTrack[] = (data.items ?? [])
            .filter((item) => item.id?.videoId)
            .map((item) => ({
              youtubeId: item.id!.videoId!,
              title: item.snippet?.title || 'YouTube Karaoke',
              artist: item.snippet?.channelTitle || 'YouTube',
              genre: 'V-Pop' as const,
              moods: [],
              durationSec: 240,
            }));
          const merged = [...ytTracks, ...localTracks.filter((lt) => !ytTracks.some((yt) => yt.youtubeId === lt.youtubeId))];
          return res.json({ ok: true, source: 'youtube+catalog', tracks: merged });
        }
      } catch {
        // Gracefully fall back to built-in catalog
      }
    }

    return res.json({ ok: true, source: 'catalog', tracks: localTracks });
  });

  // @trace: REQ-007
  app.get('/api/menu', (_req: Request, res: Response) => {
    return res.json({ ok: true, items: VIRTUAL_BAR_MENU });
  });

  // @trace: REQ-008
  app.get('/api/ai/status/:roomCode', (req: Request, res: Response) => {
    const user = getSessionFromRequest(req);
    const sessionId = user?.sessionId ?? req.ip ?? 'anonymous';
    const roomCode = String(req.params.roomCode || 'GLOBAL');
    return res.json({
      ok: true,
      quota: aiService.getQuotaStatus(sessionId),
      history: aiService.getHistory(sessionId, roomCode),
    });
  });

  // @trace: REQ-008, REQ-011, REQ-013
  app.post('/api/ai/chat', aiChatRateLimiter, async (req: Request, res: Response) => {
    const user = getSessionFromRequest(req);
    const sessionId =
      user?.sessionId ??
      (typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim()
        : null);

    if (!sessionId) {
      return res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Vui lòng vào phòng trước khi chat với Bé Vy.' },
      });
    }

    const roomCode = typeof req.body?.roomCode === 'string' ? req.body.roomCode : 'GLOBAL';
    const userName = user?.name ?? (typeof req.body?.userName === 'string' ? req.body.userName : 'Khách VIP');
    const message = typeof req.body?.message === 'string' ? req.body.message : '';
    const currentTrackTitle =
      typeof req.body?.currentTrackTitle === 'string' ? req.body.currentTrackTitle : null;

    const replyRes = await aiService.reply({
      sessionId,
      roomCode,
      userName,
      message,
      currentTrackTitle,
    });

    if (!replyRes.ok) {
      const status = replyRes.error.code === 'RATE_LIMIT_EXCEEDED' ? 429 : 400;
      return res.status(status).json({ ok: false, error: replyRes.error });
    }

    metrics.recordAiReply();
    return res.json({ ok: true, ...replyRes.value });
  });

  // @trace: REQ-008
  app.delete('/api/ai/chat/:roomCode', (req: Request, res: Response) => {
    const user = getSessionFromRequest(req);
    const sessionId = user?.sessionId;
    if (sessionId) {
      aiService.clearContext(sessionId, String(req.params.roomCode || 'GLOBAL'));
    }
    return res.json({ ok: true });
  });

  // Structured JSON 404 for unknown API endpoints
  // @trace: REQ-013
  app.use('/api', notFoundApiHandler);

  // Register Socket.IO realtime events
  const oEmbedResolver: YouTubeOEmbedResolver =
    options?.oEmbedResolver ??
    ((youtubeId) =>
      fetchYouTubeOEmbed(youtubeId, {
        enabled: options?.enableYouTubeOEmbed,
      }));
  registerSocketHandlers(io, roomManager, aiService, {
    metrics,
    throttleConfig: options?.socketThrottle,
    oEmbedResolver,
  });

  // Serve built frontend static assets when available
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, '../../dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Structured JSON error handler (never leaks stack traces in production)
  // @trace: REQ-011, REQ-013
  app.use(structuredErrorHandler());

  return { app, httpServer, io, roomManager, aiService, metrics };
}

/**
 * Đóng Socket.IO và HTTP server an toàn khi nhận tín hiệu SIGINT/SIGTERM.
 */
// @trace: REQ-011
export function setupGracefulShutdown(
  serverHandle: Pick<ReturnType<typeof createApp>, 'io' | 'httpServer'>,
  timeoutMs = 5000
): void {
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n🛑 Received ${signal}, shutting down KTVgo Next gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error('⚠️ Graceful shutdown timed out, forcing exit.');
      process.exit(1);
    }, timeoutMs);
    forceTimer.unref();

    serverHandle.io.close(() => {
      serverHandle.httpServer.close(() => {
        clearTimeout(forceTimer);
        console.log('✅ KTVgo Next server closed cleanly.');
        process.exit(0);
      });
    });

    if (typeof serverHandle.httpServer.closeIdleConnections === 'function') {
      serverHandle.httpServer.closeIdleConnections();
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Only bind port when run directly (not when imported by Vitest)
const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const port = Number(process.env.PORT) || 3001;
  const serverHandle = createApp();
  serverHandle.httpServer.listen(port, () => {
    console.log(`🎤 KTVgo Next server listening on http://localhost:${port}`);
  });
  setupGracefulShutdown(serverHandle);
}
