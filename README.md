# MusicBox (KTVgo Next) 🎤

**Phòng Karaoke 3D Cyberpunk VIP Lounge trên trình duyệt** — tạo phòng bằng mã 6 ký tự, chia sẻ QR mời bạn bè, hát YouTube đồng bộ thời gian thực trên màn hình LED 3D 16:9, giao tiếp giọng nói WebRTC, chấm điểm giọng hát chuẩn `0–100`, gọi đồ ảo 3D và trò chuyện cùng AI Bartender Bé Vy.

## Tính năng nổi bật

- **Sân khấu 3D Cyberpunk VIP Lounge (Three.js):**
  - Màn hình LED 16:9 chiếu phối cảnh trực tiếp video YouTube (`matrix3d` 60fps), chuyển mượt giữa `Màn hình 3D` / `Rạp hát` / `Thu nhỏ` mà không reload video.
  - Bàn kính VIP phát sáng kèm xô đá & ly neon, ghế sofa nhung chữ U.
  - Model nhân vật 3D đứng cầm mic ngay tại vị trí ghế sofa khi mở mic và ngồi lại khi tắt mic.
- **Đồng bộ phát nhạc 2 chiều thời gian thực (Socket.IO):**
  - Tự động đồng bộ phát / tạm dừng / tua thời gian (`-10s` / `+10s` / kéo thanh tua) giữa tất cả người trong phòng.
- **Vocal Studio & WebRTC Voice Chat:**
  - Mặc định chế độ `Mộc` (zero-DSP) chống rè nhạc, tùy chọn preset `Phòng Thu` / `Sân Khấu` / `KTV Echo`, `Nhạc Hi-Fi` / `Chống vọng`, chọn micro (né Bluetooth Hands-Free rè) và `Monitor` tai nghe.
  - Kết nối thoại WebRTC P2P hai chiều (`sendrecv` + `replaceTrack`).
- **Chấm điểm giọng hát Karaoke `0–100` (`REQ-014`):**
  - Phát hiện cao độ (pitch) thời gian thực bằng normalized autocorrelation, chạy nhẹ ngay ở chế độ `Mộc` mà không đi qua DSP.
  - Đánh giá 4 tiêu chí (**Chuẩn cao độ**, **Giữ nốt ổn định**, **Độ vang & rõ**, **Cảm xúc & nhịp**), xếp hạng `S+` → `D`, tự động reset theo bài và phát bảng điểm đồng bộ + pháo hoa 3D toàn phòng.
- **Gọi đồ ảo 3D & AI Bartender Bé Vy:**
  - Menu đồ uống/pháo hoa ảo hiện trực tiếp trên bàn VIP 3D.
  - Trợ lý AI Bé Vy gợi ý bài hát (chạy local hoặc tùy chọn Gemini API).
- **Bảo mật & sẵn sàng cho di động/5G:**
  - Phiên khách 30 ngày bằng cookie `HttpOnly; Secure; SameSite=Lax` kết hợp dự phòng `x-session-token` và fallback khi tạo phòng trên Safari/Zalo/WebView.
  - Socket.IO `polling -> websocket`, rate limit HTTP & flood guard Socket.IO, PWA Service Worker v2.

## Chạy nhanh (Local)

```bash
npm install
npm test        # Chạy bộ kiểm thử Vitest (6/6 file, 46/46 test)
npm run build   # Build client (Vite) & kiểm tra TypeScript (tsc --noEmit)
npm start       # Khởi chạy server tại http://localhost:3001
```

## Biến môi trường (`.env`)

Xem mẫu tại [`.env.example`](./.env.example):
- `PORT` (mặc định `3001`)
- `NODE_ENV` (`production` / `development`)
- `ALLOWED_ORIGINS` (danh sách origin cho CORS & Socket.IO, phân tách bằng dấu phẩy)
- `GEMINI_API_KEY` (tùy chọn cho AI Bé Vy)
- `YOUTUBE_API_KEY` (tùy chọn mở rộng tìm kiếm YouTube)
- `AI_DAILY_LIMIT` (giới hạn lượt hỏi AI/ngày)

## Triển khai Docker / Cloudflare Tunnel

- **Docker:** `docker compose up --build -d` (dùng [`Dockerfile`](./Dockerfile) và [`docker-compose.yml`](./docker-compose.yml))
- **Cloudflare Quick Tunnel (HTTPS tạm thời trên Windows):** chạy [`deploy-tunnel.ps1`](./deploy-tunnel.ps1)

---

*Built with React 19, Vite, Tailwind CSS, Three.js, Express 5, Socket.IO 4, WebRTC & Vitest.*
