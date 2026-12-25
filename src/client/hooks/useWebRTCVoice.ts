import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { Participant } from '../../shared/types';

export type VoiceConnectionStatus = 'idle' | 'unsupported' | 'connecting' | 'connected' | 'error';

export interface UseWebRTCVoiceOptions {
  socket: Socket | null;
  roomCode: string;
  currentUserId: string;
  participants: Participant[];
  localStream: MediaStream | null;
  enabled: boolean;
}

export interface UseWebRTCVoiceReturn {
  connectedPeersCount: number;
  voiceStatus: VoiceConnectionStatus;
  remoteAudioBlocked: boolean;
  unlockRemoteAudio: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/**
 * Tìm transceiver/sender âm thanh hiện có trên RTCPeerConnection.
 */
function findAudioTransceiver(pc: RTCPeerConnection): RTCRtpTransceiver | undefined {
  if (typeof pc.getTransceivers !== 'function') return undefined;
  return pc
    .getTransceivers()
    .find((t) => t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio');
}

/**
 * Hook kết nối giọng nói P2P WebRTC dạng mesh qua signaling Socket.IO sẵn có
 * (`webrtc:offer`, `webrtc:answer`, `webrtc:ice`).
 * - Luôn thương lượng sẵn kênh `sendrecv` kể cả khi 2 người vào phòng ở trạng thái tắt mic.
 * - Dùng `replaceTrack(nextTrack | null)` khi bật/tắt mic tức thì không rớt kết nối.
 * - Phát hiện và mở khóa autoplay `<audio>` trên thiết bị di động/trình duyệt nghiêm ngặt.
 * - Tự động dọn toàn bộ RTCPeerConnection và thẻ <audio> khi rời phòng hoặc unmount.
 */
// @trace: REQ-005, REQ-012
export function useWebRTCVoice({
  socket,
  roomCode,
  currentUserId,
  participants,
  localStream,
  enabled,
}: UseWebRTCVoiceOptions): UseWebRTCVoiceReturn {
  const [connectedPeersCount, setConnectedPeersCount] = useState(0);
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceConnectionStatus>(() =>
    typeof window !== 'undefined' && typeof RTCPeerConnection === 'undefined'
      ? 'unsupported'
      : 'idle'
  );

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(localStream);

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  // Mở khóa autoplay cho toàn bộ thẻ <audio> của bạn bè trong phòng
  // @trace: REQ-005, REQ-012
  const unlockRemoteAudio = useCallback(() => {
    const els = Array.from(audioElsRef.current.values());
    if (els.length === 0) {
      setRemoteAudioBlocked(false);
      return;
    }
    let anyBlocked = false;
    Promise.all(
      els.map(async (el) => {
        try {
          el.muted = false;
          await el.play();
        } catch (err) {
          if ((err as DOMException)?.name === 'NotAllowedError') {
            anyBlocked = true;
          }
        }
      })
    ).then(() => {
      setRemoteAudioBlocked(anyBlocked);
    });
  }, []);

  // Tự mở khóa ngay khi người dùng chạm/nhấn phím kế tiếp nếu trình duyệt chặn autoplay
  useEffect(() => {
    if (!remoteAudioBlocked || typeof window === 'undefined') return;
    const onGesture = () => unlockRemoteAudio();
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [remoteAudioBlocked, unlockRemoteAudio]);

  // Helper: sync status & peer count from current RTCPeerConnection map
  const recomputeStatus = () => {
    const peers = Array.from(peersRef.current.values());
    if (peers.length === 0) {
      setConnectedPeersCount(0);
      setVoiceStatus('idle');
      return;
    }
    let connected = 0;
    let failed = 0;
    let connecting = 0;
    for (const pc of peers) {
      if (pc.connectionState === 'connected') connected++;
      else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') failed++;
      else connecting++;
    }
    setConnectedPeersCount(connected);
    if (connected > 0) setVoiceStatus('connected');
    else if (connecting > 0) setVoiceStatus('connecting');
    else if (failed === peers.length) setVoiceStatus('error');
    else setVoiceStatus('connecting');
  };

  // Helper: tear down a single peer connection + managed audio element
  const closePeer = (peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // ignore close errors
      }
      peersRef.current.delete(peerId);
    }
    const audioEl = audioElsRef.current.get(peerId);
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
      } catch {
        // ignore DOM cleanup errors
      }
      audioElsRef.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
  };

  // Helper: tear down entire mesh
  const closeAllPeers = () => {
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    for (const [peerId, audioEl] of Array.from(audioElsRef.current.entries())) {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
      } catch {
        // ignore DOM cleanup errors
      }
      audioElsRef.current.delete(peerId);
    }
    pendingIceRef.current.clear();
    setConnectedPeersCount(0);
    setRemoteAudioBlocked(false);
    setVoiceStatus(
      typeof window !== 'undefined' && typeof RTCPeerConnection === 'undefined'
        ? 'unsupported'
        : 'idle'
    );
  };

  // Cập nhật track mic (bật -> track đã xử lý Echo/Reverb; tắt -> null) lên kênh sendrecv
  // @trace: REQ-005, REQ-012
  const syncLocalTrackOnPeer = async (
    pc: RTCPeerConnection,
    remoteUserId: string,
    activeSocket: Socket,
    stream: MediaStream | null
  ) => {
    const nextTrack = stream?.getAudioTracks()[0] ?? null;
    const transceiver = findAudioTransceiver(pc);
    const sender = transceiver?.sender ?? pc.getSenders().find((s) => s.track?.kind === 'audio');

    if (sender) {
      if (transceiver && transceiver.direction !== 'sendrecv') {
        try {
          transceiver.direction = 'sendrecv';
        } catch {
          // ignore readonly direction on older engines
        }
      }
      if (sender.track !== nextTrack) {
        try {
          await sender.replaceTrack(nextTrack);
        } catch {
          // ignore replaceTrack error on closing peer
        }
      }
      return;
    }

    // Legacy fallback: nếu browser cũ không có transceiver thì addTrack + renegotiate
    if (nextTrack && stream) {
      try {
        pc.addTrack(nextTrack, stream);
        if (pc.signalingState === 'stable') {
          const offer = await pc.createOffer({ offerToReceiveAudio: true });
          await pc.setLocalDescription(offer);
          activeSocket.emit('webrtc:offer', {
            targetUserId: remoteUserId,
            sdp: pc.localDescription ?? offer,
          });
        }
      } catch {
        // ignore fallback negotiation error
      }
    }
  };

  // Create or return existing peer connection for a remote participant
  // @trace: REQ-005, REQ-012
  const getOrCreatePeer = (
    remoteUserId: string,
    activeSocket: Socket,
    isInitiator: boolean
  ): RTCPeerConnection => {
    const existing = peersRef.current.get(remoteUserId);
    if (existing && existing.connectionState !== 'closed') {
      return existing;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current.set(remoteUserId, pc);

    // Initiator mở sẵn 1 transceiver audio sendrecv ngay cả khi chưa bật mic
    if (isInitiator) {
      const localTrack = localStreamRef.current?.getAudioTracks()[0] ?? null;
      if (typeof pc.addTransceiver === 'function') {
        const tx = pc.addTransceiver('audio', { direction: 'sendrecv' });
        if (localTrack) {
          tx.sender.replaceTrack(localTrack).catch(() => {});
        }
      } else if (localTrack && localStreamRef.current) {
        try {
          pc.addTrack(localTrack, localStreamRef.current);
        } catch {
          // ignore
        }
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        activeSocket.emit('webrtc:ice', {
          targetUserId: remoteUserId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      if (event.track.kind !== 'audio') return;
      let audioEl = audioElsRef.current.get(remoteUserId);
      if (!audioEl && typeof document !== 'undefined') {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        audioEl.dataset.webrtcPeer = remoteUserId;
        audioEl.style.display = 'none';
        document.body.appendChild(audioEl);
        audioElsRef.current.set(remoteUserId, audioEl);
      }
      if (audioEl) {
        audioEl.muted = false;
        audioEl.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        audioEl.play().catch((err) => {
          if ((err as DOMException)?.name === 'NotAllowedError') {
            setRemoteAudioBlocked(true);
          }
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'closed') {
        closePeer(remoteUserId);
      }
      recomputeStatus();
    };

    recomputeStatus();
    return pc;
  };

  // Flush ICE candidates queued before remoteDescription was applied
  const flushPendingIce = async (remoteUserId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remoteUserId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(remoteUserId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  };

  // Subscribe to Socket.IO WebRTC signaling events when enabled
  // @trace: REQ-005, REQ-012
  useEffect(() => {
    if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
      setVoiceStatus('unsupported');
      setConnectedPeersCount(0);
      return;
    }

    if (!enabled || !socket || !roomCode || !currentUserId) {
      closeAllPeers();
      return;
    }

    const onOffer = async (payload: { fromUserId: string; sdp: RTCSessionDescriptionInit }) => {
      if (!payload?.fromUserId || payload.fromUserId === currentUserId || !payload.sdp) return;
      try {
        const pc = getOrCreatePeer(payload.fromUserId, socket, false);

        // Xử lý glare (polite peer rollback nếu cả 2 bên cùng gửi offer đồng thời)
        if (pc.signalingState !== 'stable') {
          const isPolite = currentUserId > payload.fromUserId;
          if (!isPolite) return;
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch {
            return;
          }
        }

        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushPendingIce(payload.fromUserId, pc);

        // Đảm bảo transceiver audio negotiated là sendrecv & gắn sẵn mic hiện tại (hoặc null)
        const tx = findAudioTransceiver(pc);
        const localTrack = localStreamRef.current?.getAudioTracks()[0] ?? null;
        if (tx) {
          try {
            tx.direction = 'sendrecv';
          } catch {
            // ignore
          }
          await tx.sender.replaceTrack(localTrack).catch(() => {});
        } else if (localTrack && localStreamRef.current) {
          try {
            pc.addTrack(localTrack, localStreamRef.current);
          } catch {
            // ignore
          }
        }

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', {
          targetUserId: payload.fromUserId,
          sdp: pc.localDescription ?? answer,
        });
        recomputeStatus();
      } catch {
        setVoiceStatus('error');
      }
    };

    const onAnswer = async (payload: { fromUserId: string; sdp: RTCSessionDescriptionInit }) => {
      if (!payload?.fromUserId || payload.fromUserId === currentUserId || !payload.sdp) return;
      const pc = peersRef.current.get(payload.fromUserId);
      if (!pc) return;
      try {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await flushPendingIce(payload.fromUserId, pc);
          recomputeStatus();
        }
      } catch {
        // Ignore out-of-order answers
      }
    };

    const onIce = async (payload: { fromUserId: string; candidate: RTCIceCandidateInit }) => {
      if (!payload?.fromUserId || payload.fromUserId === currentUserId || !payload.candidate) return;
      const pc = peersRef.current.get(payload.fromUserId);
      if (!pc || !pc.remoteDescription) {
        const queue = pendingIceRef.current.get(payload.fromUserId) ?? [];
        if (queue.length < 32) {
          queue.push(payload.candidate);
          pendingIceRef.current.set(payload.fromUserId, queue);
        }
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        // Ignore late ICE candidates
      }
    };

    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice', onIce);

    return () => {
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice', onIce);
      closeAllPeers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, socket, roomCode, currentUserId]);

  // Stable remote ID list so peer sync NEVER re-runs on micLevel ticks
  const remoteIdsKey = participants
    .map((p) => p.id)
    .filter((id) => id !== currentUserId)
    .sort()
    .join(',');

  // Synchronize peer connections with active participants list & local stream
  // @trace: REQ-005, REQ-012
  useEffect(() => {
    if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') return;
    if (!enabled || !socket || !roomCode || !currentUserId) return;

    const remoteIds = new Set(remoteIdsKey ? remoteIdsKey.split(',') : []);

    // Close peers who left the room
    for (const existingPeerId of Array.from(peersRef.current.keys())) {
      if (!remoteIds.has(existingPeerId)) {
        closePeer(existingPeerId);
      }
    }

    // Update tracks on existing peers & initiate deterministic offers (smaller ID offers)
    let cancelled = false;
    const syncPeers = async () => {
      for (const remoteId of remoteIds) {
        if (cancelled) return;
        const alreadyOpen = peersRef.current.has(remoteId);
        const shouldInitiate = !alreadyOpen && currentUserId < remoteId;
        const pc = getOrCreatePeer(remoteId, socket, shouldInitiate);

        await syncLocalTrackOnPeer(pc, remoteId, socket, localStream);

        if (shouldInitiate && !cancelled) {
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            if (cancelled) return;
            await pc.setLocalDescription(offer);
            socket.emit('webrtc:offer', {
              targetUserId: remoteId,
              sdp: pc.localDescription ?? offer,
            });
          } catch {
            // Keep graceful state if a single peer offer fails
          }
        }
      }
      if (!cancelled) recomputeStatus();
    };

    void syncPeers();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, socket, roomCode, currentUserId, remoteIdsKey, localStream]);

  return {
    connectedPeersCount,
    voiceStatus,
    remoteAudioBlocked,
    unlockRemoteAudio,
  };
}
