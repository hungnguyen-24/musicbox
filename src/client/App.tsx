import { useEffect, useState } from 'react';
import type { GuestUser, RoomSnapshot } from '../shared/types';
import { LandingGate } from './components/LandingGate';
import { RoomView } from './components/RoomView';

function parseRoomCodeFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{6})\/?$/);
  return match ? match[1].toUpperCase() : null;
}

const SESSION_TOKEN_KEY = 'ktvgo_session_token';

function readStoredSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Root SPA router quản lý phiên khách 30 ngày và điều hướng giữa Trang chủ `/` và `/room/:code`.
 */
// @trace: REQ-001, REQ-002, REQ-010
export default function App() {
  const [user, setUser] = useState<GuestUser | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(() =>
    parseRoomCodeFromPath()
  );
  const [initialSnapshot, setInitialSnapshot] = useState<RoomSnapshot | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const storedToken = readStoredSessionToken();
    const headers: Record<string, string> = {};
    if (storedToken) {
      headers['x-session-token'] = storedToken;
    }

    fetch('/api/auth/me', { credentials: 'same-origin', headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.ok && data.user) {
          setUser(data.user);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAuthLoaded(true);
      });

    const onPopState = () => {
      setActiveRoomCode(parseRoomCodeFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      active = false;
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const handleEnterRoom = (
    roomCode: string,
    guestUser: GuestUser,
    snapshot?: RoomSnapshot
  ) => {
    setUser(guestUser);
    setInitialSnapshot(snapshot ?? null);
    setActiveRoomCode(roomCode);
    window.history.pushState({}, '', `/room/${roomCode}`);
  };

  const handleExitRoom = () => {
    setInitialSnapshot(null);
    setActiveRoomCode(null);
    window.history.pushState({}, '', '/');
  };

  if (!authLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090514] text-cyan-300">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <span className="h-3 w-3 animate-ping rounded-full bg-pink-500" />
          Đang khởi động sân khấu 3D KTVgo Next...
        </div>
      </div>
    );
  }

  if (activeRoomCode && user) {
    return (
      <RoomView
        roomCode={activeRoomCode}
        user={user}
        initialSnapshot={initialSnapshot}
        onExit={handleExitRoom}
      />
    );
  }

  return (
    <LandingGate
      initialUser={user}
      initialRoomCode={activeRoomCode ?? ''}
      onEnterRoom={handleEnterRoom}
    />
  );
}
