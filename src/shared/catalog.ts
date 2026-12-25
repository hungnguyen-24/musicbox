import type { CatalogTrack, ReactionEmoji, VirtualBarItem } from './types';

// @trace: REQ-001
export const AVATAR_NEON_COLORS: readonly string[] = [
  '#ec4899', // Neon Pink
  '#22d3ee', // Neon Cyan
  '#a855f7', // Neon Purple
  '#38bdf8', // Electric Sky
  '#f472b6', // Rose Plasma
  '#34d399', // Cyber Mint
] as const;

// @trace: REQ-006
export const ALLOWED_REACTIONS: readonly ReactionEmoji[] = [
  '🔥',
  '👏',
  '🎤',
  '❤️',
  '🎉',
  '🍻',
] as const;

// @trace: REQ-004
export const KARAOKE_CATALOG: readonly CatalogTrack[] = [
  {
    youtubeId: 'hjGa40eUuk0',
    title: 'Bên Trên Tầng Lầu (Karaoke Guitar Beat)',
    artist: 'Tăng Duy Tân',
    genre: 'Remix',
    moods: ['party', 'soi-dong', 'chill', 'club'],
    durationSec: 210,
  },
  {
    youtubeId: 'wQooUtCcmPU',
    title: 'Duyên Phận (Karaoke Tone Nam Nhạc Sống)',
    artist: 'Trọng Hiếu · Bolero',
    genre: 'Bolero',
    moods: ['bolero', 'buon', 'nhau', 'sau'],
    durationSec: 342,
  },
  {
    youtubeId: 'VHjMJeLsI0o',
    title: 'Bật Tình Yêu Lên (MV Lyrics)',
    artist: 'Hòa Minzy x Tăng Duy Tân',
    genre: 'V-Pop',
    moods: ['party', 'love', 'vui', 'soi-dong'],
    durationSec: 225,
  },
  {
    youtubeId: 'LaxkmhiECfM',
    title: 'Bên Trên Tầng Lầu (Official Lyric)',
    artist: 'Tăng Duy Tân',
    genre: 'Remix',
    moods: ['party', 'soi-dong', 'nhay', 'club'],
    durationSec: 212,
  },
  {
    youtubeId: 'GpmOn4RyzZI',
    title: 'Cắt Đôi Nỗi Sầu',
    artist: 'Tăng Duy Tân',
    genre: 'Remix',
    moods: ['party', 'buon', 'soi-dong', 'club'],
    durationSec: 205,
  },
  {
    youtubeId: 'knW7-x7Y7RE',
    title: 'Hãy Trao Cho Anh',
    artist: 'Sơn Tùng M-TP',
    genre: 'V-Pop',
    moods: ['party', 'soi-dong', 'vui', 'nhay'],
    durationSec: 256,
  },
  {
    youtubeId: 'FN7ALfpGxiI',
    title: 'Nơi Này Có Anh',
    artist: 'Sơn Tùng M-TP',
    genre: 'Ballad',
    moods: ['love', 'tinh-yeu', 'ngot-ngao', 'vui'],
    durationSec: 268,
  },
  {
    youtubeId: 'Llw9Q6akRo4',
    title: 'Lạc Trôi',
    artist: 'Sơn Tùng M-TP',
    genre: 'V-Pop',
    moods: ['chill', 'huyen-bi', 'hit'],
    durationSec: 245,
  },
  {
    youtubeId: '30KI5SuECuc',
    title: 'Âm Thầm Bên Em',
    artist: 'Sơn Tùng M-TP',
    genre: 'Ballad',
    moods: ['buon', 'that-tinh', 'tam-trang', 'classic'],
    durationSec: 292,
  },
  {
    youtubeId: 'xypzmu5mMPY',
    title: 'Muộn Rồi Mà Sao Còn',
    artist: 'Sơn Tùng M-TP',
    genre: 'V-Pop',
    moods: ['love', 'chill', 'ngot-ngao', 'khuya'],
    durationSec: 280,
  },
  {
    youtubeId: 'ddaEtFOsFeM',
    title: 'Bài Này Chill Phết',
    artist: 'Đen ft. MIN',
    genre: 'V-Pop',
    moods: ['chill', 'rap', 'tam-trang', 'khuya'],
    durationSec: 275,
  },
  {
    youtubeId: 'Jk38OqdAQxc',
    title: 'Độ Tộc 2 (Official Lyric)',
    artist: 'Masew x Phúc Du x Pháo x Độ Mixi',
    genre: 'Remix',
    moods: ['party', 'rap', 'soi-dong', 'vui'],
    durationSec: 210,
  },
  {
    youtubeId: '2ips2mM7Zqw',
    title: 'BANG BANG BANG',
    artist: 'BIGBANG',
    genre: 'Remix',
    moods: ['party', 'soi-dong', 'nhay', 'club'],
    durationSec: 230,
  },
  {
    youtubeId: 'OPf0YbXqDm0',
    title: 'Uptown Funk',
    artist: 'Mark Ronson ft. Bruno Mars',
    genre: 'US-UK',
    moods: ['party', 'soi-dong', 'vui', 'quoc-te'],
    durationSec: 270,
  },
  {
    youtubeId: 'JGwWNGJdvx8',
    title: 'Shape of You',
    artist: 'Ed Sheeran',
    genre: 'US-UK',
    moods: ['party', 'chill', 'quoc-te', 'vui'],
    durationSec: 234,
  },
  {
    youtubeId: 'YQHsXMglC9A',
    title: 'Hello',
    artist: 'Adele',
    genre: 'US-UK',
    moods: ['buon', 'diva', 'quoc-te', 'tam-trang'],
    durationSec: 295,
  },
  {
    youtubeId: '09R8_2nJtjg',
    title: 'Sugar',
    artist: 'Maroon 5',
    genre: 'US-UK',
    moods: ['love', 'vui', 'party', 'quoc-te'],
    durationSec: 236,
  },
  {
    youtubeId: '4NRXx6U8ABQ',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    genre: 'US-UK',
    moods: ['party', 'club', 'soi-dong', 'quoc-te'],
    durationSec: 203,
  },
] as const;

// @trace: REQ-007
export const VIRTUAL_BAR_MENU: readonly VirtualBarItem[] = [
  {
    id: 'bia-thap',
    name: 'Tháp Bia Neon 3L',
    emoji: '🍺',
    meshKind: 'tower',
    color: '#f59e0b',
    description: 'Mát lạnh phát sáng LED vàng hổ phách cho cả bàn nâng ly.',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa gọi {qty} Tháp Bia Neon 3L cho cả phòng! 🍻',
  },
  {
    id: 'cocktail-cyber',
    name: 'Cocktail Cyberpunk',
    emoji: '🍹',
    meshKind: 'cocktail',
    color: '#22d3ee',
    description: 'Pha chế sắc xanh cyan neon kèm đá khói lung linh.',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa mời {qty} ly Cocktail Cyberpunk mát lạnh! 🍹',
  },
  {
    id: 'dia-trai-cay',
    name: 'Đĩa Trái Cây VIP',
    emoji: '🍇',
    meshKind: 'fruit',
    color: '#34d399',
    description: 'Dưa hấu, nho mẫu đơn và dâu tây giải khát giữ giọng.',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa lên {qty} Đĩa Trái Cây VIP giữ giọng hát hay! 🍇',
  },
  {
    id: 'hoa-hong',
    name: 'Bó Hoa Hồng Neon',
    emoji: '🌹',
    meshKind: 'roses',
    color: '#ec4899',
    description: 'Gửi tặng ca sĩ đang cháy hết mình trên sân khấu.',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa tặng {qty} Bó Hoa Hồng Neon lên sân khấu! 🌹',
  },
  {
    id: 'phao-giay',
    name: 'Pháo Hoa Sân Khấu',
    emoji: '🎆',
    meshKind: 'fireworks',
    color: '#a855f7',
    description: 'Bắn pháo giấy và chớp sáng toàn phòng 3D ngay lập tức!',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa kích hoạt {qty} loạt Pháo Hoa Sân Khấu cực cháy! 🎆',
  },
  {
    id: 'snack-vip',
    name: 'Combo Snack & Khô Gà',
    emoji: '🍿',
    meshKind: 'snack',
    color: '#f472b6',
    description: 'Mồi nhâm nhi xuyên đêm chuẩn không khí KTV thực thụ.',
    priceLabel: 'Miễn phí · VIP',
    toastTemplate: '{user} vừa gọi {qty} Combo Snack & Khô Gà ra bàn VIP! 🍿',
  },
] as const;

/**
 * Chuẩn hóa chuỗi tiếng Việt để tìm kiếm không phân biệt dấu và hoa/thường.
 */
// @trace: REQ-004, REQ-008
export function normalizeVietnamese(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tìm kiếm bài hát trong kho nhạc Karaoke tích hợp sẵn (không phân biệt dấu).
 */
// @trace: REQ-004
export function searchKaraokeCatalog(
  query: string,
  genre?: string
): CatalogTrack[] {
  const normalizedQuery = normalizeVietnamese(query || '');
  const normalizedGenre = genre && genre !== 'Tất cả' ? genre : undefined;

  return KARAOKE_CATALOG.filter((track) => {
    if (normalizedGenre && track.genre !== normalizedGenre) return false;
    if (!normalizedQuery) return true;

    const haystack = normalizeVietnamese(
      `${track.title} ${track.artist} ${track.genre} ${track.moods.join(' ')}`
    );
    return normalizedQuery.split(' ').every((token) => haystack.includes(token));
  });
}

/**
 * Tìm thông tin một món trong menu gọi đồ ảo theo mã itemId.
 */
// @trace: REQ-007
export function findBarItemById(itemId: string): VirtualBarItem | undefined {
  return VIRTUAL_BAR_MENU.find((item) => item.id === itemId);
}
