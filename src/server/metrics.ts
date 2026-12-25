// @trace: REQ-013
export interface MetricsSnapshot {
  ok: true;
  service: string;
  uptimeSec: number;
  activeRooms: number;
  totalParticipants: number;
  totalTracksQueued: number;
  totalOrdersPlaced: number;
  totalAiReplies: number;
  timestamp: number;
}

/**
 * Theo dõi chỉ số vận hành không nhạy cảm phục vụ giám sát và social proof trang chủ.
 */
// @trace: REQ-013
export class MetricsTracker {
  private readonly startedAt: number;
  private totalTracksQueued = 0;
  private totalOrdersPlaced = 0;
  private totalAiReplies = 0;

  constructor(startedAt = Date.now()) {
    this.startedAt = startedAt;
  }

  // @trace: REQ-013
  recordTrackQueued(): void {
    this.totalTracksQueued += 1;
  }

  // @trace: REQ-013
  recordOrderPlaced(): void {
    this.totalOrdersPlaced += 1;
  }

  // @trace: REQ-013
  recordAiReply(): void {
    this.totalAiReplies += 1;
  }

  // @trace: REQ-013
  getSnapshot(roomStats: { activeRooms: number; totalParticipants: number }): MetricsSnapshot {
    const now = Date.now();
    return {
      ok: true,
      service: 'ktvgo-next',
      uptimeSec: Math.max(0, Math.floor((now - this.startedAt) / 1000)),
      activeRooms: roomStats.activeRooms,
      totalParticipants: roomStats.totalParticipants,
      totalTracksQueued: this.totalTracksQueued,
      totalOrdersPlaced: this.totalOrdersPlaced,
      totalAiReplies: this.totalAiReplies,
      timestamp: now,
    };
  }
}
