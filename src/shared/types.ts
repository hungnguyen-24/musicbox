// @trace: REQ-001, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-010

export type Gender = 'male' | 'female' | 'neutral';

export type CameraPreset = 'stage' | 'lounge' | 'vip' | 'orbit';

export type ReactionEmoji = '🔥' | '👏' | '🎤' | '❤️' | '🎉' | '🍻';

export type BarMeshKind = 'tower' | 'cocktail' | 'fruit' | 'roses' | 'fireworks' | 'snack';

export type AppErrorCode =
  | 'EMPTY_NAME'
  | 'NAME_TOO_LONG'
  | 'INVALID_GENDER'
  | 'INVALID_COLOR'
  | 'INVALID_ROOM_CODE'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ROOM_LOCKED'
  | 'ROOM_BANNED'
  | 'INVALID_YOUTUBE_URL'
  | 'QUEUE_FULL'
  | 'DUPLICATE_TRACK'
  | 'TRACK_NOT_FOUND'
  | 'INVALID_AUDIO_RANGE'
  | 'EMPTY_MESSAGE'
  | 'MESSAGE_TOO_LONG'
  | 'INVALID_REACTION'
  | 'INVALID_MENU_ITEM'
  | 'INVALID_QUANTITY'
  | 'RATE_LIMIT_EXCEEDED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INVALID_ACTION';

export interface ValidationError {
  code: AppErrorCode;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ValidationError };

// @trace: REQ-001
export interface GuestUser {
  id: string;
  sessionId: string;
  name: string;
  gender: Gender;
  color: string;
  createdAt: number;
}

// @trace: REQ-002, REQ-005, REQ-009
export interface Participant {
  id: string;
  name: string;
  gender: Gender;
  color: string;
  isHost: boolean;
  isSinging: boolean;
  isMuted: boolean;
  forceMuted: boolean;
  micLevel: number; // 0..1
  joinedAt: number;
}

// @trace: REQ-004
export interface CatalogTrack {
  youtubeId: string;
  title: string;
  artist: string;
  genre: 'V-Pop' | 'Ballad' | 'Bolero' | 'Remix' | 'US-UK';
  moods: string[];
  durationSec: number;
}

// @trace: REQ-004
export interface KaraokeTrack {
  id: string;
  youtubeId: string;
  title: string;
  artist: string;
  genre?: string;
  durationSec: number;
  requestedById: string;
  requestedByName: string;
  addedAt: number;
}

// @trace: REQ-004
export interface PlaybackState {
  isPlaying: boolean;
  positionSec: number;
  updatedAt: number;
}

// @trace: REQ-006
export interface ChatMessage {
  id: string;
  roomCode: string;
  type: 'user' | 'system' | 'order';
  userId?: string;
  userName?: string;
  userColor?: string;
  isHost?: boolean;
  text: string;
  timestamp: number;
}

// @trace: REQ-006
export interface ReactionEvent {
  id: string;
  emoji: ReactionEmoji;
  userId: string;
  userName: string;
  userColor: string;
  timestamp: number;
}

// @trace: REQ-007
export interface VirtualBarItem {
  id: string;
  name: string;
  emoji: string;
  meshKind: BarMeshKind;
  color: string;
  description: string;
  priceLabel: string;
  toastTemplate: string;
}

// @trace: REQ-007
export interface TableOrder {
  id: string;
  itemId: string;
  itemName: string;
  emoji: string;
  meshKind: BarMeshKind;
  color: string;
  quantity: number;
  orderedById: string;
  orderedByName: string;
  timestamp: number;
}

// @trace: REQ-002, REQ-004, REQ-007, REQ-009
export interface RoomSnapshot {
  code: string;
  name: string;
  hostId: string;
  isLocked: boolean;
  maxParticipants: number;
  participants: Participant[];
  currentTrack: KaraokeTrack | null;
  queue: KaraokeTrack[];
  playback: PlaybackState;
  tableOrders: TableOrder[];
  createdAt: number;
}

// @trace: REQ-002
export interface RoomSummary {
  code: string;
  name: string;
  hostName: string;
  participantCount: number;
  maxParticipants: number;
  isLocked: boolean;
  currentTrackTitle: string | null;
}

// @trace: REQ-005
export interface AudioSettings {
  micVolume: number; // 0..200 (%)
  echoLevel: number; // 0..100 (%)
  musicVolume: number; // 0..100 (%)
}

// @trace: REQ-014
export type VocalGrade = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';

// @trace: REQ-014
export interface VocalScoreBreakdown {
  pitchAccuracy: number; // 0..100
  stability: number; // 0..100
  toneClarity: number; // 0..100
  expression: number; // 0..100
}

// @trace: REQ-014
export interface VocalScoreReport {
  id: string;
  userId: string;
  userName: string;
  userColor: string;
  trackId: string;
  trackTitle: string;
  score: number; // 0..100
  grade: VocalGrade;
  title: string;
  voicedSeconds: number;
  breakdown: VocalScoreBreakdown;
  timestamp: number;
}

// @trace: REQ-014
export interface VocalLiveStats {
  score: number; // 0..100
  grade: VocalGrade;
  noteName: string | null;
  centsOff: number;
  isOnPitch: boolean;
  voicedSeconds: number;
  hasEnoughData: boolean;
  breakdown: VocalScoreBreakdown;
}

// @trace: REQ-008
export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestedTracks?: CatalogTrack[];
  timestamp: number;
}

// @trace: REQ-008
export interface AiChatResponse {
  reply: string;
  suggestedTracks: CatalogTrack[];
  remainingQuota: number;
  dailyLimit: number;
  provider: 'local-companion' | 'gemini';
  historyCount: number;
}

// @trace: REQ-002, REQ-004, REQ-006, REQ-007, REQ-009
export interface SocketAck<T = unknown> {
  ok: boolean;
  data?: T;
  error?: ValidationError;
}
