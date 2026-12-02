-- ==============================================================================
-- FILM STREAMING — SUPABASE POSTGRESQL SCHEMA (USERNAME/PASSWORD AUTH + RBAC RLS)
-- Kiến trúc: Supabase Database (PostgreSQL) + Supabase Auth + RLS + VPS Auth Guard
-- Sử dụng: Mở Supabase Dashboard -> SQL Editor -> Dán toàn bộ nội dung này và bấm RUN
-- ==============================================================================

-- 1. Bật extension tạo UUID ngẫu nhiên
create extension if not exists "pgcrypto";

-- 2. Tạo bảng lưu trữ danh sách video nội bộ
create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  event_date date not null default current_date,
  duration text default '00:15:00',
  video_url text not null,       -- Direct HTTPS link streaming từ Oracle Cloud Nginx VPS (.mp4)
  thumbnail_url text,            -- Link ảnh bìa preview video
  subtitle_url text,             -- Link hoặc Data URI file phụ đề .srt / .vtt
  subtitles jsonb default '[]'::jsonb, -- Danh sách đa phụ đề
  tags text[] not null default '{"Phim Hay"}',
  sort_order integer default 0,  -- Thứ tự sắp xếp các tập phim (Tập 1 -> Tập N)
  deleted_at timestamp with time zone default null, -- Xóa tạm 30 ngày (Soft Delete)
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

alter table public.videos add column if not exists sort_order integer default 0;
alter table public.videos add column if not exists subtitles jsonb default '[]'::jsonb;

-- 3. Bảng danh mục chủ đề / phân loại phim
create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  created_at timestamp with time zone not null default now()
);

-- 4. Bảng quản trị viên (Map Username <-> Email khôi phục mật khẩu, không hardcode ở FE)
create table if not exists public.admin_users (
  email text primary key,
  username text unique,
  role text not null default 'admin',
  note text,
  created_at timestamp with time zone not null default now()
);

alter table public.admin_users add column if not exists username text;
create unique index if not exists idx_admin_users_username_lower
  on public.admin_users (lower(username))
  where username is not null;

-- 5. Bảng danh sách phim yêu thích (hỗ trợ tách riêng theo từng user_id)
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  video_id text not null,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamp with time zone not null default now()
);

-- 6. Bảng lịch sử xem phim chi tiết (hỗ trợ tách riêng theo từng user_id)
create table if not exists public.watch_history (
  id uuid primary key default gen_random_uuid(),
  video_id text not null,
  user_id uuid references auth.users(id) on delete cascade,
  watched_seconds integer default 0,
  duration text default '00:00:00',
  watched_at timestamp with time zone not null default now()
);

-- 7. Trigger tự động cập nhật updated_at khi sửa video
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists set_videos_updated_at on public.videos;
create trigger set_videos_updated_at
  before update on public.videos
  for each row
  execute function public.handle_updated_at();

-- 8. Hàm tra cứu Email từ Username để đăng nhập & Quên mật khẩu (SECURITY DEFINER)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language sql
security definer
stable
set search_path = public
as $$
  select email
  from public.admin_users
  where lower(username) = lower(trim(coalesce(p_identifier, '')))
     or lower(email) = lower(trim(coalesce(p_identifier, '')))
  limit 1;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 9. Hàm kiểm tra quyền Admin an toàn phía Database (SECURITY DEFINER)
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;

-- 10. Hàm xác thực HTTP cho Nginx `auth_request` trên Oracle Cloud VPS (trả 200 nếu Admin, 403 nếu không)
create or replace function public.verify_admin_http()
returns boolean
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if public.is_admin() then
    return true;
  end if;
  raise insufficient_privilege using message = 'Admin access required';
end;
$$;

grant execute on function public.verify_admin_http() to anon, authenticated;

-- 11. Hàm nhẹ lấy số lượng phụ đề cho Admin Portal (chỉ ~1KB)
create or replace function public.get_video_subtitle_counts()
returns table (id uuid, sub_count integer)
language sql
security definer
stable
set search_path = public
as $$
  select
    v.id,
    case
      when v.subtitles is not null and jsonb_typeof(v.subtitles) = 'array' and jsonb_array_length(v.subtitles) > 0
        then jsonb_array_length(v.subtitles)
      when v.subtitle_url is not null and length(trim(v.subtitle_url)) > 0
        then 1
      else 0
    end as sub_count
  from public.videos v;
$$;

grant execute on function public.get_video_subtitle_counts() to authenticated;

-- 12. Đánh chỉ mục (Indexes) tối ưu tốc độ truy vấn
create index if not exists idx_videos_event_date on public.videos (event_date desc);
create index if not exists idx_videos_created_at on public.videos (created_at desc);
create index if not exists idx_videos_tags on public.videos using gin (tags);
create index if not exists idx_videos_sort_order on public.videos (sort_order asc);
create index if not exists idx_videos_deleted_at on public.videos (deleted_at);
create unique index if not exists idx_favorites_user_video_unique on public.favorites (user_id, video_id) where user_id is not null;
create unique index if not exists idx_favorites_anon_video_unique on public.favorites (video_id) where user_id is null;
create index if not exists idx_favorites_user_id on public.favorites (user_id);
create index if not exists idx_watch_history_user_id on public.watch_history (user_id, watched_at desc);

-- 13. Cấu hình bảo mật Row Level Security (RLS)
alter table public.videos enable row level security;
alter table public.topics enable row level security;
alter table public.admin_users enable row level security;
alter table public.favorites enable row level security;
alter table public.watch_history enable row level security;

-- Admin Users: Chỉ user đăng nhập mới kiểm tra được chính email của mình
drop policy if exists "Admin check own record" on public.admin_users;
create policy "Admin check own record"
  on public.admin_users for select
  to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Videos: Xem công khai, nhưng CHỈ ADMIN đã đăng nhập hợp lệ mới được Thêm / Sửa / Xóa
drop policy if exists "Public read videos" on public.videos;
drop policy if exists "Admin insert videos" on public.videos;
drop policy if exists "Admin update videos" on public.videos;
drop policy if exists "Admin delete videos" on public.videos;

create policy "Public read videos" on public.videos for select using (true);
create policy "Admin insert videos" on public.videos for insert to authenticated with check (public.is_admin());
create policy "Admin update videos" on public.videos for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admin delete videos" on public.videos for delete to authenticated using (public.is_admin());

-- Topics: Xem công khai, nhưng CHỈ ADMIN đã đăng nhập hợp lệ mới được Thêm / Sửa / Xóa
drop policy if exists "Public read topics" on public.topics;
drop policy if exists "Admin insert topics" on public.topics;
drop policy if exists "Admin update topics" on public.topics;
drop policy if exists "Admin delete topics" on public.topics;

create policy "Public read topics" on public.topics for select using (true);
create policy "Admin insert topics" on public.topics for insert to authenticated with check (public.is_admin());
create policy "Admin update topics" on public.topics for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admin delete topics" on public.topics for delete to authenticated using (public.is_admin());

-- Favorites & Watch History: Tách biệt theo user_id
drop policy if exists "Scoped favorites access" on public.favorites;
create policy "Scoped favorites access"
  on public.favorites for all
  using (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  )
  with check (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  );

drop policy if exists "Scoped watch_history access" on public.watch_history;
create policy "Scoped watch_history access"
  on public.watch_history for all
  using (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  )
  with check (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  );

-- ==============================================================================
-- 14. CẤP QUYỀN QUẢN TRỊ CHO TÀI KHOẢN CỦA BẠN (USERNAME <-> EMAIL KHÔI PHỤC)
-- Bỏ comment 3 dòng dưới và thay bằng Email + Username của bạn rồi bấm RUN:
-- ==============================================================================
-- insert into public.admin_users (email, username, role, note)
-- values ('your-email@gmail.com', 'admin', 'admin', 'Chủ rạp phim')
-- on conflict (email) do update set username = excluded.username;
