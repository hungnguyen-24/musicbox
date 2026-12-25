import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowUpToLine,
  Link2,
  ListMusic,
  Music2,
  Plus,
  Search,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { searchKaraokeCatalog } from '../../shared/catalog';
import type { CatalogTrack, KaraokeTrack } from '../../shared/types';
import { parseYouTubeId } from '../../shared/validators';

export interface SongQueuePanelProps {
  currentTrack: KaraokeTrack | null;
  queue: KaraokeTrack[];
  currentUserId: string;
  isHost: boolean;
  onAddTrack: (input: {
    youtubeInput: string;
    title?: string;
    artist?: string;
    genre?: string;
    durationSec?: number;
  }) => Promise<unknown>;
  onRemoveTrack: (trackId: string) => Promise<unknown>;
  onPrioritizeTrack: (trackId: string) => Promise<unknown>;
  onSkipTrack: () => Promise<unknown>;
}

const GENRES = ['Tất cả', 'V-Pop', 'Ballad', 'Bolero', 'Remix', 'US-UK'] as const;

/**
 * Bảng tìm kiếm bài hát, dán link YouTube và quản lý hàng chờ đồng bộ realtime.
 */
// @trace: REQ-004, REQ-010
export function SongQueuePanel({
  currentTrack,
  queue,
  currentUserId,
  isHost,
  onAddTrack,
  onRemoveTrack,
  onPrioritizeTrack,
  onSkipTrack,
}: SongQueuePanelProps) {
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState<string>('Tất cả');
  const [customTitle, setCustomTitle] = useState('');
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  // @trace: REQ-015 — Synchronous per-action guard to eliminate double-click spam
  const busyKeysRef = useRef<Set<string>>(new Set());

  const runGuarded = useCallback(async <T,>(key: string, task: () => Promise<T>): Promise<T | undefined> => {
    if (busyKeysRef.current.has(key)) return undefined;
    busyKeysRef.current.add(key);
    setBusyKeys(new Set(busyKeysRef.current));
    try {
      return await task();
    } finally {
      busyKeysRef.current.delete(key);
      setBusyKeys(new Set(busyKeysRef.current));
    }
  }, []);

  const isBusy = useCallback((key: string) => busyKeys.has(key), [busyKeys]);

  const detectedYouTubeId = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    const res = parseYouTubeId(trimmed);
    return res.ok ? res.value : null;
  }, [query]);

  const filteredCatalog = useMemo(() => {
    if (detectedYouTubeId) return [];
    return searchKaraokeCatalog(query, genre);
  }, [query, genre, detectedYouTubeId]);

  // @trace: REQ-015 — Guarded queue:add from catalog
  const handleAddCatalog = useCallback(
    async (track: CatalogTrack) => {
      await runGuarded(`add:${track.youtubeId}`, () =>
        onAddTrack({
          youtubeInput: track.youtubeId,
          title: track.title,
          artist: track.artist,
          genre: track.genre,
          durationSec: track.durationSec,
        })
      );
    },
    [onAddTrack, runGuarded]
  );

  // @trace: REQ-015 — Guarded queue:add from pasted YouTube link; keep input on server rejection
  const handleAddCustomUrl = useCallback(async () => {
    if (!detectedYouTubeId) return;
    const result = await runGuarded('add:custom', () =>
      onAddTrack({
        youtubeInput: detectedYouTubeId,
        title: customTitle.trim() || undefined,
      })
    );
    if (result === undefined) return;
    if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
      return;
    }
    setQuery('');
    setCustomTitle('');
  }, [customTitle, detectedYouTubeId, onAddTrack, runGuarded]);

  // @trace: REQ-015 — Guarded skip / prioritize / remove actions
  const handleSkip = useCallback(() => {
    void runGuarded('skip', () => onSkipTrack());
  }, [onSkipTrack, runGuarded]);

  const handlePrioritize = useCallback(
    (trackId: string) => {
      void runGuarded(`prioritize:${trackId}`, () => onPrioritizeTrack(trackId));
    },
    [onPrioritizeTrack, runGuarded]
  );

  const handleRemove = useCallback(
    (trackId: string) => {
      void runGuarded(`remove:${trackId}`, () => onRemoveTrack(trackId));
    },
    [onRemoveTrack, runGuarded]
  );

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden">
      {/* Search / Paste YouTube URL */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm bài hát hoặc dán link YouTube..."
            className="w-full rounded-xl border border-white/15 bg-black/50 py-2.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-300/70 focus:border-cyan-400 focus:outline-none"
          />
        </div>

        {detectedYouTubeId ? (
          <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Link2 className="h-3.5 w-3.5" />
              <span>Đã nhận diện YouTube ID: {detectedYouTubeId}</span>
            </div>
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && detectedYouTubeId) {
                  e.preventDefault();
                  void handleAddCustomUrl();
                }
              }}
              placeholder="Đặt tên bài hát (tùy chọn)"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleAddCustomUrl()}
              disabled={isBusy('add:custom')}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {isBusy('add:custom') ? 'Đang thêm...' : 'Thêm link YouTube vào hàng chờ'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {GENRES.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenre(g)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  genre === g
                    ? 'bg-gradient-to-r from-pink-500 to-purple-500 text-white'
                    : 'bg-white/8 text-slate-300 hover:bg-white/15'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Lists */}
      <div className="flex-1 space-y-4 overflow-y-auto pr-1 cyber-scrollbar">
        {/* Now Playing */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-pink-300 uppercase">
            <span className="flex items-center gap-1.5">
              <Music2 className="h-3.5 w-3.5" /> Đang phát
            </span>
            {currentTrack && (
              <button
                type="button"
                disabled={isBusy('skip')}
                onClick={handleSkip}
                className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-pink-500/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <SkipForward className="h-3 w-3" /> {isBusy('skip') ? 'Đang chuyển...' : 'Qua bài'}
              </button>
            )}
          </div>
          {currentTrack ? (
            <div className="rounded-xl border border-pink-500/35 bg-pink-500/10 p-2.5">
              <p className="truncate text-xs font-bold text-white">{currentTrack.title}</p>
              <p className="truncate text-[11px] text-slate-300">
                {currentTrack.artist} · chọn bởi {currentTrack.requestedByName}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-center text-[11px] text-slate-400">
              Chưa có bài nào đang phát. Hãy chọn một bài bên dưới!
            </div>
          )}
        </div>

        {/* Queue */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
            <ListMusic className="h-3.5 w-3.5" /> Hàng chờ ({queue.length})
          </div>
          {queue.length === 0 ? (
            <p className="rounded-xl bg-white/5 px-3 py-2 text-center text-[11px] text-slate-400">
              Hàng chờ đang trống.
            </p>
          ) : (
            <div className="space-y-1.5">
              {queue.map((item, idx) => {
                const canManage = isHost || item.requestedById === currentUserId;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        <span className="mr-1.5 text-cyan-400">#{idx + 1}</span>
                        {item.title}
                      </p>
                      <p className="truncate text-[10px] text-slate-400">
                        {item.artist} · bởi {item.requestedByName}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1">
                        {idx > 0 && (
                          <button
                            type="button"
                            title="Ưu tiên lên đầu"
                            disabled={isBusy(`prioritize:${item.id}`) || isBusy(`remove:${item.id}`)}
                            onClick={() => handlePrioritize(item.id)}
                            className="rounded-lg p-1 text-slate-300 transition hover:bg-cyan-500/20 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <ArrowUpToLine className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Xóa khỏi hàng chờ"
                          disabled={isBusy(`remove:${item.id}`) || isBusy(`prioritize:${item.id}`)}
                          onClick={() => handleRemove(item.id)}
                          className="rounded-lg p-1 text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Built-in Karaoke Catalog */}
        {!detectedYouTubeId && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold tracking-wider text-purple-300 uppercase">
              Kho nhạc Karaoke gợi ý ({filteredCatalog.length})
            </p>
            <div className="space-y-1.5">
              {filteredCatalog.map((track) => (
                <div
                  key={track.youtubeId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-2 transition hover:border-purple-400/40 hover:bg-purple-500/10"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">{track.title}</p>
                    <p className="truncate text-[10px] text-slate-400">
                      {track.artist} · <span className="text-purple-300">{track.genre}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy(`add:${track.youtubeId}`)}
                    onClick={() => void handleAddCatalog(track)}
                    className="shrink-0 rounded-lg bg-gradient-to-r from-pink-500/80 to-purple-500/80 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBusy(`add:${track.youtubeId}`) ? '...' : '+ Chọn'}
                  </button>
                </div>
              ))}
              {filteredCatalog.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  Không tìm thấy bài phù hợp. Bạn có thể dán thẳng link YouTube vào ô tìm kiếm nhé!
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
