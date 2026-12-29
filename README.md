# Film Streaming — Private VoD Platform

> **Nền tảng phát Video VoD nội bộ & Rạp chiếu phim trực tuyến chất lượng cao**  
> Kiến trúc kết hợp: **Vercel** (Frontend SPA CDN) + **Supabase** (PostgreSQL BaaS & RLS) + **Oracle Cloud** (Nginx MP4 Streaming VPS).  
> Giao diện chuẩn phong cách YouTube hiện đại, không quảng cáo, tối ưu chi phí vận hành với gói Always Free.

---

## 1. Tổng quan Kiến trúc Hệ thống (System Architecture)

Dự án được thiết kế chuyên biệt để phục vụ nhu cầu lưu trữ và trình chiếu các bộ phim, video sự kiện, teambuilding, workshop và tư liệu nội bộ với chất lượng cao nhất, trải nghiệm tua nhanh không độ trễ (**Zero-Lag Scrubbing**), tốc độ mở trang chủ tức thì (**Zero-Bloat Query**) và bảo mật riêng tư (**Anti-SEO**).

### 🌟 Mô hình 3 Trụ cột (Trio Architecture):

```text
 ┌────────────────────────────────────────────────────────────────────────┐
 │                        NGƯỜI DÙNG / TRÌNH DUYỆT                        │
 └──────────────┬──────────────────────────┬──────────────────────────────┘
                │                          │
        1. Tải Web App & UI        3. Direct MP4 Streaming
            (HTML / JS / CSS)           (HTTP 206 Partial Content)
                │                          │
                ▼                          ▼
     ┌──────────────────────┐   ┌────────────────────────────────┐
     │        VERCEL        │   │       ORACLE CLOUD (OCI)       │
     │  Frontend Hosting    │   │      Media Streaming VPS       │
     │  - React 19 + Vite 8 │   │  - Nginx ngx_http_mp4_module   │
     │  - Tailwind CSS v4   │   │  - Range 206 Seeking tức thì   │
     │  - vercel.json SPA   │   │  - Hỗ trợ PUT upload trực tiếp │
     │  - Anti-SEO Headers  │   │  - Phụ đề .vtt/.srt & Ảnh bìa  │
     │  - Global Edge CDN   │   │  - Chứng chỉ SSL Let's Encrypt │
     └──────────┬───────────┘   └────────────────────────────────┘
                │
        2. Query / Sync Data
          (REST / Realtime)
                │
                ▼
     ┌────────────────────────────────────┐
     │              SUPABASE              │
     │        Database (PostgreSQL)       │
     │  - Bảng public.videos (Soft Delete)│
     │  - Bảng public.topics (Taxonomy)   │
     │  - Bảng public.favorites           │
     │  - Bảng public.watch_history       │
     │  - Row Level Security (RLS)        │
     │  - GIN Index tags & B-Tree Indexes │
     └────────────────────────────────────┘
```

### 📊 Bảng phân tích chi tiết các thành phần:

| Thành phần | Công nghệ / Nền tảng | Trách nhiệm và Cơ chế hoạt động |
| :--- | :--- | :--- |
| **Frontend** | **Vercel** + React 19 + Vite 8 + Tailwind CSS v4 | Phục vụ mã nguồn giao diện SPA, xử lý routing động theo URL Slug (`/?v=...`, `/tags/:slug`, `/favorites`, `/history`, `/settings/admin`), áp dụng các tiêu đề bảo mật Anti-SEO (`noindex, nofollow`). |
| **Database** | **Supabase** (PostgreSQL 15+) | Lưu trữ metadata video, danh mục chủ đề phân loại, danh sách video yêu thích và lịch sử xem từng phiên. Hỗ trợ cơ chế xóa tạm (Soft Delete 30 ngày) và đa phụ đề JSONB. |
| **Media Server** | **Oracle Cloud Infrastructure (OCI)** | Máy chủ VPS Compute (Ubuntu/Oracle Linux) chạy Nginx được biên dịch kèm module `ngx_http_mp4_module`, hỗ trợ HTTP Range Requests (mã phản hồi 206) giúp tua phim đến bất kỳ giây nào mà không cần tải toàn bộ file. |

---

## 2. Cấu trúc Thư mục Dự án (Project Directory Structure)

```text
film-streaming-vmh/
├── .env.example                     # Mẫu khai báo các biến môi trường cho Local và Vercel
├── .gitignore                       # Cấu hình bỏ qua file rác, build artifacts và file nhạy cảm
├── bun.lock                         # Lockfile Bun (dành cho môi trường dùng Bun)
├── index.html                       # Khung HTML gốc với thẻ meta Anti-SEO và icon thương hiệu
├── metadata.json                    # Metadata ứng dụng (tên, mô tả, quyền hạn)
├── next.config.mjs                  # Cấu hình tương thích Next.js App Router & Anti-SEO headers
├── package.json                     # Quản lý dependencies (React 19, ArtPlayer, Tailwind v4, Supabase)
├── package-lock.json                # Lockfile NPM chuẩn hoá phiên bản các gói cài đặt
├── tsconfig.json                    # Cấu hình trình biên dịch TypeScript
├── vercel.json                      # Cấu hình rewrite SPA và tiêu đề HTTP bảo mật trên Vercel
├── vite.config.ts                   # Cấu hình Vite 8, Tailwind v4, đường dẫn alias và Anti-SEO headers
│
├── app/                             # Tương thích Next.js App Router (Dual-mode)
│   ├── layout.tsx                   # Root layout định nghĩa phông nền, metadata và ngôn ngữ tiếng Việt
│   └── page.tsx                     # Route chính chuyển hướng hiển thị App component
│
├── api/
│   └── keepalive.ts                 # Vercel Serverless Endpoint giữ Supabase Free Tier không bị đóng băng
├── nginx/
│   └── oracle-cloud-vod.conf        # Cấu hình Nginx Oracle VPS (MP4 Range 206 + auth_request bảo mật PUT/DELETE & /media-api/)
│
├── vps/
│   └── media-processor/             # Dịch vụ chuyển đổi MKV -> MP4 (Node.js thuần + ffmpeg/ffprobe)
│       ├── server.mjs               # Daemon chạy 127.0.0.1:4100 (inspect track, convert, extract .vtt, thumbnail)
│       ├── film-media-processor.service # Systemd unit tự chạy nền 24/7
│       └── install.sh               # Script cài đặt chuẩn hóa trên Ubuntu VPS
│
├── public/
│   └── robots.txt                   # Chặn toàn bộ web crawler và robot tìm kiếm (Disallow: /)
│
├── supabase/
│   ├── schema.sql                   # Toàn bộ script SQL: Khởi tạo bảng, Auth RBAC RLS, RPC, Indexes
│   └── auth_migration.sql           # Script Migration nâng cấp Auth (Username/Password) & VPS Guard cho DB đã có sẵn
│
└── src/
    ├── main.tsx                     # Điểm khởi chạy React 19 root
    ├── App.tsx                      # Điều phối state toàn cục, routing URL Slug và đồng bộ Supabase
    ├── index.css                    # Toàn bộ styles Tailwind v4, bảng màu Pastel, hiệu ứng ArtPlayer
    │
    ├── assets/
    │   └── images/                  # Ảnh bìa thumbnail mặc định dự phòng chất lượng cao
    │
    ├── components/
    │   ├── player/
    │   │   └── CustomArtPlayer.tsx  # Trình phát ArtPlayer 5.4.0: Khóa màn hình, cử chỉ vuốt, Zero-lag, Đa phụ đề
    │   │
    │   ├── settings/
    │   │   └── SettingsPage.tsx     # Trang Cài đặt Hệ thống độc lập với hệ thống sub-slugs (/general, /theme, /admin)
    │   │
    │   ├── themes/
    │   │   ├── canva/               # Bộ giao diện Canva Design (CanvaThemeHome, CanvaThemeEditor, Filmstrip, Toolbar...)
    │   │   └── powerpoint/          # Bộ giao diện Microsoft PowerPoint (PowerPointThemeHome, Editor, Ribbon, Thumbnails...)
    │   │
    │   └── ui/
    │       ├── AdminDevPortal.tsx   # Trang Quản trị Kỹ thuật: Đăng nhập Username/Password, Đổi/Quên MK, Upload MP4/MKV có JWT
    │       ├── CategoryPicker.tsx   # Dropdown tìm kiếm, chọn & tạo nhanh phân loại hỗ trợ kho phim lớn
    │       ├── Header.tsx           # Thanh điều hướng phía trên (Logo thương hiệu, Tìm kiếm mở rộng)
    │       ├── HomeBentoGrid.tsx    # Lưới video Bento Grid (Xem thêm 24 phim/đợt, popover phân loại, cuộn ngang)
    │       ├── MkvConvertPanel.tsx  # Giao diện chọn audio đa ngôn ngữ, phụ đề nhúng & tiến trình chuyển đổi MKV -> MP4
    │       ├── MobileBottomNav.tsx  # Thanh điều hướng đáy màn hình tối ưu cho Smartphone
    │       ├── PlaylistSidebar.tsx  # Danh sách phát video liên quan (Up-Next) chuẩn YouTube
    │       ├── ThemeSwitch.tsx      # Nút chuyển Sáng/Tối Mặt trăng / Mặt trời xoay 360 độ
    │       ├── TopicManagerModal.tsx# Modal thêm/xóa danh mục chủ đề không làm mất video
    │       ├── VideoDetails.tsx     # Chi tiết phim, mô tả thu phóng mượt, bookmark khoảnh khắc
    │       └── YouTubeSidebar.tsx   # Menu Sidebar (lọc nhanh chủ đề, xem thêm/thu gọn, cuộn độc lập)
    │
    ├── data/
    │   └── mockVideos.ts            # Dữ liệu video mẫu kèm phụ đề test khi chạy không cần Supabase
    │
    ├── lib/
    │   ├── auth.ts                  # Xác thực Username/Password qua Supabase Auth, Đổi MK, Quên MK qua Email & JWT
    │   ├── mediaProcessor.ts        # Client API giao tiếp /media-api/ trên VPS (inspect, convert, polling, cancel)
    │   ├── progress.ts              # Quản lý tiến độ xem phim, lưu trữ LocalStorage, bookmark mốc giờ
    │   ├── supabase.ts              # Data Access Layer: CRUD Videos, Topics, Favorites, Watch History, Tối ưu API
    │   └── topics.ts                # Quản lý danh mục chủ đề dự phòng trên LocalStorage
    │
    └── types/
        ├── next-shim.d.ts           # Type shims hỗ trợ môi trường lai giữa Next.js và Vite
        └── video.ts                 # Khai báo TypeScript types: Video, SubtitleTrack, VideoProgress,...
```

---

## 3. Các Tính Năng Nổi Bật Đã Được Tinh Chỉnh

### 1. Kiến Trúc Truy Vấn API Tối Ưu Hóa Siêu Tốc (Zero-Bloat Query)
* **Khắc phục triệt để tình trạng tải chậm trang chủ:**
  * **Trước đây:** API `fetchVideos()` tải toàn bộ các trường bao gồm `description` và `subtitle_url` (vốn chứa hàng ngàn dòng phụ đề tiếng Việt mã hóa Data URI nặng hàng megabytes), khiến kích thước phản hồi lên tới **2.74 MB** và mất đến **2.8 phút** để tải xong.
  * **Giải pháp tối ưu hóa phân tầng:**
    1. **Truy vấn danh sách Trang chủ tinh gọn (`fetchVideos`):** Chỉ lấy đúng các trường phục vụ hiển thị thẻ phim và danh mục: `id, title, thumbnail_url, duration, event_date, tags, sort_order, deleted_at, created_at, updated_at`. Payload giảm **99% (từ 2.74 MB xuống còn ~15 - 25 KB)**, trang chủ mở lên trong **dưới 100ms**!
    2. **Tải ngầm chạy nền (`fetchBackgroundVideoDetails`):** Tận dụng thời gian rảnh của trình duyệt (`requestIdleCallback`) để nạp ngầm `description` và `video_url` sau khi giao diện trang chủ đã sẵn sàng.
    3. **Tải chi tiết tức thì khi xem phim (`fetchVideoDetails`):** Truy vấn đúng **duy nhất 1 bản ghi** theo ID chỉ trong **30 - 50ms**, video bắt đầu phát ngay lập tức.
    4. **Tải trước tập tiếp theo (Series Prefetching):** Khi đang xem Tập 1, hệ thống tự động tải ngầm trước thông tin Tập 2, giúp chuyển tập kế tiếp mượt mà trong **0ms**.
    5. **Bộ nhớ đệm Stale-While-Revalidate:** Lưu danh sách phim tinh gọn vào `localStorage` (`film_videos_cache_v2`), mở trang web lên là có phim xem ngay tức khắc mà không bị màn hình trắng hay chờ đợi.
    6. **Chống gọi trùng lặp API (In-Flight Request Deduplication):** Gộp các request đồng thời qua `dedupeRequest()` và đồng bộ auth/yêu thích/lịch sử 1 lần cho mỗi phiên để giảm tải tối đa cho Supabase Free Tier.

---

### 2. Trình phát Video Đẳng Cấp (ArtPlayer.js 5.4.0 Custom)
* **Tua nhanh đồng bộ tức thì (Zero-Lag Scrubbing):**
  * Nút tua lùi 10s / tua tới 10s và phím tắt (`←`, `→`, `J`, `L`) sử dụng cơ chế cộng dồn thời gian và cập nhật trực tiếp DOM của vạch đỏ (`.art-progress-played`), chấm tròn (`.art-progress-indicator`) và đồng hồ thời gian.
  * Tích hợp cơ chế **Debounce seek (150ms)** giúp người dùng kéo thanh tiến trình hoặc bấm liên tục mà không làm đơ giật luồng video.
* **Touch & Gesture Engine tối ưu cho Mobile:**
  * **Chạm 1 lần vào video:** Hiện/ẩn thanh điều khiển và bộ nút trung tâm trong đúng 2.2 giây rồi tự động mờ đi.
  * **Chạm đúp (Double-tap) thông minh:**
    * Chạm đúp bên trái màn hình: Tua lùi 10 giây kèm hiệu ứng sóng nước (Ripple) và nhãn `-10s`.
    * Chạm đúp bên phải màn hình: Tua tới 10 giây kèm hiệu ứng sóng nước và nhãn `+10s`.
    * Chạm đúp ở giữa màn hình: Bật / Thoát toàn màn hình.
  * **Cử chỉ vuốt dọc (Vertical Swipe Gesture):**
    * Vuốt nửa bên trái: Tăng / giảm **Độ sáng** (50% - 200%) với bảng thông số HUD hiển thị ở tâm màn hình.
    * Vuốt nửa bên phải: Tăng / giảm **Âm lượng** (0% - 100%) kèm biểu tượng HUD động.
    * *Đặc biệt:* Chỉ kích hoạt thao tác vuốt khi thanh điều khiển đang ẩn, loại bỏ hoàn toàn tình trạng vô tình chạm nhầm nút bấm.
* **Cơ chế Khóa Màn Hình (Screen Lock Action):**
  * Nút ổ khóa nổi ở góc trên bên phải. Khi bật khóa (`art-is-locked`), toàn bộ thanh điều khiển, nút bấm và thao tác chạm sẽ bị chặn hoàn toàn nhưng **video vẫn tiếp tục phát mượt mà**. Chạm vào màn hình sẽ làm nhấp nháy nút mở khóa để báo hiệu.
* **Bộ nút điều khiển trung tâm (YouTube Center Controls):**
  * Gồm 3 nút nổi bật: **Tập trước đó (Prev)**, **Phát/Tạm dừng to tròn (Play/Pause)** và **Tập kế tiếp (Next)**. Tự động mờ đi sau 2 giây khi phim đang chiếu.
* **Quản lý Đa Phụ Đề Động (Dynamic Multi-Track Subtitles):**
  * Hỗ trợ đồng thời cả file `.vtt`, `.srt` và chuỗi mã hóa `data:text/...;charset=utf-8,...`.
  * **Nạp phụ đề động thời gian thực:** Khi phụ đề được tải về sau khi khởi tạo player, hệ thống tự động gọi `art.subtitle.switch` để áp dụng phụ đề ngay lập tức mà không làm gián đoạn hay tải lại luồng phát video.
  * **Menu Cài đặt phụ đề đa ngôn ngữ:** Hiển thị đầy đủ danh sách tất cả các ngôn ngữ phụ đề có sẵn (Tiếng Việt, English,...) để người xem chuyển đổi linh hoạt.
  * Hỗ trợ đầy đủ các thẻ định dạng văn bản trong phụ đề: `<i>in nghiêng</i>`, `<b>in đậm</b>`, `<u>gạch chân</u>`.
  * Nút phụ đề 1-click ở thanh điều khiển dưới cập nhật tooltip và trạng thái động theo thời gian thực.
* **Bộ điều khiển toàn diện:**
  * **Độ sáng (Brightness):** Tùy chỉnh từ 50% đến 200% ngay trong menu Cài đặt (rất hữu ích với các cảnh quay ban đêm).
  * **Tốc độ phát (Playback Rate):** Hỗ trợ đầy đủ từ 0.5x, 0.75x, 1x, 1.25x, 1.5x đến 2x.
  * **Toàn màn hình kép (Dual Fullscreen):** Tự động phát hiện và chuyển đổi linh hoạt giữa Native Fullscreen và Web Fullscreen (`100vw x 100vh`) giúp khắc phục triệt để hạn chế khi nhúng trong iframe.
  * **Hình trong nền (Picture-in-Picture):** Tách video ra góc màn hình để vừa xem vừa làm việc khác.
  * **Khôi phục phiên xem:** Tự động lưu tiến độ vào database / LocalStorage; hiển thị banner nổi *"Tiếp tục xem từ mm:ss"* khi quay lại.
  * **Spinner nạp luồng phát mượt mà:** Hiển thị vòng xoay trạng thái tinh tế khi mạng chậm đang nạp `video_url`.

---

### 3. Trải nghiệm Đa Giao Diện (Multi-Theme System) & Phát Phim Liền Mạch
* **Hệ thống 3 Giao diện hiển thị độc quyền (3 Display Themes):**
  1. **📺 Mặc định (YouTube Style):**
     * Giao diện nguyên bản quen thuộc với lưới Bento Grid, Up-Next sidebar và thanh trượt YouTube Drawer.
  2. **🎨 Canva Design (Thiết kế & Giảng dạy trực quan):**
     * Dựa trên bộ mockup Canva với dải màu gradient tím-xanh (`#00c4cc` -> `#7d2ae8`), thanh công cụ CanvaToolbar, sidebar công cụ bên trái.
     * **Trang chủ Canva (`CanvaThemeHome`):** Hero banner rực rỡ "Hôm nay bạn muốn thưởng thức phim gì?", thanh tìm kiếm bo tròn, các thẻ phim phong cách thiết kế Canva.
     * **Khung chiếu phim (`CanvaThemeEditor`):** Khung Player (`CustomArtPlayer`) được đặt nằm gọn bên trong Slide Canvas 16:9 với tính năng thu phóng (Zoom 40% - 120%). Danh sách các slide ở thanh Filmstrip chân trang chính là chuỗi các tập phim thuộc cùng phân loại! Bấm vào bất kỳ slide nào để chuyển tập tức thì.
  3. **📊 Microsoft PowerPoint (Trình chiếu Web Office 365):**
     * Dựa trên bộ mockup PowerPoint Web với thanh tiêu đề đỏ/cam (`#D83B01`), dải lệnh Ribbon (Home, Slide Show, View) và thanh trạng thái StatusBar.
     * **Trang chủ PowerPoint (`PowerPointThemeHome`):** Giao diện Backstage View chuyên nghiệp, danh mục bài trình chiếu/phim bộ, bảng danh sách các tập phim gần đây.
     * **Khung chiếu phim (`PowerPointThemeEditor`):** Khung Player nằm vừa vặn bên trong Slide Canvas 16:9. Cột SlideThumbnails bên trái hiển thị danh sách các tập phim trong bộ (Tập 1, Tập 2...). Phía dưới là ngăn Slide Notes chứa mô tả chi tiết phim và các mốc khoảnh khắc bookmark.
* **Trang Cài Đặt Hệ Thống Chuyên Dụng (`SettingsPage` với URL Slugs):**
  * Không sử dụng popup tạm thời, Cài đặt được xây dựng thành **một trang độc lập toàn màn hình** với hệ thống đường dẫn con (Sub-slugs) rõ ràng:
    * `/settings/general`: Cài đặt chung, chuyển đổi chế độ màu Sáng/Tối, dọn dẹp bộ nhớ đệm LocalStorage, thông tin phiên bản.
    * `/settings/theme`: Trung tâm lựa chọn và kích hoạt 3 giao diện hiển thị (Mặc định, Canva, PowerPoint) kèm danh sách tính năng và thẻ preview.
    * `/settings/admin`: Admin Dev Portal (quản trị phim, nạp video lên VPS, xóa tạm, hard delete, quản lý phân loại và sắp xếp tập phim).
  * Hỗ trợ chuyển hướng tự động từ `/admin` sang `/settings/admin`.
  * Tích hợp **Lớp phủ mờ chuyển cảnh (Blur Transition Layer)** khi đổi theme giúp trải nghiệm mượt mà, không giật màn hình.
  * Lưu trữ trạng thái theme vào `localStorage` (`film_ui_theme_v1`).
* **Danh sách phát theo Phân Loại độc quyền (Seamless Series Playlist):**
  * Khi bấm xem một bộ phim, cột Danh sách phát bên phải sẽ **tự động tải toàn bộ các tập phim thuộc cùng Phân Loại** với phim đó (Ví dụ: xem *Harry Potter 1* thì danh sách bên phải tự gom đủ trọn bộ *Harry Potter 1, 2, 3... 8* theo đúng thứ tự).
  * Bộ nút điều khiển trung tâm và phím tắt của player cho phép chuyển tập trước / tập kế tiếp mượt mà; khi kết thúc một tập phim, hệ thống sẽ **tự động chuyển sang tập tiếp theo**.
  * Tích hợp nút rõ ràng *"← Về trang chủ"* để người xem thuận tiện quay lại trang chủ chọn bộ phim khác.
* **Hệ thống Routing chuẩn mực:**
  * Đồng bộ URL mượt mà bằng History API: `/?v=[video_id]` (xem video), `/tags/[slug]` (lọc theo danh mục), `/favorites` (danh sách yêu thích), `/history` (lịch sử xem), `/admin` (quản trị kỹ thuật).
* **Bento Grid, Skeleton Loading & Tối ưu Quy Mô Lớn:**
  * Trang chủ hiển thị dạng lưới Bento Grid hiện đại kèm khung xương tải trang (Skeleton); hỗ trợ hiển thị theo đợt (**Xem thêm**) ở cả 3 giao diện (YouTube, Canva, PowerPoint) để DOM luôn nhẹ khi kho phim tăng lớn.
  * Thanh lọc phân loại có nút cuộn trái/phải, **popover tìm kiếm nhanh tất cả phân loại**, cắt gọn tên dài và Sidebar có ô lọc chủ đề + nút **Xem thêm / Thu gọn** tránh vỡ bố cục khi có hàng chục/hàng trăm phân loại.
* **Lịch sử xem chi tiết (Detailed Watch History):**
  * Mỗi lần xem lại video được lưu thành một bản ghi độc lập kèm mốc thời gian chi tiết (không bị ghi đè, gộp phiên). Cho phép xóa từng mục hoặc xóa toàn bộ lịch sử.
* **Hộp thông tin mô tả thu phóng mượt mà (Expandable Description):**
  * Tích hợp lớp phủ mờ gradient nhẹ nhàng (`from-transparent to-surface`). Bấm vào bất kỳ đâu trên hộp để mở rộng hoặc thu gọn.
  * Tự động nhận diện các mốc thời gian trong mô tả (Ví dụ: `01:25 - Khởi động`) thành nút bấm chuyển nhanh đến đoạn video tương ứng.
* **Đánh dấu khoảnh khắc yêu thích (Timestamp Moment Bookmarks):**
  * Cho phép người xem lưu lại các khoảnh khắc đáng nhớ ngay tại giây đang phát kèm ghi chú cá nhân, hỗ trợ tua lại nhanh chỉ với 1 click.
* **Công tắc Theme Sáng / Tối độc quyền (ThemeSwitch):**
  * Biểu tượng Mặt trời (`Sun`) và Mặt trăng (`Moon`) với hiệu ứng xoay 360 độ và phóng to thu nhỏ mượt mà.
* **Điều hướng thông minh:**
  * Desktop: Sidebar thu gọn 72px hoặc mở rộng 256px với danh mục phân loại rõ ràng.
  * Mobile: Drawer trượt tràn viền và thanh điều hướng đáy màn hình (Mobile Bottom Nav).

---

### 4. Trang Quản trị Kỹ thuật (Admin Dev Portal)
* **Xác thực Username + Password qua Supabase Auth (Không hardcode ở FE):**
  * Loại bỏ hoàn toàn mã PIN hardcode ở Frontend. Quản trị viên đăng nhập bằng **Username** (hoặc Email) + **Mật khẩu** (có icon con mắt xem/ẩn mật khẩu).
  * Tài khoản được quản lý trực tiếp trong **Supabase Auth** kết hợp bảng `public.admin_users(email, username)` và Row Level Security (RLS) trên bảng `videos` và `topics`.
  * **Đổi mật khẩu trực tiếp:** Xác minh mật khẩu cũ trước khi cập nhật mật khẩu mới ngay trong Admin Portal.
  * **Quên mật khẩu qua Email cấu hình:** Bấm *"Quên mật khẩu?"* → nhập Username → Supabase tự động gửi liên kết đặt lại mật khẩu 1 lần về hộp thư email đã cấu hình; bấm vào link sẽ mở thẳng giao diện *"Đặt Lại Mật Khẩu Mới"*.
  * **Bảo mật Upload/Delete lên Oracle Cloud VPS:** Trình duyệt tự động đính kèm header `Authorization: Bearer <Supabase JWT>` vào các lệnh `PUT` / `DELETE`, máy chủ Nginx trên VPS xác thực quyền Admin qua `auth_request` trước khi ghi hoặc xóa file vật lý.
* **Tải phim trực tiếp lên Oracle Cloud VPS (Direct HTTP PUT) & Chuyển đổi MKV → MP4:**
  * Hỗ trợ chọn video **`.mp4` hoặc `.mkv`** trực tiếp từ máy tính; trình duyệt gửi lệnh HTTP PUT kèm Admin JWT thẳng lên máy chủ Nginx trên Oracle VPS.
  * Hiển thị thanh tiến trình phần trăm (%), tốc độ truyền tải thực tế (MB/s) và dung lượng đã gửi.
  * Với file **`.mkv`**, dịch vụ `film-media-processor` trên VPS tự động chạy `ffprobe` để liệt kê codec video, **audio đa ngôn ngữ** (`EAC3`, `AC3`, `DTS`, `AAC`...) và **phụ đề nhúng** (`SRT`, `ASS`, `WebVTT` → tách sang file `.vtt` rời).
  * Hỗ trợ 3 chế độ xử lý hình ảnh: **Tự động**, **Remux siêu nhanh (copy, gắn `-tag:v hvc1` cho HEVC/x265)** và **Chuyển mã H.264 `yuv420p`**. Luôn thêm `-movflags +faststart` và cho phép tự động xóa file `.mkv` gốc sau khi chuyển xong.
  * **Tự động quay về danh sách phim:** Sau khi upload hoàn tất và đăng phim thành công, hệ thống tự động làm sạch form và quay trở lại tab Danh Sách Phim.
* **Thuật toán trích xuất ảnh bìa thông minh (Chống màn hình đen):**
  * Thay vì lấy 1 giây đầu tiên (vốn hầu hết là màn hình đen mờ intro của phim), hệ thống tự động tìm kiếm và lấy mẫu độ sáng (Luma Brightness Sampling) ở các mốc thời gian từ 20s, 35s, 50s, 75s... để trích xuất khung hình sáng và sắc nét nhất.
  * Tối ưu hóa kích thước ảnh bìa về chuẩn **480x270 JPEG 0.65** siêu nhẹ (~8KB - 12KB) giúp giảm 96% dung lượng cơ sở dữ liệu.
  * Tích hợp nút `🔄 Đổi khung hình (+25s)` cho phép admin thử ngay một khoảnh khắc khác, cùng nút `🖼️ Tải ảnh từ máy` nếu muốn dùng ảnh bìa thiết kế riêng.
* **Cấu hình 1 Phân Loại duy nhất cho mỗi phim & Bộ lọc quy mô lớn:**
  * Thay vì gắn nhiều tags rời rạc, mỗi bộ phim được chỉ định **chính xác 1 Phân Loại** (như *Harry Potter*, *Stranger Things Mùa 5*, *Chúa Tể Những Chiếc Nhẫn*...).
  * Form Thêm/Sửa phim dùng **`CategoryPicker`** (dropdown có ô tìm kiếm, hiển thị số phim và tạo mới tại chỗ); Tab Danh Sách Phim có thêm dropdown **Lọc theo phân loại**.
* **Quản lý Phân Loại & Sắp xếp thứ tự phim bằng Kéo Thả (Drag and Drop):**
  * Chuyển toàn bộ quyền cấu hình phân loại về tab quản trị chuyên dụng của Admin (không xuất hiện ở sidebar người dùng thông thường).
  * Bổ sung **ô tìm nhanh phân loại** và khung cuộn cố định (`max-h-[340px]` cho danh sách phân loại, `max-h-[520px]` cho danh sách tập kéo thả) giúp giao diện luôn gọn khi số lượng phim/phân loại lớn.
  * Cho phép chọn bất kỳ phân loại nào và **kéo thả trực tiếp (HTML5 Drag & Drop)** hoặc dùng nút mũi tên `↑` / `↓` để sắp xếp các tập phim từ trên xuống dưới (Tập 1 → Tập cuối).
  * Tích hợp nút *"Sắp xếp tự động: Cũ nhất → Mới nhất"* theo ngày phát hành.
  * Lưu thứ tự phim (`sort_order`) trực tiếp vào cơ sở dữ liệu Supabase.
* **Quản trị Đa Phụ Đề Hoàn Chỉnh (Subtitle Tracks Manager):**
  * Cho phép nạp nhiều file phụ đề khác nhau (Tiếng Việt, English,...), tự động đọc file `.srt`/`.vtt` từ máy tính thành Data URI an toàn.
  * Bảng danh sách phim tự động hiển thị chính xác số lượng phụ đề hiện có của từng bộ phim (`X phụ đề`).
  * Khi mở form Sửa phim, toàn bộ danh sách phụ đề đa ngôn ngữ được nạp đầy đủ 100%.
* **Xóa vĩnh viễn (Hard Delete) đồng bộ VPS & Supabase:**
  * Cơ chế Hard Delete xóa sạch bản ghi trong database Supabase, đồng thời gửi lệnh HTTP `DELETE` qua WebDAV lên máy chủ Nginx Oracle VPS để giải phóng dung lượng đĩa cứng thực tế.
* **Thùng rác & Xóa tạm (Soft Delete 30 ngày):**
  * Video bị xóa tạm được lưu trong tab Thùng rác 30 ngày với đầy đủ nút Khôi phục (Restore).

---

### 5. Tiêu Chuẩn Bảo Mật & Anti-SEO Tuyệt Đối
Nền tảng được thiết lập chặn mọi công cụ thu thập dữ liệu (Google, Bing, Yandex, Baidu) ở tất cả các tầng:
1. **Tầng Mã nguồn HTML (`index.html`):** Khai báo `<meta name="robots" content="noindex, nofollow, nocache, noarchive, nosnippet" />`.
2. **Tầng File Crawl (`public/robots.txt`):** Thiết lập `User-agent: *` và `Disallow: /`.
3. **Tầng Edge Hosting (`vercel.json`):** Gắn HTTP Response Header `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` trên mọi route.
4. **Tầng Máy chủ Media (`nginx/oracle-cloud-vod.conf`):** Nginx trên Oracle VPS cũng trả về `X-Robots-Tag` chặn index toàn bộ file video, phụ đề và ảnh bìa.

---

## 4. Hướng dẫn Cài đặt & Triển khai Chi tiết

### Bước 1: Cấu hình Máy chủ Streaming trên Oracle Cloud (OCI VPS)

Oracle Cloud cung cấp gói **Always Free** cực kỳ hào phóng (Compute VM.Standard.A1.Flex với 4 OCPU, 24GB RAM hoặc AMD Micro) cùng **10TB băng thông truyền tải miễn phí mỗi tháng**. Đây là giải pháp hoàn hảo để làm máy chủ VOD.

#### 1.1. Mở cổng trên Oracle Cloud Dashboard (VCN Ingress Rules)
1. Truy cập **OCI Console** -> **Networking** -> **Virtual Cloud Networks**.
2. Chọn VCN của bạn -> **Security Lists** -> **Default Security List for...**.
3. Bấm **Add Ingress Rules**:
   * **Source CIDR:** `0.0.0.0/0`
   * **IP Protocol:** `TCP`
   * **Destination Port Range:** `80,443`

#### 1.2. Mở tường lửa trên máy chủ VPS (Ubuntu / Oracle Linux)
Kết nối SSH vào VPS OCI và chạy các lệnh sau:
```bash
# Đối với Ubuntu:
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Hoặc nếu dùng ufw:
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw reload
```

#### 1.3. Cài đặt Nginx & cấu hình thư mục lưu trữ media
```bash
# Cài đặt Nginx và Certbot Let's Encrypt
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx

# Tạo cấu trúc thư mục chứa video, phụ đề và ảnh bìa
sudo mkdir -p /var/www/filmstreaming/{videos,subtitles,thumbnails}
sudo chown -R www-data:www-data /var/www/filmstreaming
sudo chmod -R 775 /var/www/filmstreaming
```

#### 1.4. Áp dụng cấu hình Nginx từ dự án
1. Sao chép nội dung file `nginx/oracle-cloud-vod.conf` vào `/etc/nginx/sites-available/film-vod.conf`.
2. Thay thế `vod.yourcompany.vn` bằng tên miền (hoặc IP / tên miền sslip.io) của bạn.
3. Kích hoạt site và xin chứng chỉ SSL:
```bash
sudo ln -s /etc/nginx/sites-available/film-vod.conf /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx

# Xin chứng chỉ SSL miễn phí tự động gia hạn (nếu đã trỏ tên miền)
sudo certbot --nginx -d vod.yourcompany.vn
```

#### 1.5. Cài đặt dịch vụ chuyển đổi MKV → MP4 (`film-media-processor`) trên VPS
```bash
# Cài git (nếu chưa có), clone repo và chạy script cài đặt chuẩn hóa
sudo apt update && sudo apt install -y git
git clone https://github.com/TruyVan/film-streaming-vmh.git /tmp/film-repo
cd /tmp/film-repo/vps/media-processor
sudo bash install.sh
```
> **Lưu ý hiệu năng VPS Oracle AMD Micro (1 vCPU, 1 GB RAM):** Nên tạo thêm **2 GB Swap** để tránh hết RAM khi xử lý `ffmpeg`. Với file `.mkv` chuẩn `10-bit x265`, chọn chế độ **Remux siêu nhanh (Copy video)** (đã gắn sẵn `-tag:v hvc1`) sẽ nhanh hơn rất nhiều so với transcode cả hình sang H.264.

#### 1.6. Cách tải video lên VPS Oracle Cloud
Bạn có thể tải trực tiếp qua giao diện **Admin Dev Portal** trên web, hoặc dùng `scp`/SFTP:
```bash
# Tải video từ máy cá nhân lên VPS qua SCP:
scp film_part1.mp4 ubuntu@<IP_VPS>:/var/www/filmstreaming/videos/
```
Sau khi tải lên, video có thể phát ngay lập tức qua URL dạng:  
`https://vod.yourcompany.vn/videos/film_part1.mp4`

---

### Bước 2: Cấu hình Cơ sở dữ liệu & Tài khoản Quản trị (Username + Password) trên Supabase

1. Đăng ký/Đăng nhập tài khoản tại [supabase.com](https://supabase.com) và bấm **New Project**.
2. Đặt tên dự án (ví dụ: `film-streaming-db`), chọn Database Password và chọn Region gần nhất (ví dụ: `Singapore - ap-southeast-1`).
3. Khởi tạo/Nâng cấp cơ sở dữ liệu:
   * Vào mục **SQL Editor** ở thanh menu bên trái.
   * **Nếu cài mới:** chạy file `supabase/schema.sql`. **Nếu đã có sẵn bảng dữ liệu:** chạy file `supabase/auth_migration.sql`.
4. Tạo tài khoản Quản trị (không hardcode ở FE) & bật khôi phục mật khẩu qua Email:
   * Vào **Authentication** → **Sign In / Providers** → Tắt **Allow new users to sign up** (để người ngoài không thể tự đăng ký).
   * Vào **Authentication** → **Users** → **Add user** → **Create new user**: nhập **Email thật** (dùng để nhận link Quên mật khẩu), nhập **Password ban đầu**, tích chọn **Auto Confirm User**.
   * Vào **SQL Editor**, map **Username** mong muốn với **Email** vừa tạo:
     ```sql
     insert into public.admin_users (email, username, role, note)
     values ('your-email@gmail.com', 'admin', 'admin', 'Chủ rạp phim')
     on conflict (email) do update set username = excluded.username;
     ```
   * Tại **Authentication** → **URL Configuration**:
     * **Site URL:** `https://your-app.vercel.app`
     * **Redirect URLs:** thêm `https://your-app.vercel.app/**` và `http://localhost:3000/**` (bắt buộc để link Quên mật khẩu chuyển hướng đúng về trang đặt mật khẩu mới).
5. Chống đóng băng Supabase Free Tier sau 7 ngày không hoạt động:
   * Tạo monitor HTTP(s) trên **UptimeRobot** trỏ thẳng vào `https://your-app.vercel.app/api/keepalive` (endpoint này thực thi `SELECT id FROM videos LIMIT 1` để reset bộ đếm 7 ngày của Supabase).
6. Lấy thông tin kết nối API:
   * Vào **Project Settings** (biểu tượng bánh răng) -> **Data API**.
   * Sao chép 2 giá trị:
     * **Project URL** (ví dụ: `https://xyzcompany.supabase.co`)
     * **Project API Keys** -> `anon` / `public` (chuỗi token JWT)

---

### Bước 3: Triển khai Frontend lên Vercel

1. Đẩy mã nguồn dự án lên GitHub / GitLab của bạn.
2. Truy cập [vercel.com](https://vercel.com) và bấm **Add New...** -> **Project**.
3. Chọn kho lưu trữ mã nguồn của dự án. Vercel sẽ tự động phát hiện framework là **Vite**.
4. Mở rộng phần **Environment Variables** và cấu hình các biến:
   * `VITE_SUPABASE_URL`: Project URL lấy ở Bước 2.
   * `VITE_SUPABASE_ANON_KEY`: Khóa `anon` lấy ở Bước 2.
   * `VITE_ORACLE_VOD_BASE_URL`: (Tùy chọn) Domain OCI VPS của bạn (ví dụ: `https://vod.yourcompany.vn` hoặc `https://158.101.153.49.sslip.io`).
5. Bấm nút **Deploy**.
6. Dự án đã có sẵn file `vercel.json`, Vercel sẽ tự động:
   * Thiết lập SPA rewrites (`/(.*)` -> `/index.html`) để khi F5 tải lại trang không bị lỗi 404.
   * Thiết lập tiêu đề bảo mật Anti-SEO (`X-Robots-Tag: noindex, nofollow`).

---

## 5. Hướng dẫn Phát triển Local (Development Workflow)

### Yêu cầu môi trường:
* **Node.js:** Phiên bản 18.x, 20.x hoặc 24.x LTS.
* **NPM:** Phiên bản 9.x+ hoặc Bun.

```bash
# 1. Cài đặt các gói phụ thuộc (Khuyến nghị dùng --legacy-peer-deps để đồng bộ Vite 8 & Tailwind v4)
npm install --legacy-peer-deps

# 2. Khởi chạy máy chủ phát triển cục bộ (Mặc định cổng 3000)
npm run dev

# 3. Kiểm tra cú pháp và kiểu dữ liệu TypeScript
npm run lint

# 4. Biên dịch bản sản xuất hoàn chỉnh
npm run build

# 5. Chạy thử nghiệm bản build trước khi phát hành
npm run preview
```

---

## 6. Bảng Phím Tắt Điều Khiển Video (Keyboard Shortcuts)

| Phím tắt | Thao tác thực hiện |
| :---: | :--- |
| `Space` hoặc `K` | Phát / Tạm dừng video (Tự động xóa focus tránh kích hoạt nhầm nút khác) |
| `←` / `→` | Tua lùi / Tua tới 5 giây |
| `J` / `L` | Tua lùi / Tua tới 10 giây |
| `↑` / `↓` | Tăng / Giảm 5% âm lượng độc lập |
| `M` | Tắt / Bật tiếng (Mute / Unmute) |
| `F` | Bật / Thoát toàn màn hình (Hỗ trợ cả Native và Web Fullscreen) |
| `P` | Bật / Thoát chế độ Hình trong nền (Picture-in-Picture) |
| `C` | Bật / Tắt phụ đề (.srt / .vtt) thời gian thực |
| `Esc` | Thoát chế độ Toàn màn hình Web Fullscreen |

---

## 7. Bảng Biến Môi Trường (Environment Variables)

| Tên biến | Bắt buộc | Giá trị mẫu | Mô tả chức năng |
| :--- | :---: | :--- | :--- |
| `VITE_SUPABASE_URL` | Có | `https://xyz.supabase.co` | Endpoint kết nối REST API của dự án Supabase PostgreSQL. |
| `VITE_SUPABASE_ANON_KEY` | Có | `eyJhbGciOi...` | Khóa Public/Anon JWT dùng để truy vấn bảng dữ liệu có RLS. |
| `VITE_ORACLE_VOD_BASE_URL` | Không | `https://158.101.153.49.sslip.io` | Đường dẫn máy chủ Oracle VPS để upload và phát trực tiếp video. |

---

## 8. Cơ chế Dự phòng Thông minh (Fallback & Offline Capability)

* **Khi chưa cấu hình Supabase:** Ứng dụng tự động kích hoạt chế độ Fallback, tải danh sách video mẫu từ `src/data/mockVideos.ts`. Toàn bộ dữ liệu xem phim, mốc bookmark và chủ đề sẽ được lưu tạm an toàn trong `localStorage` của trình duyệt, đảm bảo ứng dụng **không bao giờ bị màn hình trắng hay gián đoạn**.
* **Đồng bộ tự động:** Ngay khi các biến môi trường Supabase được bổ sung, ứng dụng sẽ chuyển đổi tức thì sang lưu trữ và đồng bộ hóa đám mây qua PostgreSQL.
